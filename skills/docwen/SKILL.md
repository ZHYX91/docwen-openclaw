---
name: docwen
description: Check and convert local documents with the registered DocWen tools.
metadata: { "openclaw": { "requires": { "config": ["plugins.entries.docwen.enabled"] } } }
---

# DocWen

Use the registered `docwen_*` tools. Never construct a shell command for DocWen.

## Read first

1. Call `docwen_info` and wait for it to finish before other DocWen calls. Verify Machine Protocol v2, Artifact Bundle v3, capability availability, and health.
2. Use `docwen_inspect` before choosing an operation for an unfamiliar input.
3. Use `docwen_resources` when a format, template, optimization, or numbering scheme must be selected.
4. When a template is required, call `docwen_resources` with `kind="templates"` and pass the returned canonical resource `id` to `docwen_convert.template`. Never pass a file path or display name.
5. `docwen_validate_markdown` is read-only: it returns the structured report and removes its request-owned staging area.
6. For an existing DOCX, use the optional `docwen_validate_docx` tool only when `validate.docx` is advertised. Choose a separate `outputDir`; the result is a copy with comments. For Markdown-to-DOCX export, use `docwen_convert.proofread` only when the selected capability advertises it. Its `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule`, and `enableSensitiveWord` booleans control proofreading of the generated Word document. Omit a rule to use the installed defaults; do not run a separate Markdown check unless requested.

Run DocWen tools sequentially, including read-only checks; do not batch them in `Promise.all`. Windows Store installations can reject overlapping process starts under separate ownership jobs. Keep the existing process cleanup protection and complete each check before starting the next DocWen tool.

In Code Mode, keep the full `docwen_info` result available for capability checks, but emit only `machine_protocol`, `artifact_bundle_schema`, `health`, and the selected capability's identity, availability, input shape, and option schema. `capabilities` is an array; find the needed entry by `capability_id`. Dumping the entire catalog can truncate other results from the same call. Prefer forward slashes in Windows host paths inside code so backslashes are not consumed as string escapes; the paths must still identify the caller's exact files.

## Write safety

The following tools are optional because they persist or replace files:

- `docwen_convert`
- `docwen_validate_docx`
- `docwen_number_markdown`
- `docwen_merge_pdfs`
- `docwen_split_pdf`
- `docwen_merge_tables`
- `docwen_merge_images_to_tiff`

Before calling a write tool:

- confirm every input and `outputDir` is an exact absolute path on the OpenClaw Gateway host;
- for typed `inputs`, provide every `file`, `kind`, `role`, and `logicalPath` explicitly. `logicalPath` is a unique case-sensitive relative POSIX path in the request virtual root; never infer it from a physical parent directory, CWD, or sibling file;
- use `source` for a primary document or standalone resource. Use `linked_resource`, `bibliography`, and `citation_style` only with `kind="resource"`;
- for an ordinary Markdown-to-DOCX conversion, supply the Markdown file as a `source` document and every referenced image as an explicit `linked_resource`. Proceed only if the installed DocWen advertises `convert.markdown_source.to_docx` for those inputs. Do not manufacture resolved-document JSON to work around an unavailable capability;
- linked images are embedded by that Markdown-to-DOCX capability without a `keepImages` flag. Omit `keepImages`, `ocr`, and `ocrLanguage` for this task unless the selected capability explicitly advertises the corresponding options. A request to preserve images or avoid OCR does not authorize unsupported flags, even `ocr=false`;
- when the caller already supplies resolved-document JSON for `convert.markdown.to_docx`, pass exactly one `neutral_document` with `kind="document"` and one `numbering_export_plan` with `kind="resource"`; do not mix `source`, linked images, bibliography, citation styles, or extra inputs into this separate capability;
- treat `outputDir` as one complete Artifact Bundle, not as a single output filename;
- do not set `overwrite=true` unless the user explicitly authorized replacement of that exact directory;
- preserve the caller's input order for merge operations;
- do not retry a write automatically after it starts;
- list every committed artifact and identify the preferred file when `output.preferred_artifact` contains a path. For peer outputs this field can be `null`.

`docwen_number_markdown` requires exactly one of an explicit `outputDir` or explicit `inPlace=true`. Never infer in-place modification. An in-place operation is bound to the source version read at task start; if the source changes while DocWen is preparing the result, report the conflict and leave the newer file untouched.

Read `status` and `publication.state` before reporting a write result. `published` results include valid output paths even when `status="warning"`; report `publication.warnings` without repeating the write. `unconfirmed` means publication or restoration could not be confirmed: preserve and report `publication.recovery`, and do not retry or delete its paths automatically. `not_published` means no new output was committed; review the reported failure before another attempt. Always honor `publication.retry`; cleanup failures never authorize another write.

When the user needs to preview, copy or share diagnostics, show only the returned `diagnostic_summary` as JSON and use exactly that object for copying. Do not add raw errors, full tool results, reports, paths, configuration, document text or command lines. Operational output and recovery paths remain available separately for the current task; they are not part of the shareable diagnostic summary.

Use `diagnostic_summary.recovery_action` to explain the next step. Reprepare a changed source before a new attempt and invalidate old report locations or repairs. Review a changed destination, choose another output directory for an existing target, inspect missing dependencies, or wait for an active writer as applicable. These actions and the producer's `reported_retryable` flag do not authorize automatic writes, overwrites or deletion. A read failure has no output publication and returns a structured failed result.

## Artifact semantics

The Bundle's `document`, `fragment`, and `resource` kinds and its relations describe output semantics. They do not authorize another product's page, node, or workspace structure. Preserve the complete committed Bundle directory unless the user explicitly requests a later import or cleanup operation. Use the returned Bundle for hashes and relationships; the output contains only declared logical artifacts, with no hidden consumer manifest.

A DocWen template is a resource identity, not a host path. Treat `origin`, `is_default`, and other template metadata returned by newer DocWen builds as descriptive facts; the canonical `id` remains the only value sent back in conversion requests.

## Availability

This plugin requires an operator-configured absolute `binaryPath`. It does not download or install DocWen. If the executable, protocol, capability, integrity check, or transaction fails, return the actionable error and stop.
