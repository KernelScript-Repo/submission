# KernelScript 脚本仓库

这里维护社区脚本索引、投稿页和收录机器人。脚本由作者保存在自己的公开仓库。KernelScript 从索引里记录的 Git 提交下载对应版本。

[提交或更新脚本](https://kernelscript-repo.github.io/submission/) · [查看索引](./catalog.json) · [查看申请](https://github.com/KernelScript-Repo/submission/issues)

首次体验可搜索「入门 · 读取两次时间」。这个[示例脚本](./script.json)由仓库维护者提供，读取设备时间，等待一秒后再次读取。

## 分享脚本

1. 在 KernelScript 打开「仓库 → 投稿 → 选择本地脚本」，把一个脚本保存为 `script.json`。请检查脚本里的输入文字、邮箱地址、命令和其他私人内容。本机模板和联动配置需要在接收设备上重新选择。
2. 用自己的 GitHub 个人账号[新建公开仓库](https://github.com/new)。将文件放到默认分支的根目录，每个仓库对应一个脚本。文件最多 192 KiB。
3. 在[投稿页](https://kernelscript-repo.github.io/submission/)填写脚本 ID、仓库名、版本号和简介。在 GitHub 核对预填的内容，再提交 Issue。
4. 机器人会在 Issue 回复。收录后打开手机仓库下拉刷新。GitHub 的缓存可能需要几分钟更新。

更新时先提交新的文件，再用同一脚本 ID 和更高的整数版本号申请。已下载的本地副本由使用者决定是否替换。

## 选择脚本 ID

如果 GitHub 用户名为 `My-Name`，可以用 `io.github.my_name.morning`。账号名转小写，连字符改为下划线。机器人使用 Issue 作者的真实账号和 GitHub 数字 ID 校验归属。

如果你持有 `example.com`，可以用 `com.example.morning`。在 DNS 管理页为根域添加 TXT 记录，主机记录通常填 `@`。下例的 `My-Name` 请替换成提交 Issue 的账号名。

```text
kernelscript-repo-verification=My-Name
```

域名校验支持多级公共后缀，例如 `uk.co.example.morning` 检查 `example.co.uk`。域名里的连字符在脚本 ID 里写为下划线。保留 TXT 记录方便后续更新。如果记录还在生效，稍后编辑申请或重新打开 Issue 即可重试。

脚本 ID 代表作者的作品。目标应用包名来自 `script.json`，无需持有目标应用的域名。归属转移、申诉、问题反馈和功能建议可在投稿页选择相应类型，由维护者处理。

## 手动创建申请

在 [Issues](https://github.com/KernelScript-Repo/submission/issues/new) 新建标题为 `[submission] io.github.my_name.morning` 的 Issue。正文格式如下，仓库名只填名称部分。

```text
Source: morning-script
Version: 1
Summary: 早起提醒，使用系统时钟
```

## 维护与测试

- 仓库默认分支为 `main`。启用 Issues 和 GitHub Actions，在 Settings → Pages 选择 Deploy from a branch，来源为 `main` 的 `/docs`。
- 工作流使用 GitHub 自动提供的 `GITHUB_TOKEN`。允许其写入本仓库索引、评论和关闭 Issue。分支规则需要允许机器人更新 `catalog.json`。
- 工作流在申请创建、编辑或重新打开时校验账号或 TXT、公开仓库归属、文件结构和版本。索引固定到默认分支当时的 40 位提交 SHA。机器人只读取投稿文件。作者验证只证明归属，脚本行为需使用者在运行前自行检查。
- 使用 Node.js 22 或更高版本，在本目录执行 `npm ci --ignore-scripts`，再执行 `npm test`。测试使用模拟的 GitHub 和 DNS 响应。
