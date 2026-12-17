import {pathToFileURL} from 'node:url';
import {github} from './github.mjs';
import {update} from './review.mjs';
import {mergeCatalog, ReviewError} from './policy.mjs';

export async function sync(client) {
  const {data: registry} = await client.read('registrations.json');
  const {data: catalog} = await client.read('catalog.json');
  const changes = [], notices = new Map(), errors = [];
  for (const record of registry.entries.filter(entry => entry.ready)) {
    try {
      const previous = catalog.entries.find(e => e.id === record.id);
      if (previous && (previous.repoId !== record.repoId || previous.authorId !== record.authorId)) {
        throw new ReviewError('已收录版本的归属与登记信息不同，请联系维护者。');
      }
      const source = await client.readSource(record, previous);
      if (!source) continue;
      const entry = {
        id: record.id, author: client.org, maintainer: record.author, authorId: record.authorId,
        source: record.id, repoId: record.repoId, verification: record.verification,
        summary: record.summary, version: (previous?.version ?? 0) + 1,
        ...source, updatedAt: new Date().toISOString(),
      };
      changes.push(entry);
      if (!previous || record.error) notices.set(record, '已收录 ' + entry.id + '，版本 ' + entry.version + '。可在客户端刷新仓库查看。');
    } catch (error) {
      if (error instanceof ReviewError) {
        if (error.message !== record.error) notices.set(record, error.message);
      } else {
        errors.push(error);
        console.error(record.id, error.message);
      }
    }
  }
  if (changes.length) await update(client, 'catalog.json', 'Index ' + changes.length + ' script updates',
    current => changes.reduce(mergeCatalog, current));
  const statuses = new Map();
  for (const [record, message] of notices) {
    try {
      await client.comment(record.issue, message);
      const success = changes.some(e => e.id === record.id);
      if (!success || record.error) statuses.set(record.repoId, success ? undefined : message);
    } catch (error) {errors.push(error);}
  }
  if (statuses.size) await update(client, 'registrations.json', 'Record validation results', current => ({
    ...current, entries: current.entries.map(entry => statuses.has(entry.repoId)
      ? {...entry, error: statuses.get(entry.repoId)} : entry),
  }));
  console.log('Indexed ' + changes.length + ' updated scripts.');
  if (errors.length) throw new AggregateError(errors, 'One or more repositories could not be checked');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await sync(github(process.env.GITHUB_REPOSITORY, process.env.GITHUB_TOKEN, process.env.APP_TOKEN));
}
