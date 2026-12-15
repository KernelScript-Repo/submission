import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mergeCatalog, packageInfo, rootDomain, submission, verifyIdentity, ReviewError} from '../bot/policy.mjs';
import {github, review} from '../bot/review.mjs';

const author = {type: 'User', login: 'My-Name', id: 42};
const issue = {user: author, state: 'open', number: 1, title: '[submission] io.github.my_name.morning',
  body: 'Source: morning-script\r\nVersion: 2\r\nSummary: 早起提醒'};
const item = submission(issue);
const sha = 'ab'.repeat(20);
const step = {id: '1', name: '等待', kind: 'delay', value: '500', x: '50', y: '50', templateId: '',
  threshold: '0.9', field: '', timeoutMs: '5000', selector: 'text', format: 'HH:mm', click: false, verify: true};
const flow = {id: 'shared', name: '提醒', packageName: '', scope: 'global', trigger: 'start', time: '09:00',
  pollMs: '1000', maxRuns: '1', cooldownMs: '3000', steps: [step]};
const packageText = JSON.stringify({schemaVersion: 1, flow});
const empty = {schemaVersion: 1, entries: []};
const revision = {...item, revision: sha, ...packageInfo(packageText)};

test('a prefilled issue round-trips from the Pages form, including punctuation and Chinese', () => {
  const elements = {};
  const getElementById = id => elements[id] ??= {};
  const location = {hostname: 'kernelscript-repo.github.io', pathname: '/submission/', assign(url) {this.url = url;}};
  getElementById('kind').value = 'submission';
  runInNewContext(readFileSync(new URL('../docs/submit.js', import.meta.url), 'utf8'),
    {document: {getElementById}, location, URLSearchParams});
  for (const [id, value] of Object.entries({id: item.id, source: item.source, version: '2', summary: '早起 & 提醒\n#1'})) {
    getElementById(id).value = value;
  }
  elements.submission.onsubmit({preventDefault() {}});
  const url = new URL(location.url);
  assert.equal(url.origin + url.pathname, 'https://github.com/kernelscript-repo/submission/issues/new');
  assert.deepEqual(submission({...issue, ...Object.fromEntries(url.searchParams)}), {...item, summary: '早起 & 提醒 #1'});
  elements.kind.value = 'appeal';
  elements.kind.onchange();
  assert.equal(elements.publish.disabled, true);
  elements.submission.onsubmit({preventDefault() {}});
  assert.equal(new URL(location.url).searchParams.get('title'), '[appeal] ' + item.id);
});

test('GitHub author namespace requires an exact account and a script name', async () => {
  assert.equal(await verifyIdentity(item), 'github');
  for (const id of ['io.github.my_name', 'io.github.my_name2.morning', 'io.github.another.morning']) {
    await assert.rejects(verifyIdentity({...item, id}), /命名空间/);
  }
  for (const body of ['Source: other/repo\nVersion: 1\nSummary: Test', issue.body + '\nExtra', issue.body.replace('2', '0')]) {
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

test('review pins script.json to the checked public owner and commit, then retries a concurrent index update', async () => {
  const events = [];
  let reads = 0;
  const api = github('Org/submission', 'test-only', async (url, options) => {
    const {pathname, search} = new URL(url);
    assert.equal(options.redirect, 'error');
    const own = pathname.startsWith('/repos/Org/submission/');
    assert.equal(options.headers.Authorization, own ? 'Bearer test-only' : undefined);
    if (!own) {
      assert.equal(options.method, 'GET');
      if (pathname.endsWith('/commits/HEAD')) return Response.json({sha});
      if (pathname.endsWith('/contents/script.json')) {
        assert.equal(search, '?ref=' + sha);
        return Response.json({type: 'file', size: Buffer.byteLength(packageText), encoding: 'base64', content: Buffer.from(packageText).toString('base64')});
      }
      assert.equal(pathname, '/repos/My-Name/morning-script');
      return Response.json({private: false, owner: author, full_name: 'My-Name/morning-script'});
    }
    events.push(options.method + ' ' + pathname.split('/').at(-1));
    if (options.method === 'GET') {
      reads++;
      const data = reads === 1 ? empty : mergeCatalog(empty, {...revision, id: 'com.example.other'});
      return Response.json({sha: 'index-' + reads, content: Buffer.from(JSON.stringify(data)).toString('base64')});
    }
    if (options.method === 'PUT') {
      if (reads === 1) return Response.json({}, {status: 409});
      const body = JSON.parse(options.body);
      assert.equal(body.sha, 'index-2');
      const {entries} = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
      assert.equal(entries.length, 2);
      assert.deepEqual(entries[0], {...revision, updatedAt: entries[0].updatedAt, verification: 'github'});
    }
    return Response.json({});
  });
  await review(issue, api);
  assert.deepEqual(events, ['GET catalog.json', 'PUT catalog.json', 'GET catalog.json', 'PUT catalog.json', 'POST comments', 'PATCH 1']);
});

test('an unrelated repository, a different owner or a private repository cannot be indexed', async () => {
  for (const info of [{owner: {id: 7}}, {private: true}, {full_name: 'My-Name/other'}]) {
    const api = github('Org/submission', '', async () => Response.json({private: false, owner: author, full_name: 'My-Name/morning-script', ...info}));
    await assert.rejects(api.readSource(item), /公开仓库/);
  }
});

test('manual requests, closed issues and wrong namespaces never write to the index', async () => {
  const comments = [];
  const client = {comment(number, body) {comments.push([number, body]);}};
  await review({...issue, state: 'closed'}, client);
  await review({...issue, title: '[transfer] com.example.app'}, client);
  await review({...issue, title: '[submission] io.github.another.morning'}, client);
  assert.equal(comments.length, 1);
  assert.match(comments[0][1], /命名空间/);
});
