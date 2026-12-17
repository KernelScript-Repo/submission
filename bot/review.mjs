import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {ReviewError, submission, verifyIdentity} from './policy.mjs';
import {github} from './github.mjs';

export async function update(client, name, message, change) {
  for (let attempt = 0; ; attempt++) {
    const {sha, data} = await client.read(name);
    const next = change(data);
    if (next === data) return;
    try {await client.write(name, next, sha, message); return;}
    catch (error) {if (attempt >= 4 || error.status !== 409) throw error;}
  }
}

export async function review(issue, client, lookup) {
  if (issue.state !== 'open' || issue.pull_request || !/^\[submission\]/i.test(issue.title)) return;
  const number = issue.number;
  try {
    const item = submission(issue);
    const verification = await verifyIdentity(item, lookup);
    const {data} = await client.read('registrations.json');
    const {data: catalog} = await client.read('catalog.json');
    const existing = data.entries.find(entry => entry.id === item.id || entry.issue === number);
    if (existing && (existing.authorId !== item.authorId || existing.id !== item.id || existing.issue !== number)) {
      throw new ReviewError('该脚本 ID 或申请已登记，请查看原申请 #' + existing.issue + '。每个脚本只需申请一次。');
    }
    if (!existing && catalog.entries.some(entry => entry.id === item.id)) throw new ReviewError('此 ID 已在索引中，请联系维护者。');
    const link = 'https://github.com/' + client.org + '/' + item.id;
    let record = existing;
    if (!record) {
      const repoId = await client.create(item);
      record = {...item, verification, repoId, ready: false};
      // Store the numeric repository identity before granting access. A failed invite can be retried.
      await update(client, 'registrations.json', 'Register ' + item.id, registry => {
        if (registry.entries.some(e => e.id === item.id || e.issue === number)) throw new ReviewError('申请已登记，请刷新查看。');
        return {...registry, entries: [...registry.entries, record]};
      });
    }
    if (!record.ready) {
      await client.invite({...record, author: item.author});
      await update(client, 'registrations.json', 'Enable ' + item.id, registry => {
        const current = registry.entries.find(e => e.id === item.id);
        if (current?.repoId !== record.repoId || current.authorId !== item.authorId) throw Error('Registration changed');
        return {...registry, entries: registry.entries.map(e => e === current ? {...current, author: item.author, ready: true} : e)};
      });
    }
    await client.comment(number, '已为 @' + item.author + ' 分配组织仓库 [' + item.id + '](' + link + ')。\n\n' +
      '1. [接受维护邀请](' + link + '/invitations)。已有维护权限可直接打开仓库。\n' +
      '2. 检查并移除私人信息，把导出的 `script.json` 上传到默认分支根目录。可在 `README.md` 添加说明。\n' +
      '3. 机器人会定期检查并自动收录。以后替换文件即可更新版本，无需重开申请。');
    await client.close(number);
  } catch (error) {
    if (error instanceof ReviewError) {await client.comment(number, error.message); return;}
    await client.comment(number, 'GitHub 暂时未完成建仓或授权。申请已保留，请维护者检查工作流并重试。');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const client = github(process.env.GITHUB_REPOSITORY, process.env.GITHUB_TOKEN, process.env.APP_TOKEN);
  const number = Number(event.issue?.number ?? event.inputs?.issue);
  if (!Number.isSafeInteger(number) || number < 1) throw Error('Invalid issue number');
  const issue = await client.issue(number);
  if (!process.env.APP_TOKEN) {
    if (issue.state === 'open' && !issue.pull_request) await client.comment(number, '组织授权尚未完成，申请已保留，配置完成后可编辑本 Issue 重试。');
    throw Error('Registry app not installed');
  }
  await review(issue, client);
}
