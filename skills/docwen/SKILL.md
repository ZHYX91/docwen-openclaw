---
name: docwen
description: Check and convert local documents with the registered DocWen tools.
metadata: { "openclaw": { "requires": { "config": ["plugins.entries.docwen.enabled"] } } }
---

# DocWen

Use the registered `docwen_*` tools. Never construct a shell command for DocWen.

## Read first

1. Call `docwen_info` with `{}` and wait for it to finish before other DocWen calls. Verify Machine Protocol v2, Artifact Bundle v3, capability availability, and health.
2. Use `docwen_inspect` before choosing an operation for an unfamiliar input.
3. Use `docwen_resources` when a format, template, optimization, or numbering scheme must be selected.
4. When a template is required, call `docwen_resources` with `kind="templates"` and pass the returned canonical resource `id` to `docwen_convert.template`. Never pass a file path or display name.
5. `docwen_validate_markdown` is read-only. It returns the effective `checks_enabled` settings and counts by rule. With `markdown_proofread_skipped`, explain that no rule ran and how to enable rules for a future check.
6. For an existing DOCX, use the optional `docwen_validate_docx` tool only when `validate.docx` is advertised. Choose a separate `outputDir`. The result is a copy with comments. If the recovery action is `enable_proofreading_rules`, explain that no copy was saved and that Word proofreading requires at least one enabled rule. For Markdown-to-DOCX export, use `docwen_convert.proofread` only when the selected capability advertises it. Its `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule`, and `enableSensitiveWord` booleans control proofreading of the generated Word document. Omit a rule to use the installed defaults. Run a separate Markdown check when requested.

The format catalog lists formats recognized by Core. Choose a registered tool allowed for the current OpenClaw agent and follow its input schema. `docwen_info.capabilities` summarizes Core’s Machine capabilities. For a conversion, check the requested output against `docwen_info.conversion_targets` and fetch the full `capability` with the exact, case-sensitive `capabilityId`. Use the Core details to check compatibility, including the input kinds and roles required for parameters the registered tool accepts. For example, the built-in PDF and Excel merge operations use `kind="resource"` for their source files. If an ID is unrecognized, check the advertised IDs before making another request.

Use only the arguments and behavior exposed by the registered tool. Core’s `split.pdf.every_page` is a separate capability. `docwen_split_pdf` always splits into selected pages and remaining pages. For DOCX → Markdown, use the registered `keepImages` control in `docwen_convert`. Core’s `image_mode: "base64"` is outside that tool’s inputs.

Run DocWen tools sequentially, including read-only checks; do not batch them in `Promise.all`. Windows Store installations can reject overlapping process starts under separate ownership jobs. Keep the existing process cleanup protection and complete each check before starting the next DocWen tool.

In Code Mode, choose an ID from the overview’s `capabilities` array and fetch the matching `capability` by passing `capabilityId` to `docwen_info`. Emit the connection metadata and the selected capability fields needed for the task. Use forward slashes in Windows host paths inside code so backslashes are not consumed as string escapes. The paths must identify the caller’s exact files.

## Write safety

These optional tools write their results to a new output folder. Each needs both an explicit plugin grant in `plugins.entries.docwen.config.writeTools` and permission under the current Gateway policy. If the recovery action is `review_write_permissions`, tell the user which tool was denied. Leave settings unchanged and stop the write. Do not substitute another tool or retry automatically.

- `docwen_convert`
- `docwen_validate_docx`
- `docwen_number_markdown`
- `docwen_merge_pdfs`
- `docwen_split_pdf` saves two PDFs, one with the selected pages and one with the remaining pages. Leave at least one page unselected.
- `docwen_merge_tables`
- `docwen_merge_images_to_tiff`

Before calling a write tool:

- confirm every input and `outputDir` is an exact absolute path on the OpenClaw Gateway host;
- for typed `inputs`, provide every `file`, `kind`, `role`, and `logicalPath` explicitly. Use a unique, case-sensitive relative POSIX path of up to 1,024 characters and keep colons out of the first segment;
- use `source` for a primary document or standalone resource. Use `linked_resource`, `bibliography`, and `citation_style` only with `kind="resource"`;
- for an ordinary Markdown-to-DOCX conversion, supply the Markdown file as a `source` document and every referenced image as an explicit `linked_resource`. Proceed only if the installed DocWen advertises `convert.markdown_source.to_docx` for those inputs. Do not manufacture resolved-document JSON to work around an unavailable capability;
- linked images are embedded by that Markdown-to-DOCX capability without a `keepImages` flag. Omit `keepImages`, `ocr`, and `ocrLanguage` for this task unless the selected capability explicitly advertises the corresponding options. A request to preserve images or avoid OCR does not authorize unsupported flags, even `ocr=false`;
- when the caller already supplies resolved-document JSON for `convert.markdown.to_docx`, pass exactly one `neutral_document` with `kind="document"` and one `numbering_export_plan` with `kind="resource"`; do not mix `source`, linked images, bibliography, citation styles, or extra inputs into this separate capability;
- treat `outputDir` as one complete Artifact Bundle, not as a single output filename;
- require a new absolute output directory for each write and preserve the input files and every existing destination;
- preserve the caller's input order for merge operations;
- do not retry a write automatically after it starts;
- list every committed artifact and identify the preferred file when `output.preferred_artifact` contains a path. For peer outputs this field can be `null`.

Markdown numbering saves just the updated Markdown file in a new folder. Relative links keep their original text, so opening them from the new folder requires the linked files at matching relative locations. Markdown proofreading reports counts by rule. Suggest running the local DocWen CLI with the report option when the user needs full findings.

If `cleanup.release_pending` or `cleanup.external_changes` is true, preserve the workspace and stop. Report the need for operator review. Do not delete files, restart the Gateway or retry the task.

Read `status` and `publication.state` before reporting a write result. `published` results include valid output paths even when `status="warning"`. Explain any delivery quality warnings and cleanup warnings without repeating the write. `unconfirmed` means publication could not be confirmed: preserve and report `publication.recovery`, and do not retry or delete its paths automatically. `not_published` means no new output was committed; review the reported failure before another attempt. Always honor `publication.retry`; cleanup failures never authorize another write.

Explain `diagnostic_summary.quality_warning_codes` in the user's language. The count includes repeated warnings and serious notices from DocWen. Cleanup warnings appear separately in `diagnostic_summary.warning_codes`.

- With `MD2DOCX-NOTE-FIELD-UPDATE-REQUIRED`, update fields in Word after pagination and before printing or exporting to PDF so repeated note references show their numbers.
- With `MD2DOCX-EMBED-SOURCE-MISSING`, some images or embedded files could not be found. Check the source links and supply the missing files.
- With `DOCX2MD-NOTE-DEFINITION-LOSS`, some note contents could not be read. Check the placeholders in the Markdown against the original Word file.
- With `DOCX2MD-TABLE-ROLES-STALE`, DocWen could not restore some table header settings. Check the converted tables against the Word file.
- With `POSTPROCESS_PROOFREAD_SKIPPED`, the Word document was saved without proofreading because all checks were disabled. Enable the checks you want before requesting proofreading.
- With `other_quality_warning`, DocWen reported an additional warning. Review the delivered file against its source before using it.

When `cleanup.staging_paths` lists retained temporary folders, show them to the operator for this call. If `cleanup.unconfirmed_location` is true, say that a temporary folder could not be located safely. Keep the published files and let the operator verify ownership before any cleanup.

When the user needs to preview, copy or share diagnostics, show only the returned `diagnostic_summary` as JSON and use exactly that object for copying. Do not add raw errors, full tool results, reports, paths, configuration, document text or command lines. Operational output and recovery paths remain available separately for the current task; they are not part of the shareable diagnostic summary.

Use `diagnostic_summary.recovery_action` to explain the next step. Reprepare a changed source before a new attempt and invalidate old report locations or repairs. Review a changed destination, choose another output directory for an existing target, inspect missing dependencies, or wait for an active writer as applicable. These actions and the producer's `reported_retryable` flag do not authorize automatic writes, overwrites or deletion. A read failure has no output publication and returns a structured failed result.

For `check_pdf_pages`, check the page range and leave at least one page unselected. For `choose_pdf_without_shared_fields`, explain that this document has form fields shared across pages and DocWen cannot split it safely.

For `choose_valid_input`, tell the user to get a fresh copy of the original file or save it again in the app that created it. For `inspect_input_format`, use `docwen_inspect` and tell the user which format to choose based on the detected content. If inspection cannot identify the format, ask the user to export a copy from the original app. For `choose_nonempty_input`, select a file that contains data. For `choose_supported_input_format`, export a copy in a supported format.

For `check_file_extension`, use file inspection to identify the format. Ask the user to use a copy named with an extension that matches the detected format before converting.

## Artifact semantics

The Bundle's `document`, `fragment`, and `resource` kinds and its relations describe output semantics. They do not authorize another product's page, node, or workspace structure. Preserve the complete committed Bundle directory unless the user explicitly requests a later import or cleanup operation. Use the returned output paths to locate the committed files.

A DocWen template is a resource identity, not a host path. Treat `origin`, `is_default`, and other template metadata returned by newer DocWen builds as descriptive facts; the canonical `id` remains the only value sent back in conversion requests.

## Availability

This plugin requires an operator-configured absolute `binaryPath`. It does not download or install DocWen. If the executable, protocol, capability, integrity check, or transaction fails, return the actionable error and stop.
