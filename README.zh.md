# ph-dsh-image

面向 DeepSeek Harness 的图片生成与指令式改图插件：连接用户自己配置的 new-api 服务，在对话中生成和修改图片，并在 DSH 右侧栏使用原生无限画布。

## 安装

用固定完整提交安装，设置页的一键升级才能交给 DSH 插件管理器执行：

```
github:YaoGUanquan/ph-dsh-image#<完整提交哈希>
```

本地开发可以把当前目录作为本地插件添加；本地目录安装能正常使用，但设置页的升级按钮会说明无法就地更新。

可直接转发的安装提示词、插件页面手动安装步骤和常见问题见 [docs/INSTALL.md](docs/INSTALL.md)。

不需要安装时构建或安装脚本：宿主代码是普通 ESM，客户端模块直接发布。

## 设置

打开 **设置 → 图片**：

1. 填写 new-api 服务地址，包含版本前缀，例如 `https://your-service.example/v1`。
2. 填写该服务的 API Key；它保存在 DSH 凭据服务中，不写入插件数据。
3. 填写生成模型和修改模型；可以用“检测连接”从 `/models` 读取候选。
4. 选择输出文件夹。

设置会自动保存：模型选择、服务地址和默认参数在修改后自动落盘，API Key 在输入框失去焦点或连接检测成功后保存；重新打开设置会恢复已保存的值。

完整行为和限制见 [docs/DETAIL.md](docs/DETAIL.md)。

## 对话工具

- `image_generate`：生成新图片并保存到输出文件夹。
- `image_edit`：用图片编辑接口修改已有图片，可带画布蒙版；不会退回重新生成。
- `image_assets`：查看当前会话的图片和画布选中项。

## 数据位置

插件内部的版本化记录和原图保存在 `$DSH_HOME/data/ph-dsh-image`（默认 `~/.dsh/data/ph-dsh-image`），缓存在 `$DSH_HOME/cache/ph-dsh-image`。结果还会复制到设置中的输出文件夹，导出永不覆盖已有文件。

## 开发

需要 Node 20 或更新版本。

```
npm test
npm run check
```

测试使用 Node 自带测试运行器和本地模拟 Images API，不需要真实密钥或外网请求。

## 发布

设置页的升级按钮读取仓库最新 GitHub Release 中的 `latest.json` 资产。发布工作流会用 `package.json`、被打标签的提交和配置的已验证 DSH 版本生成它：

1. 修改 `package.json` 的 `version` 并推送提交。
2. 推送匹配的标签，例如 `v0.2.0`。
3. 打标签前在仓库 Variables 中设置 `DSH_TESTED_VERSIONS`（逗号分隔），可选设置 `DSH_MIN_VERSION`。

工作流会核对标签与包版本、运行测试、生成包含完整提交哈希的 `latest.json`，并发布 GitHub Release。升级时由 DSH 插件管理器按该提交安装。
