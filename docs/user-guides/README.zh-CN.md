# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

在 OpenClaw 中使用 **DocWen · 博文简记** 检查文档、转换文件，并处理 PDF 和电子表格。博文简记在运行 OpenClaw Gateway 的电脑上就地处理文件。

使用本插件前，请先单独安装 **DocWen 0.24.2 或更高版本**。[下载插件](https://github.com/ZHYX91/docwen-openclaw/releases)。

**OpenClaw 版本要求。** 使用 `2026.10.5` 版 Gateway 和插件 API。

## 能做什么

- 查看文件格式和可用的转换方式。
- 检查 Markdown 中的问题，不改动原文件。
- 转换文档、合并或拆分 PDF，以及合并电子表格或图片。

## 快速开始

1. **单独安装 DocWen。** 在运行 Gateway 的 Windows x64 或 Ubuntu 24.04 x64 电脑上，安装兼容的 [DocWen 版本](https://github.com/ZHYX91/docwen/releases)（0.24.2 或更高版本）。找到 Windows 上 `DocWenCLI.exe` 或 Linux 上 `DocWenCLI` 的完整绝对路径。安装本插件**不会同时安装 DocWen**。
2. **安装 OpenClaw 插件。** 从[插件发布页面](https://github.com/ZHYX91/docwen-openclaw/releases)下载对应版本的 `openclaw-docwen-X.Y.Z.tgz`，然后在运行 Gateway 的电脑上安装：

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   交互安装时，OpenClaw 会请你查看插件能做什么。

3. **告诉插件 DocWen 装在哪里。** 把 `plugins.entries.docwen.config.binaryPath` 设为 Gateway 电脑上已安装的 DocWenCLI 的绝对路径。

   4.0 默认只读，升级后或使用 `full` 配置时也一样。若只允许转换，请将 `plugins.entries.docwen.config.writeTools` 设为 `["docwen_convert"]`。Gateway 的权限限制仍然生效。

   如果只想检查文件，把[配置示例](../../openclaw-config.example.json5)中的写入工具名称加入 `tools.deny`，保留原有的拒绝项。若找不到 `docwen_info`，请查看[工具权限设置（英文）](../technical-details.md#tool-access)。

   要开放某一个写入工具，例如 `docwen_convert`，先从该智能体适用的拒绝列表中移除这一项。如果当前配置档（`profile`）没有包含这个工具，用 `alsoAllow` 加进去。如果还有显式的 `allow` 列表限制，也要把工具加到该列表。需要两个键时，把它们放在不同层。

4. **先检查连接，不改动文件。** 请 OpenClaw 运行 `docwen_info`，确认 DocWen 已就绪。然后可以用 `docwen_inspect` 检查文件，用 `docwen_resources` 查找格式或模板，或用 `docwen_validate_markdown` 检查 Markdown。需要转换文件时，再启用对应工具并选择输出文件夹。

转换工具需要 Gateway 电脑上的绝对路径。每次选一个新输出文件夹，保留已有目录和输入文件。 写入结果无法确认时，插件不会自动重试。常见操作见[用法示例](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.md)，设置说明见[配置参考（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration)。

在 Linux 上，如果插件提示输出文件系统不受支持，请改用 Linux 原生文件系统中的文件夹。WSL 挂载的 Windows 盘可能出现这种情况。

检查文件时，即使文件没有可识别的扩展名，DocWen 也能尝试从内容判断格式。要转换这类文件，请先保存一份副本，并使用与识别格式相符的扩展名，例如 Word 文档用 `.docx`。

不带参数运行 `docwen_info`，可以查看 DocWen 的运行状态、插件支持的转换目标，以及 DocWen Core 公布的各项能力的 ID、操作类型和可用状态。要看某项能力的输入和选项，把准确的 ID 传给 `capabilityId`。要在 OpenClaw 中执行操作，请从当前智能体获准使用的注册工具中选择，并按该工具的参数填写。`docwen_resources` 的格式目录用于查看 DocWen 能识别的格式。

**Markdown 中的图片：** 将 Markdown 转为 Word 前，调用 `docwen_info` 并传入 `{"capabilityId":"convert.markdown_source.to_docx"}`，查看该能力是否可用以及支持哪些选项。Markdown 作为 `source` 文档提交，每张引用图片都要单独作为 `linked_resource` 提交，并让 `logicalPath` 对应原文中的图片路径。物理文件须位于 Gateway 电脑；插件不会自动寻找相邻图片。只有所选能力明确提供对应选项时才添加 `keepImages`、`ocr` 或 `ocrLanguage`，普通嵌入图片不需要擅自添加这些参数。

`docwen_validate_markdown` 会按规则统计问题数量。要重新校对并保存 JSON 明细报告，在运行 Gateway 的电脑上打开终端，执行 `DocWenCLI validate input.md --report report.json`。这次校对按本机 DocWen 的设置执行，之前在 OpenClaw 中选择的规则和跳过选项只对那次调用生效。要指定符号纠正，可加上 `--check symbol`。如果终端找不到 `DocWenCLI`，就用 `binaryPath` 中配置的可执行文件完整路径。Windows PowerShell 中，把路径用引号括起来，并在前面加 `&`。

## 工作方式

OpenClaw 调用本机的 DocWen 可执行文件。检查文件时会保留原文件。转换或合并文件时，由你选择输出文件夹。插件会在保存前验证结果，无法确认写入是否成功时不会自动重试。

路径必须指向**运行 Gateway 的电脑**上的文件，不能使用另一台连接 OpenClaw 的设备上的路径。具体输入规则、取消处理和恢复状态，见[技术与安全说明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 工具

| 工具                          | 作用                                     | 文件操作 |
| ----------------------------- | ---------------------------------------- | -------- |
| `docwen_info`                 | 检查 DocWen 安装情况和可用功能           | 只读     |
| `docwen_inspect`              | 识别文件格式和可用操作                   | 只读     |
| `docwen_resources`            | 浏览格式、模板和编号方案                 | 只读     |
| `docwen_validate_markdown`    | 检查 Markdown 并按规则统计问题           | 只读     |
| `docwen_convert`              | 将文件转换为指定格式                     | 写入结果 |
| `docwen_validate_docx`        | 校对现有 DOCX，保存带批注的副本          | 写入结果 |
| `docwen_number_markdown`      | 添加或删除 Markdown 标题编号             | 写入结果 |
| `docwen_merge_pdfs`           | 按指定顺序合并 PDF                       | 写入结果 |
| `docwen_split_pdf`            | 把选中的页面和剩余页面分别保存为两个 PDF | 写入结果 |
| `docwen_merge_tables`         | 合并电子表格                             | 写入结果 |
| `docwen_merge_images_to_tiff` | 将图片合并为一个 TIFF 文件               | 写入结果 |

需要给现有 Word 文件添加校对批注时，允许 `docwen_validate_docx` 并选择独立的 `outputDir`。原文件保持不变，`output.preferred_artifact` 指向带批注的副本。Markdown → DOCX 导出可通过 `docwen_convert.proofread` 传入 `enableSymbolPairing`、`enableSymbolCorrection`、`enableTyposRule` 和 `enableSensitiveWord`；未传入的规则使用已安装 DocWen 的默认设置。此时只校对生成的 Word 文档。从能力列表确认 `validate.docx` 是否可用，再用 `docwen_info` 的 `capabilityId` 查询所选转换的选项。若未提供 `validate.docx` 或所选转换的 `proofread` 选项，请更新 DocWen 后再使用。这些选项不适用于表格导出。

可用的转换功能取决于你安装的 DocWen。插件会在开始任务前检查 DocWen 提供的功能。输入字段和写入保护措施，见[技术说明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 本地开发

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

按照 `openclaw-config.example.json5` 中的结构填写配置。测试覆盖范围和使用打包版 DocWen 进行验证的方法，见[测试与安装包验证（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance)。

## 版本发布

从 [GitHub Releases 页面](https://github.com/ZHYX91/docwen-openclaw/releases)下载并安装插件。构建、测试、校验和发布流程，见[维护者发布指南（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md)。安装插件不会安装或升级 DocWen。

源码结构见[技术说明（英文）](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md)。

## 反馈与支持

使用 [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) 提问、报告问题或提出建议。敏感事项和疑似漏洞仅通过 [GitHub 私密漏洞报告](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new) 提交。仅仓库所有者和受邀协作者可提交 PR。
