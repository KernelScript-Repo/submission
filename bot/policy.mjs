import {parse} from 'tldts';
import {resolveTxt} from 'node:dns/promises';

export const txtPrefix = 'kernelscript-repo-verification=';
const scriptId = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}$/;
const githubLogin = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
export class ReviewError extends Error {}

export function submission(issue) {
  const id = /^\[submission\] ([^\s]+)$/i.exec(issue.title.trim())?.[1];
  if (!id || !scriptId.test(id) || id.length > 150) throw new ReviewError('脚本 ID 应使用小写反向域名，至少三段。');
  if (issue.user.type !== 'User' || !githubLogin.test(issue.user.login) || !Number.isSafeInteger(issue.user.id) || issue.user.id < 1) {
    throw new ReviewError('请使用个人 GitHub 账号提交。');
  }
  const fields = /^Source: ([a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99})\nVersion: ([1-9]\d{0,8})\nSummary: ([^\r\n]{1,180})$/.exec(
    (issue.body ?? '').trim().replaceAll('\r\n', '\n'));
  if (!fields || !fields[3].trim()) throw new ReviewError('请用提交页生成完整内容，版本为递增的正整数。');
  return {id, author: issue.user.login, authorId: issue.user.id, source: fields[1], version: Number(fields[2]), summary: fields[3].trim()};
}

export function rootDomain(id) {
  const reversed = id.split('.').reverse().join('.').replaceAll('_', '-');
  const result = parse(reversed, {allowPrivateDomains: true});
  if (!result.isIcann || result.isPrivate || !result.domain || result.domain === reversed ||
      !reversed.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new ReviewError('无法确定可注册的根域名，请使用自己的域名或 io.github.用户名.脚本名。');
  }
  return result.domain;
}

export async function verifyIdentity({id, author}, lookup = resolveTxt) {
  if (id.startsWith('io.github.')) {
    const prefix = 'io.github.' + author.toLowerCase().replaceAll('-', '_') + '.';
    if (!id.startsWith(prefix)) throw new ReviewError('GitHub 命名空间不匹配，请使用 ' + prefix + '脚本名。');
    return 'github';
  }
  const domain = rootDomain(id);
  let records;
  try {records = await lookup(domain);} catch {records = [];}
  const expected = txtPrefix + author.toLowerCase();
  if (!records.some(chunks => chunks.join('').trim().toLowerCase() === expected)) {
    throw new ReviewError('等待域名验证。请在 ' + domain + ' 根域添加 TXT 记录 ' + txtPrefix + author +
      '，生效后重新打开本 Issue 或编辑内容重试。');
  }
  return 'dns';
}

export function packageInfo(raw) {
  const invalid = () => {throw new ReviewError('script.json 不是可发布的单脚本文件，请在 KernelScript 仓库页重新导出。');};
  if (Buffer.byteLength(raw) > 196608) invalid();
  let data;
  try {data = JSON.parse(raw);} catch {invalid();}
  const f = data?.flow;
  if (data?.schemaVersion !== 1 || typeof f?.name !== 'string' || !f.name.trim() || f.name.length > 80 ||
      !['id','packageName','time','pollMs','maxRuns','cooldownMs'].every(key => typeof f[key] === 'string') ||
      !['global','app'].includes(f.scope) || (f.scope === 'app' && (typeof f.packageName !== 'string' ||
      !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(f.packageName) || f.packageName.length > 255)) ||
      !Array.isArray(f.steps) || (!f.steps.length && !(Array.isArray(f.goal?.scenes) && f.goal.scenes.length)) ||
      !['start','day','time','enter','change'].includes(f.trigger)) invalid();
  let nodes = 0;
  function check(item, depth) {
    if (!item || typeof item !== 'object') return;
    if (++nodes > 5000 || depth > 48) invalid();
    for (const child of Object.values(item)) check(child, depth + 1);
  }
  check(f, 0);
  function steps(list, limit = 64) {
    if (!Array.isArray(list) || list.length > limit) invalid();
    for (const step of list) {
      if (!step || !['id','kind','name','value','x','y','templateId','threshold','field','timeoutMs','selector','format']
        .every(key => typeof step[key] === 'string') || !step.id || !step.kind ||
        typeof step.click !== 'boolean' || typeof step.verify !== 'boolean') invalid();
      steps(step.conditions ?? [], 16);
      steps(step.children ?? []);
      steps(step.otherwise ?? []);
    }
  }
  steps(f.steps);
  steps(f.conditions ?? [], 16);
  if (f.goal) {
    if (!Array.isArray(f.goal.scenes) || f.goal.scenes.length > 12) invalid();
    steps(f.goal.success?.conditions, 16);
    steps(f.goal.failure?.conditions, 16);
    steps(f.goal.after ?? []);
    for (const scene of f.goal.scenes) {
      steps(scene?.conditions, 16);
      steps(scene?.steps);
    }
  }
  return {name: f.name.trim(), packageName: f.scope === 'global' ? '' : f.packageName};
}

export function mergeCatalog(catalog, item) {
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.entries)) throw Error('仓库索引格式错误');
  const previous = catalog.entries.find(entry => entry.id === item.id);
  if (previous && previous.authorId !== item.authorId) throw new ReviewError('该脚本 ID 已由其他账号登记，请联系维护者处理归属。');
  if (previous && previous.version === item.version && previous.revision === item.revision && previous.source === item.source) return catalog;
  if (previous && item.version <= previous.version) throw new ReviewError('更新时请提高版本号。');
  if (!previous && catalog.entries.length >= 5000) throw new ReviewError('仓库已满，请联系维护者。');
  return {...catalog, entries: [item, ...catalog.entries.filter(entry => entry.id !== item.id)]};
}
