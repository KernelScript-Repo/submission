import {ReviewError, packageInfo} from './policy.mjs';

export class HttpError extends Error {
  constructor(method, path, status) {
    super(method + ' ' + path + ' returned HTTP ' + status);
    this.status = status;
  }
}

export function github(repository, token, appToken, request = fetch) {
  const [org] = repository.split('/');
  if (!/^[a-z0-9-]+\/submission$/i.test(repository)) throw Error('Unexpected registry');
  const registry = '/repos/' + repository;
  async function api(key, path, method = 'GET', body) {
    if (!key) throw Error('Missing GitHub authorization');
    const response = await request('https://api.github.com' + path, {
      redirect: 'error', method, signal: AbortSignal.timeout(20000),
      headers: {'User-Agent': 'KernelScript-Registry', Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + key, ...(body && {'Content-Type': 'application/json'})},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new HttpError(method, path, response.status);
    return response.status === 204 ? null : response.json();
  }
  const local = (path, method, body) => api(token, registry + path, method, body);
  const managed = (path, method, body) => api(appToken, path, method, body);
  function route(item) {
    if (!/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}$/.test(item.id) || item.id.length > 100) throw Error('Invalid repository ID');
    return '/repos/' + org + '/' + item.id;
  }
  function assertRepo(info, item) {
    if (info.private !== false || info.archived || info.disabled || !Number.isSafeInteger(info.id) ||
        info.owner?.type !== 'Organization' || info.full_name?.toLowerCase() !== (org + '/' + item.id).toLowerCase() ||
        (item.repoId !== undefined && info.id !== item.repoId)) {
      throw new ReviewError('仓库已变更、停用或不属于登记的组织，请联系维护者。');
    }
    return info;
  }
  return {
    org,
    issue: number => local('/issues/' + number),
    comment: (number, body) => local('/issues/' + number + '/comments', 'POST', {body}),
    close: number => local('/issues/' + number, 'PATCH', {state: 'closed'}),
    async read(name) {
      const file = await local('/contents/' + name);
      if (file.encoding !== 'base64') throw Error('Registry file too large');
      return {sha: file.sha, data: JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'))};
    },
    async write(name, data, sha, message) {
      const raw = JSON.stringify(data, null, 2) + '\n';
      if (Buffer.byteLength(raw) > 1048576) throw Error('Registry file needs pagination');
      await local('/contents/' + name, 'PUT', {message, content: Buffer.from(raw).toString('base64'), sha});
    },
    async create(item) {
      route(item);
      try {
        const repo = await managed('/orgs/' + org + '/repos', 'POST', {
          name: item.id, description: item.summary, visibility: 'public', auto_init: true,
          has_wiki: false, has_projects: false, has_issues: true,
        });
        return assertRepo(repo, item).id;
      } catch (error) {
        // Never grant access to an existing repo just because its name matches an Issue.
        if (error.status === 422) throw new ReviewError('仓库名已被占用或 GitHub 不接受这个名称。请检查 ID 或联系维护者，机器人不会接管已有仓库。');
        throw error;
      }
    },
    async invite(item) {
      const repo = route(item);
      assertRepo(await managed(repo), item);
      const user = await managed('/users/' + item.author);
      if (user.type !== 'User' || user.id !== item.authorId) throw new ReviewError('账号信息变化，请使用原账号重新申请。');
      await managed(repo + '/actions/permissions', 'PUT', {enabled: false});
      const permission = await managed(repo + '/collaborators/' + item.author + '/permission').catch(error => {
        if (error.status === 404) return {};
        throw error;
      });
      if (['admin', 'maintain'].includes(permission.role_name)) return;
      await managed(repo + '/collaborators/' + item.author, 'PUT', {permission: 'maintain'});
    },
    async readSource(item, previous) {
      const repo = route(item);
      assertRepo(await managed(repo), item);
      const {sha} = await managed(repo + '/commits/HEAD');
      if (!/^[0-9a-f]{40}$/.test(sha)) throw Error('Invalid commit');
      if (sha === previous?.revision) return null;
      let file;
      try {file = await managed(repo + '/contents/script.json?ref=' + sha);}
      catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
      if (file.type !== 'file' || file.encoding !== 'base64' || file.size > 196608 ||
          !/^[0-9a-f]{40}$/.test(file.sha)) throw new ReviewError('请在默认分支根目录上传不超过 192 KiB 的 script.json 文件。');
      if (file.sha === previous?.blob) return null;
      return {revision: sha, blob: file.sha, ...packageInfo(Buffer.from(file.content, 'base64').toString('utf8'))};
    },
  };
}
