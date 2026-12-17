# KernelScript 脚本仓库

[申请脚本仓库](https://kernelscript-repo.github.io/submission/) · [查看我的申请](https://github.com/KernelScript-Repo/submission/issues?q=is%3Aissue+author%3A%40me) · [已收录脚本](./catalog.json)

## 发布一个脚本

1. 使用自己将要维护脚本的 GitHub 账号，打开[投稿页](https://kernelscript-repo.github.io/submission/)，填写脚本 ID 和简介，在 GitHub 确认提交 Issue。每个脚本只需申请一次。
2. 验证通过后，机器人会在 `KernelScript-Repo` 组织下创建同名公开仓库。打开 Issue 回复里的邀请链接并接受维护权限。已有维护权限的账号可直接打开仓库。
3. 在 KernelScript 的「脚本 → ⋯ → 直接分享」或「仓库 → 投稿」导出单份 `script.json`。移除私人信息，检查命令、输入文字和邮件内容。将文件上传到分配的仓库默认分支根目录，最大 192 KiB。可以在 `README.md` 编写说明、截图和更新记录。
4. 机器人按每 15 分钟一次的计划检查仓库，GitHub 调度可能延迟。首次收录或文件校验出错时会回复原 Issue。打开客户端的「仓库」并下拉刷新。

更新时在同一仓库直接替换 `script.json`。首次收录为 v1，文件内容变化并通过检查后版本号递增。只改 README 不会增加脚本版本。客户端按已收录的 Git 提交下载脚本，已有本地副本不受影响。自动检查涵盖申请人身份和文件格式，使用者仍需在运行前确认脚本行为。

## 选择脚本 ID

ID 将用作组织仓库名，最长 100 个字符。它标识你的作品，目标应用的包名写在脚本中。

- 无域名时，用户名转小写、连字符换成下划线。例如 `My-Name` 可以申请 `io.github.my_name.morning`。
- 持有 `example.com` 时，可以申请 `com.example.morning`。请在根域（通常为 `@`）添加以下 TXT，替换成申请人自己的 GitHub 用户名。

```text
kernelscript-repo-verification=My-Name
```

多级公共后缀也受支持，例如 `uk.co.example.morning` 检查 `example.co.uk`。等待 DNS 生效后可编辑原 Issue 重试。转移、申诉、反馈和建议由维护者处理。

## 手动申请

在 [Issues](https://github.com/KernelScript-Repo/submission/issues/new) 创建标题为 `[submission] io.github.my_name.morning` 的 Issue，正文写为一行。

```text
Summary: 早起提醒，使用系统时钟
```

## 维护

- GitHub Pages 的来源为 `main /docs`。启用 Issues 和 Actions，允许工作流写入本仓库索引、登记记录和 Issue。只在受信任的默认分支运行。
- 组织安装专用 GitHub App，需要仓库管理读写和内容读取权限，并覆盖未来新建仓库。在投稿仓库设置 Actions 变量 `REGISTRY_APP_ID` 和密钥 `REGISTRY_APP_PRIVATE_KEY`。建仓工作流使用短期安装令牌，定时检查只请求内容读取权限。脚本仓库关闭 Actions，作者仅获得自己仓库的维护权限。
- `registrations.json` 绑定原始 Issue、账号数字 ID 和仓库数字 ID。已存在且未登记的仓库不会自动授予权限。授权中断时可在「申请组织仓库」工作流输入开放的 Issue 编号重试。可手动运行「同步组织脚本」立即检查上传。
- `catalog.json` 的 `author/source` 保留 GitHub 下载路径，`maintainer` 记录投稿账号。旧条目保持兼容。只有成功校验后才更新索引，提交的脚本仅作为数据读取。
- 开发环境使用 Node.js 22 或更高版本。执行 `npm ci --ignore-scripts` 和 `npm test` 运行模拟 GitHub 和 DNS 的测试。
