'use strict';
const el = id => document.getElementById(id);
const project = location.hostname.endsWith('.github.io') && location.pathname.split('/')[1]
  ? location.hostname.split('.')[0] + '/' + location.pathname.split('/')[1]
  : 'KernelScript-Repo/submission';
const github = 'https://github.com/' + project;
el('repo').href = github;
function update() {
  const publish = el('kind').value === 'submission';
  el('publish').disabled = el('publish').hidden = !publish;
  el('description').textContent = publish ? '脚本简介' : '说明或理由';
  el('subject').textContent = publish ? '脚本 ID' : '脚本 ID 或标题';
  el('error').textContent = '';
}
el('kind').onchange = update;
update();
el('submission').onsubmit = event => {
  event.preventDefault();
  const kind = el('kind').value;
  const id = el('id').value.trim();
  const summary = el('summary').value.trim();
  const version = el('version').value;
  let body = summary;
  if (!id || !summary) {el('error').textContent = '请填写完整内容。'; return;}
  if (kind === 'submission') {
    if (!/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}$/.test(id) || (id.startsWith('io.github.') && id.split('.').length < 4)) {
      el('error').textContent = '请使用小写的反向域名，或 io.github.用户名.脚本名。'; return;
    }
    if (!/^[1-9]\d{0,8}$/.test(version)) {el('error').textContent = '请填写递增的正整数版本号。'; return;}
    body = 'Source: ' + el('source').value + '\nVersion: ' + version + '\nSummary: ' + summary.replace(/\s+/g,' ');
  }
  const query = new URLSearchParams({title: '[' + kind + '] ' + id, body});
  location.assign(github + '/issues/new?' + query);
};
