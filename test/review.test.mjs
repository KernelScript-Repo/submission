import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mergeCatalog, packageInfo, rootDomain, submission, verifyIdentity, ReviewError} from '../bot/policy.mjs';
import {review} from '../bot/review.mjs';
import {github} from '../bot/github.mjs';
import {sync} from '../bot/sync.mjs';

const author = {type: 'User', login: 'My-Name', id: 42};
const issue = {user: author, state: 'open', number: 1, title: '[submission] io.github.my_name.morning',
  body: 'Summary: 早起提醒'};
const item = submission(issue);
const sha = 'ab'.repeat(20);
const step = {id: '1', name: '等待', kind: 'delay', value: '500', x: '50', y: '50', templateId: '',
  threshold: '0.9', field: '', timeoutMs: '5000', selector: 'text', format: 'HH:mm', click: false, verify: true};
const flow = {id: 'shared', name: '提醒', packageName: '', scope: 'global', trigger: 'start', time: '09:00',
  pollMs: '1000', maxRuns: '1', cooldownMs: '3000', steps: [step]};
const packageText = JSON.stringify({schemaVersion: 1, flow});
const empty = {schemaVersion: 1, entries: []};
const revision = {...item, version: 2, revision: sha, ...packageInfo(packageText)};

test('a prefilled issue round-trips from the Pages form, including punctuation and Chinese', () => {
  const elements = {};
  const getElementById = id => elements[id] ??= {};
  const location = {hostname: 'kernelscript-repo.github.io', pathname: '/submission/', assign(url) {this.url = url;}};
  getElementById('kind').value = 'submission';
  runInNewContext(readFileSync(new URL('../docs/submit.js', import.meta.url), 'utf8'),
    {document: {getElementById}, location, URLSearchParams});
  for (const [id, value] of Object.entries({id: item.id, summary: '早起 & 提醒\n#1'})) {
    getElementById(id).value = value;
  }
  elements.submission.onsubmit({preventDefault() {}});
  const url = new URL(location.url);
  assert.equal(url.origin + url.pathname, 'https://github.com/kernelscript-repo/submission/issues/new');
  assert.equal(url.searchParams.get('body'), 'Summary: 早起 & 提醒 #1');
  assert.deepEqual(submission({...issue, ...Object.fromEntries(url.searchParams)}), {...item, summary: '早起 & 提醒 #1'});
  elements.kind.value = 'appeal';
  elements.kind.onchange();
  assert.equal(elements.publish.hidden, true);
  elements.submission.onsubmit({preventDefault() {}});
  assert.equal(new URL(location.url).searchParams.get('title'), '[appeal] ' + item.id);
});

test('GitHub author namespace requires an exact account and a script name', async () => {
  assert.equal(await verifyIdentity(item), 'github');
  for (const id of ['io.github.my_name', 'io.github.my_name2.morning', 'io.github.another.morning']) {
    await assert.rejects(verifyIdentity({...item, id}), /命名空间/);
  }
  for (const body of ['Source: other/repo\nVersion: 1\nSummary: Test', issue.body + '\nExtra', 'Summary:  ', 'Summary: ' + 'z'.repeat(181)]) {
    assert.throws(() => submission({...issue, body}), ReviewError);
  }
  assert.throws(() => submission({...issue, user: {...author, type: 'Bot'}}), ReviewError);
});

test('root DNS uses public suffixes and exact, joined TXT chunks', async () => {
  assert.equal(rootDomain('uk.co.example.team.morning'), 'example.co.uk');
  assert.equal(rootDomain('com.my_site.app'), 'my-site.com');
  for (const id of ['uk.co.example', 'dev.pages.someone.app', 'invalid.example.app']) {
    assert.throws(() => rootDomain(id), ReviewError);
  }
  const dnsItem = {...item, id: 'com.example.morning'};
  assert.equal(await verifyIdentity(dnsItem, async domain => {
    assert.equal(domain, 'example.com');
    return [['unrelated'], ['kernelscript-repo-', 'verification=my-name']];
  }), 'dns');
  for (const records of [[], [['kernelscript-repo-verification=my-name2']], [['lsposed-modules-repo-verification=My-Name']]]) {
    await assert.rejects(verifyIdentity(dnsItem, async () => records), /example.com/);
  }
  await assert.rejects(verifyIdentity(dnsItem, async () => {throw Error('timeout');}), /等待域名验证/);
});

test('catalog entries are idempotent, monotonic and bound to immutable GitHub account IDs', () => {
  const first = mergeCatalog(empty, revision);
  assert.equal(mergeCatalog(first, revision), first);
  assert.throws(() => mergeCatalog(first, {...revision, authorId: 123, version: 3}), /其他账号/);
  assert.throws(() => mergeCatalog(first, {...revision, version: 1}), /提高版本/);
  assert.throws(() => mergeCatalog(first, {...revision, revision: 'c'.repeat(40)}), /提高版本/);
  const update = mergeCatalog(first, {...revision, version: 3});
  assert.equal(update.entries.length, 1);
  assert.equal(update.entries[0].version, 3);
});

test('incomplete, malformed, excessively deep and oversized packages are rejected', () => {
  for (const text of ['{}', '{', ' '.repeat(196609), JSON.stringify({schemaVersion: 1, flow: {...flow, steps: [{}]}}),
    JSON.stringify({schemaVersion: 1, flow: {...flow, goal: {scenes: [null]}}}),
    packageText.replace('"shared"', '['.repeat(55) + '{}' + ']'.repeat(55))]) {
    assert.throws(() => packageInfo(text), ReviewError);
  }
});

function simulation() {
  const registry = structuredClone(empty);
  const db = {'registrations.json': registry, 'catalog.json': structuredClone(empty)};
  const comments = [], actions = [];
  const state = {db, comments, actions, repo: {id: 123, full_name: 'Org/' + item.id,
    archived: false, private: false, owner: {type: 'Organization'}}, user: author,
    commit: sha, blob: 'd'.repeat(40), code: undefined};
  const client = github('Org/submission', 'registry', 'app', async (url, options) => {
    const {pathname, searchParams} = new URL(url);
    const method = options.method;
    const body = options.body && JSON.parse(options.body);
    const local = pathname.startsWith('/repos/Org/submission/');
    assert.equal(options.headers.Authorization, local ? 'Bearer registry' : 'Bearer app');
    assert.equal(options.redirect, 'error');
    const path = pathname.replace('/repos/Org/submission/', '').replace('/repos/Org/' + item.id, '');
    const noContent = () => new Response(null, {status: 204});
    const fail = status => Response.json({}, {status});
    if (local && path.startsWith('contents/')) {
      const name = path.slice('contents/'.length);
      if (method === 'GET') return Response.json({sha: 'file-sha', encoding: 'base64',
        content: Buffer.from(JSON.stringify(db[name])).toString('base64')});
      assert.equal(method, 'PUT');
      assert.equal(body.sha, 'file-sha');
      if (state.conflict) {state.conflict = false; return fail(409);}
      db[name] = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
      return Response.json({});
    }
    if (local && path.endsWith('/comments')) {comments.push(body.body); return Response.json({});}
    if (local && method === 'PATCH') {assert.equal(body.state, 'closed'); actions.push('close'); return Response.json({});}
    if (path === '/orgs/Org/repos') {
      assert.equal(method, 'POST');
      assert.equal(body.visibility, 'public');
      assert.equal(body.name, item.id);
      assert.equal(body.auto_init, true);
      actions.push('create');
      if (state.taken) return fail(422);
      return Response.json(state.repo, {status: 201});
    }
    if (path === '') return Response.json(state.repo);
    if (path === '/users/My-Name') return Response.json(state.user);
    if (path === '/actions/permissions') {
      assert.deepEqual(body, {enabled: false}); actions.push('disable'); return noContent();
    }
    if (path === '/collaborators/My-Name/permission') return Response.json({role_name: state.role || 'read'});
    if (path === '/collaborators/My-Name') {
      assert.equal(method, 'PUT');
      assert.deepEqual(body, {permission: 'maintain'});
      actions.push('invite');
      if (state.denied) return fail(403);
      return Response.json({}, {status: 201});
    }
    if (path === '/commits/HEAD') return Response.json({sha: state.commit});
    if (path === '/contents/script.json') {
      assert.equal(searchParams.get('ref'), state.commit);
      if (!state.code) return fail(404);
      return Response.json({type: 'file', size: Buffer.byteLength(state.code), encoding: 'base64', sha: state.blob,
        content: Buffer.from(state.code).toString('base64')});
    }
    throw Error(method + ' ' + pathname);
  });
  return {...state, client, state};
}

test('Issue → public org repository → maintain invitation → upload → automatic versioning, pinned by SHA', async () => {
  const {client, db, comments, actions, state} = simulation();
  state.conflict = true;
  await review(issue, client);
  assert.deepEqual(actions, ['create','disable','invite','close']);
  assert.match(comments[0], /\/invitations/);
  assert.equal(db['registrations.json'].entries[0].ready, true);
  await sync(client);
  assert.equal(db['catalog.json'].entries.length, 0);
  state.code = packageText;
  state.conflict = true;
  await sync(client);
  const entry = db['catalog.json'].entries[0];
  assert.deepEqual([entry.author, entry.maintainer, entry.authorId, entry.repoId, entry.source, entry.revision, entry.version],
    ['Org', 'My-Name', 42, 123, item.id, sha, 1]);
  await sync(client);
  state.commit = 'a'.repeat(40); // README changed, same script
  await sync(client);
  assert.deepEqual(db['catalog.json'].entries, [entry]);
  state.blob = 'b'.repeat(40);
  state.code = packageText.replace('提醒', '提醒新版');
  await sync(client);
  assert.equal(db['catalog.json'].entries[0].version, 2);
  assert.equal(db['catalog.json'].entries[0].name, '提醒新版');
  assert.equal(db['catalog.json'].entries.length, 1);
  assert.equal(comments.length, 2);
});

test('failed invitation retries the recorded repository only, then re-open is idempotent', async () => {
  const {client, actions, state, db} = simulation();
  state.denied = true;
  await assert.rejects(review(issue, client), /403/);
  assert.equal(db['registrations.json'].entries[0].ready, false);
  state.denied = false;
  await review(issue, client);
  await review(issue, client);
  await review({...issue, number: 2}, client);
  assert.deepEqual(actions, ['create','disable','invite','disable','invite','close','close']);
  assert.equal(db['registrations.json'].entries.length, 1);
});

test('no takeover of an existing repository, transferred name or recycled account', async () => {
  for (const values of [{taken: true}, {user: {...author, id: 77}}]) {
    const {client, state, actions} = simulation();
    Object.assign(state, values);
    await review(issue, client);
    assert.deepEqual(actions, ['create']);
  }
  const {client, state, actions} = simulation();
  state.denied = true;
  await assert.rejects(review(issue, client), /403/);
  state.repo.id = 77;
  await review(issue, client);
  assert.deepEqual(actions, ['create','disable','invite']);
});

test('bad uploads retain the existing version and report a failure only once', async () => {
  const {client, state, db, comments} = simulation();
  state.role = 'admin';
  await review(issue, client);
  state.code = packageText;
  await sync(client);
  state.commit = '0'.repeat(40);
  state.blob = 'c'.repeat(40);
  state.code = '{}';
  await sync(client);
  await sync(client);
  assert.equal(db['catalog.json'].entries[0].version, 1);
  assert.equal(comments.length, 3);
  assert.match(comments.at(-1), /重新导出/);
  state.code = packageText + '\n';
  state.commit = '1'.repeat(40);
  state.blob = 'e'.repeat(40);
  await sync(client);
  assert.equal(db['catalog.json'].entries[0].version, 2);
  assert.equal(db['registrations.json'].entries[0].error, undefined);
});

test('manual requests, pull requests, closed issues and wrong namespaces never create a repository', async () => {
  const {client, comments, actions} = simulation();
  for (const change of [{state: 'closed'}, {pull_request: {}}, {title: '[transfer] com.example.app'},
    {title: '[submission] io.github.another.morning'}, {title: '[submission] com.example.morning'}]) {
    await review({...issue, ...change}, client, async () => []);
  }
  assert.deepEqual(actions, []);
  assert.equal(comments.length, 2);
  assert.match(comments[0], /命名空间/);
  assert.match(comments[1], /TXT/);
});
