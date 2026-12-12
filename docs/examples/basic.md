# 常见用法

下面的路径只是示例，请换成运行 OpenClaw Gateway 的电脑上的实际路径。先用 `docwen_info` 检查 **DocWen · 博文简记** 是否可用。转换前需要启用对应工具，并指定保存结果的文件夹。

默认的 `language: "auto"` 会在支持语言选项的操作中使用 DocWen 保存的输出语言，文档正文保留原有语言。

## Word 转 Markdown，并保留图片

先调用 `docwen_inspect` 检查文件：

```json
{ "file": "C:\\Documents\\report.docx" }
```

再调用 `docwen_convert`。下面的参数将 Markdown 和图片一起保存到 `report-result` 文件夹，不修改原 Word 文件：

```json
{
  "inputs": [
    {
      "file": "C:\\Documents\\report.docx",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.docx"
    }
  ],
  "to": "md",
  "outputDir": "C:\\Documents\\report-result",
  "keepImages": true,
  "ocr": false
}
```

`outputDir` 是本次结果专用的文件夹。如果它已经存在，请换一个新文件夹。

## Markdown 转 Word，并带上引用的图片

先检查 `docwen_info` 的能力列表中是否有可用的 `convert.markdown_source.to_docx`。如果当前 DocWen 没有这个能力，需要升级到提供该能力的版本。

假设 Markdown 中写着 `![图表](assets/chart.png)`，可以这样调用 `docwen_convert`：

```json
{
  "inputs": [
    {
      "file": "C:\\Notes\\report.md",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.md"
    },
    {
      "file": "C:\\Images\\chart.png",
      "kind": "resource",
      "role": "linked_resource",
      "logicalPath": "documents/assets/chart.png"
    }
  ],
  "to": "docx",
  "outputDir": "C:\\Documents\\word-result"
}
```

`file` 指向磁盘上的实际文件；`logicalPath` 用来对应文档里的相对链接。因此，图片的 `logicalPath` 要与 Markdown 中的 `assets/chart.png` 对得上，即使两个文件实际放在不同文件夹。每张引用的图片都需要单独列入 `inputs`；插件不会自动搜索相邻目录。

这条 Markdown 转 Word 路线会嵌入显式提供的引用图片，不需要设置 `keepImages: true`。只有所选能力明确提供对应选项时，才传入 `keepImages`、`ocr` 或 `ocrLanguage`；“保留图片、不做 OCR”的普通请求按上面的最小参数即可完成，不要为此添加不受支持的选项，即使是 `ocr: false`。

如果已有其他程序生成的解析文档 JSON 和编号计划 JSON，可以使用另一条 `convert.markdown.to_docx` 接口。它只接受一个 `neutral_document` 和一个 `numbering_export_plan`，不能与上面的 Markdown `source` 输入混用。普通 Markdown 文件使用前面的示例即可，详细字段见[技术参考](../technical-details.md#tool-write-behavior)。

标题编号工具只把 Markdown 保存到新目录，文中的相对链接按原样保留。要让新文件里的图片和附件链接正常打开，请把对应文件放到相同的相对位置。

## 找到结果

成功后，`output.artifacts` 列出本次保存的全部文件。如果 DocWen 指定了首选文件，`output.preferred_artifact` 会给出它的路径。如果几个文件同等重要，且 DocWen 没有指定首选项，这个字段为 `null`。Markdown 引用的图片也在结果文件夹中，移动结果时应一起保留。

如果返回 `status: "warning"` 且 `publication.state: "published"`，可以直接打开已经保存的结果。若此次操作还返回 `cleanup.staging_paths`，请在网关电脑上核对其中的临时目录，确认各自归属后再清理。如果返回 `unconfirmed`，请先检查恢复路径，保留现场文件，等待确认后再决定是否重试。

反馈问题时只分享 `diagnostic_summary`。输出路径和恢复路径在结果中单独列出。

如果在 Linux 容器里运行 `docwen_info` 时出现 `docwen_machine_host_unsupported`，请检查 Gateway 进程是否可读取 `/proc` 下的子进程列表。先换到能读取这些信息的受支持宿主，再尝试转换。
