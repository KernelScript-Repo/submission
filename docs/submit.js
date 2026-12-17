'use strict';
const el = id => document.getElementById(id);
const project = location.hostname.endsWith('.github.io') && location.pathname.split('/')[1]
  ? location.hostname.split('.')[0] + '/' + location.pathname.split('/')[1]
  : 'KernelScript-Repo/submission';
const github = 'https://github.com/' + project;
el('repo').href = github;
el('applications').href = github + '/issues?q=is%3Aissue+author%3A%40me';
function preview() {
  const id = el('id').value.trim();
  el('publish').textContent = id ? '仓库地址预览　' + project.split('/')[0] + '/' + id : '没有域名就用 io.github.用户名.脚本名';
}
el('id').oninput = preview;
function update() {
  const publish = el('kind').value === 'submission';
  el('publish').hidden = !publish;
  el('id').maxLength = publish ? 100 : 150;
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
  let body = summary;
  if (!id || !summary) {el('error').textContent = '请填写完整内容。'; return;}
  if (kind === 'submission') {
    if (!/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}$/.test(id) || id.length > 100 || id.endsWith('.git') || (id.startsWith('io.github.') && id.split('.').length < 4)) {
      el('error').textContent = '请使用小写的反向域名，或 io.github.用户名.脚本名。'; return;
    }
    body = 'Summary: ' + summary.replace(/\s+/g,' ');
  }
  const query = new URLSearchParams({title: '[' + kind + '] ' + id, body});
  location.assign(github + '/issues/new?' + query);
};
