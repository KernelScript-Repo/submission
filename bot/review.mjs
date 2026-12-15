import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {ReviewError, mergeCatalog, packageInfo, submission, verifyIdentity} from './policy.mjs';

export function github(repository, token, request = fetch) {
  const base = 'https://api.github.com/repos/';
  async function api(path, method = 'GET', body, external = false) {
    const response = await request(base + (external ? '' : repository) + path, {
      redirect: 'error', method, signal: AbortSignal.timeout(20000),
      headers: {'User-Agent': 'KernelScript-Registry', Accept: 'application/vnd.github+json',
        ...(!external && {Authorization: 'Bearer ' + token}), ...(body && {'Content-Type': 'application/json'})},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (external && response.status === 404) throw new ReviewError('没有找到公开仓库或默认分支下的 script.json，请确认仓库名和文件位置。');
    if (response.status === 409) throw new Error('conflict');
    if (!response.ok) throw Error('GitHub HTTP ' + response.status);
    return response.json();
  }
  return {
    async readSource(item) {
      const repo = item.author + '/' + item.source;
      const info = await api(repo, 'GET', undefined, true);
      if (info.private || info.owner.id !== item.authorId || info.full_name.toLowerCase() !== repo.toLowerCase()) {
        throw new ReviewError('脚本必须位于提交人自己的公开仓库。');
      }
      const {sha} = await api(repo + '/commits/HEAD', 'GET', undefined, true);
      if (!/^[0-9a-f]{40}$/.test(sha)) throw Error('Invalid commit');
      const file = await api(repo + '/contents/script.json?ref=' + sha, 'GET', undefined, true);
      if (file.type !== 'file' || file.encoding !== 'base64' || file.size > 196608) throw new ReviewError('请上传不超过 192 KiB 的 script.json 文件。');
      return {revision: sha, ...packageInfo(Buffer.from(file.content, 'base64').toString('utf8'))};
    },
    async readCatalog() {
      const file = await api('/contents/catalog.json');
      return {sha: file.sha, data: JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'))};
    },
    async writeCatalog(data, sha, id) {
      const content = Buffer.from(JSON.stringify(data, null, 2) + '\n').toString('base64');
      if (content.length > 1300000) throw Error('Catalog needs pagination');
      await api('/contents/catalog.json', 'PUT', {message: 'Publish ' + id, content, sha});
    },
    comment: (number, body) => api('/issues/' + number + '/comments', 'POST', {body}),
    close: number => api('/issues/' + number, 'PATCH', {state: 'closed'}),
  };
}

export async function review(issue, client, lookup) {
  if (issue.state !== 'open' || !/^\[submission\]/i.test(issue.title)) return;
  try {
    const item = submission(issue);
    const verification = await verifyIdentity(item, lookup);
    const source = await client.readSource(item);
    const entry = {...item, ...source, verification, updatedAt: new Date().toISOString()};
    for (let attempt = 0; ; attempt++) {
      const {sha, data} = await client.readCatalog();
      const next = mergeCatalog(data, entry);
      if (next === data) break;
      try {await client.writeCatalog(next, sha, entry.id); break;}
      catch (error) {if (attempt >= 3 || error.message !== 'conflict') throw error;}
    }
    await client.comment(issue.number, '已验证作者身份并收录 ' + entry.id + '，版本 ' + entry.version + '。请在客户端刷新仓库。');
    await client.close(issue.number);
  } catch (error) {
    if (!(error instanceof ReviewError)) throw error;
    await client.comment(issue.number, error.message);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
  await review(event.issue, github(process.env.GITHUB_REPOSITORY, process.env.GITHUB_TOKEN));
}
