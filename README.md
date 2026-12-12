# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Use DocWen from OpenClaw to check documents, convert files, and work with PDFs and spreadsheets. The files stay on the computer running your OpenClaw Gateway. The plugin uses DocWen installed on that computer to process them locally.

Install **DocWen 0.24.2 or later** separately before using this plugin. [Download the plugin](https://github.com/ZHYX91/docwen-openclaw/releases).

**OpenClaw requirement.** Use Gateway and plugin API version `2026.10.5`.

## What you can do

- Check a file's format and see which conversions are available.
- Check Markdown for problems without editing the original.
- Convert documents, merge or split PDFs, and combine spreadsheets or images.

## Quick start

1. **Install DocWen separately.** On the Windows x64 or Ubuntu 24.04 x64 computer running your Gateway, install a compatible [DocWen release](https://github.com/ZHYX91/docwen/releases) (0.24.2 or later). Find the full absolute path to `DocWenCLI.exe` on Windows or `DocWenCLI` on Linux. Installing this plugin does **not** install DocWen.
2. **Install the OpenClaw plugin.** Download the matching `openclaw-docwen-X.Y.Z.tgz` asset from [this plugin's release page](https://github.com/ZHYX91/docwen-openclaw/releases) and install it on the Gateway host:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   In an interactive installation, OpenClaw asks you to review the plugin’s capabilities.

3. **Point the plugin to DocWen.** Set `plugins.entries.docwen.config.binaryPath` to the absolute path of the installed DocWenCLI on your Gateway computer.

   Version 4 starts read-only, including after an upgrade and under the `full` profile. To allow conversion only, set `plugins.entries.docwen.config.writeTools` to `["docwen_convert"]`. Gateway restrictions still apply.

   For read-only use, add the write-tool names from the [example configuration](openclaw-config.example.json5) to `tools.deny` and keep the entries already there. If `docwen_info` is missing, see [tool access settings](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#tool-access).

   To enable a single write tool such as `docwen_convert`, remove its entry from the deny list that applies to the agent. If the profile excludes the tool, use `alsoAllow` to extend the profile. If an explicit `allow` list also applies, add the tool there too. Use separate scopes when both keys are needed.

4. **Test the connection without changing files.** Ask OpenClaw to run `docwen_info` to check that DocWen is ready. Then use `docwen_inspect` to check a file, `docwen_resources` to find a format or template, or `docwen_validate_markdown` to check Markdown. When you want to convert a file, allow the relevant tool and choose its output folder.

Conversion tools take absolute paths on the Gateway computer. Choose a new output folder for each run. Existing folders and input files are left intact. If a write's result is uncertain, the plugin will not retry it automatically. See [worked examples](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.en.md) for common tasks and [the configuration reference](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) for settings.

File inspection can identify content even when a file has no recognizable extension. For conversion, use a copy with an extension that matches the detected format, such as `.docx` for a Word document.

`docwen_info` without arguments shows DocWen’s health, the plugin’s conversion targets, and summaries of DocWen Core’s Machine capabilities with IDs, operations, and availability. To inspect a capability’s inputs and options, pass its exact ID as `capabilityId`. To run an operation, choose a registered tool the current OpenClaw agent is allowed to use and follow that tool’s input fields. The format catalog in `docwen_resources` lists formats recognized by DocWen.

On Linux, if the plugin reports that the output filesystem is unsupported, choose a folder on the native Linux filesystem. This can happen with Windows drives mounted in WSL.

**Markdown with images:** For Markdown → Word, call `docwen_info` with `{"capabilityId":"convert.markdown_source.to_docx"}` to check the capability and its options. Provide the Markdown as a `source` document and each linked image explicitly as a `linked_resource`, with a `logicalPath` matching the link written in the Markdown. All physical file paths must be on the Gateway computer. The plugin does not search neighboring folders for images. Add `keepImages`, `ocr`, or `ocrLanguage` only if the selected capability advertises that option; don't add them just to request ordinary embedded images.

`docwen_validate_markdown` shows how many findings each rule produced. To check the Markdown again and save a detailed JSON report, run `DocWenCLI validate input.md --report report.json` in a terminal on the Gateway computer. This run uses the local DocWen settings. The rule and skip options from OpenClaw apply only to the earlier tool call. To select symbol correction explicitly, add `--check symbol`. If your shell cannot find `DocWenCLI`, use the full executable path configured in `binaryPath`. In Windows PowerShell, put `&` before the quoted executable path.

To disable the plugin, run `openclaw plugins disable docwen`. Its output files stay in the folders you chose.

## How it works

OpenClaw calls the local DocWen executable. Checking a file leaves it intact. Converting or merging files requires an output folder that you choose. The plugin validates results before saving them and does not automatically repeat an uncertain write.

Paths must refer to files on the **Gateway computer**, not another device connected to OpenClaw. See the [technical and safety details](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) for the exact input rules, cancellation behavior, and recovery states.

## Tools

| Tool                          | What it does                                         | File access   |
| ----------------------------- | ---------------------------------------------------- | ------------- |
| `docwen_info`                 | Check the DocWen installation and available features | Read-only     |
| `docwen_inspect`              | Identify a file's format and available actions       | Read-only     |
| `docwen_resources`            | Browse formats, templates, and numbering schemes     | Read-only     |
| `docwen_validate_markdown`    | Check Markdown and count findings by rule            | Read-only     |
| `docwen_convert`              | Convert files into the chosen format                 | Writes output |
| `docwen_validate_docx`        | Check an existing DOCX and save a copy with comments | Writes output |
| `docwen_number_markdown`      | Add or remove Markdown heading numbers               | Writes output |
| `docwen_merge_pdfs`           | Combine PDFs in the given order                      | Writes output |
| `docwen_split_pdf`            | Save selected and remaining PDF pages as two files   | Writes output |
| `docwen_merge_tables`         | Combine spreadsheets                                 | Writes output |
| `docwen_merge_images_to_tiff` | Combine images into a TIFF                           | Writes output |

To add comments to an existing Word file, allow `docwen_validate_docx` and choose a separate `outputDir`. It preserves the source and returns the annotated copy in `output.preferred_artifact`. For Markdown → DOCX, the optional `docwen_convert.proofread` object accepts `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule`, and `enableSensitiveWord`; omitted rules use the installed defaults. Only the generated Word document is checked. Check `validate.docx` in the capability list and use `capabilityId` with `docwen_info` to check the selected conversion’s options. If `validate.docx` or the selected conversion’s `proofread` option is unavailable, update DocWen before using it. These options do not apply to spreadsheet exports.

Available conversions depend on your DocWen installation. The plugin checks the advertised features before starting a task. For input fields and write safeguards, see [the technical details](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Local development

```bash
node scripts/prepare-client.mjs
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Use `openclaw-config.example.json5` as the configuration shape. See [testing and package acceptance](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) for the test coverage and checks against a packaged DocWen release.

## Releases

Install a plugin release from the [GitHub Releases page](https://github.com/ZHYX91/docwen-openclaw/releases). For building, testing, verifying and publishing a release, see the [maintainer release guide](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). Installing this plugin never installs or upgrades DocWen.

For a map of the source files, see the [technical details](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

The packaged proofreading-report schema comes from DocWen and retains its AGPL-3.0-or-later license. Its source and license are available in the [pinned contract snapshot](https://github.com/ZHYX91/docwen-openclaw/tree/main/contracts/docwen).

## Support and feedback

Use [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) for questions, bug reports and suggestions. For sensitive matters or suspected vulnerabilities, use only [GitHub private vulnerability reporting](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Only the repository owner and invited collaborators may submit pull requests.
