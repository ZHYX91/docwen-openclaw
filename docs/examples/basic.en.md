# Worked examples

Use absolute paths on the Gateway computer. Call `docwen_info` and enable `docwen_convert` before writing files.

By default, `language: "auto"` uses the output language saved in DocWen for operations that support it. Document text keeps its original language.

## Convert Word to Markdown with images

Check the file with `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Run `docwen_convert` with a new output folder. The original Word document stays in place.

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

## Convert Markdown and its linked images to Word

Check that `docwen_info` lists `convert.markdown_source.to_docx`. If the Markdown links to `assets/chart.png`, give `docwen_convert` both files.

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

Use `file` for the real location and `logicalPath` for the path within the document set. List each linked image separately. This route embeds those images without `keepImages`; pass image or OCR options only when the capability offers them.

For integrations that already provide a parsed document and a numbering plan, see the [technical reference](../technical-details.md#tool-write-behavior).

The heading numbering tool writes the Markdown file to a new folder. Relative image and file links are kept as written. To open those links from the new copy, put the linked files at the same relative locations.

## Find the result or recover a write

Open the files listed in `output.artifacts` and keep linked images beside the Markdown in their original folders. If several files have equal standing, `output.preferred_artifact` may be `null`.

With `warning` and `published`, the files are already saved. With `unconfirmed`, inspect the returned recovery paths before retrying or deleting anything. Share only `diagnostic_summary` when reporting a problem; the result separately includes output or recovery paths.

If `docwen_info` returns `docwen_machine_host_unsupported` in a Linux container, check whether the Gateway process can read the process child lists in `/proc`. Use a supported host that exposes them before trying the conversion.
