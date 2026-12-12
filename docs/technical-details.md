# Technical details: DocWen for OpenClaw

This reference explains the implementation and safety boundaries behind the short [README](../README.md). It is intended for maintainers and for anyone automating file writes.

## Configuration

Put these settings under `plugins.entries.docwen.config`.

| Setting          | Default            | Purpose                                                                                           |
| ---------------- | ------------------ | ------------------------------------------------------------------------------------------------- |
| `writeTools`     | `[]`               | Exact names of permitted write tools. Duplicate entries, wildcards and unknown names are invalid. |
| `binaryPath`     | Must be configured | Full path to `DocWenCLI.exe` on Windows or `DocWenCLI` on Linux, on the Gateway computer          |
| `language`       | `auto`             | Language requested from the installed DocWen                                                      |
| `readTimeoutMs`  | `30000`            | Time limit for read requests, in milliseconds                                                     |
| `writeTimeoutMs` | `600000`           | Overall time limit for preparing and running a document task, in milliseconds                     |

Both time limits accept values from `1000` to `1800000`. With `language: "auto"`, the plugin omits the task locale and DocWen uses its independently saved output language. To request another output language, use a code accepted by the [configuration schema](../src/config.ts) and included in your DocWen installation; for example, Arabic uses `ar_SA`. Explicit language applies only to task options that support it; it does not translate document body text, follow the Core UI language, or change a selected template's stable ID. Resource display names may be localized independently. The plugin's OpenClaw tool labels and descriptions remain in English.

### Upgrade and recovery

Version 4 reads the same `binaryPath`, `language`, `readTimeoutMs` and `writeTimeoutMs` as 3.1.5. Existing settings remain in OpenClaw. The plugin does not rewrite them. An omitted or empty `writeTools` list blocks every write, including new tools added after installation. Existing host permissions alone cannot grant writes.

Before upgrading, keep a private copy of the plugin entry, applicable Gateway policies and installed plugin version. Use OpenClaw’s configuration interface to review only `plugins.entries.docwen.config`. Preserve unrelated settings. If validation fails, keep the original values and correct the invalid field before continuing. Check the connection with `docwen_info` and test one authorized write to a new directory. If the plugin reports `docwen_write_not_authorized`, review the exact name and the agent’s policy. No output was created.

For rollback, disable the plugin and retain the current settings and any new outputs separately. Restore the matching 3.1.5 plugin entry and package, omitting the version 4 field `writeTools`. Confirm the Gateway denies every unwanted write before enabling 3.1.5 again. That version relies on host policy for write permissions.

## Tool access

OpenClaw 2026.10.5 local setup sets `tools.profile` to `"full"` when no profile is configured. An explicit `full` profile selects optional tools from enabled plugins, including DocWen's write tools. OpenClaw's remaining tool policies still apply. See [OpenClaw's tool policy reference](https://docs.openclaw.ai/gateway/config-tools/tool-policy).

For read-only DocWen across the Gateway, append the write-tool names from the [example configuration](../openclaw-config.example.json5) to `tools.deny`. To restrict only one agent, add those names to `agents.entries.<id>.tools.deny` for that agent. Keep all existing deny entries. Deny takes precedence over a profile or an allow entry.

The read-only tools are `docwen_info`, `docwen_inspect`, `docwen_resources`, and `docwen_validate_markdown`. To make a tool available under a restricted profile, add its name to the applicable `alsoAllow` list if the profile excludes it. OpenClaw then applies explicit `allow` lists as separate filters. If any of those lists apply, add the name there too. OpenClaw accepts one of `allow` and `alsoAllow` per scope.

For example, if the `reports` agent uses a restricted profile and has no `allow` key at its own tool scope, append `docwen_info` to the existing `tools.allow` list and add it to `agents.entries.reports.tools.alsoAllow`. This grants the tool at both layers while preserving the profile and existing list entries.

To authorize conversion only, set `plugins.entries.docwen.config.writeTools` to `["docwen_convert"]`. This grant applies to agents whose Gateway policies permit that tool. To open one write tool at the Gateway, remove its entry from the deny list that applies to the agent and keep the other write-tool denies. Use the same profile and allow-list steps for that tool if those filters still exclude it. Any other rule that denies the tool continues to take precedence.

## Process, protocol and filesystem boundaries

If a task returns `cleanup.release_pending`, leave its workspace untouched. The Gateway process reserves that CLI’s document-task slot while the original process owner or a filesystem callback may still use the files. A later wrapper close, Linux supervisor completion when applicable, and settlement of file callbacks allow identity-checked cleanup. A lost supervisor acknowledgement leaves the slot blocked. Preserve the recovery information and have the host operator verify ownership. A timeout, PID lookup or restart cannot establish that deletion is safe.

Before publishing, the plugin rechecks the directory inventory, individual file identities and digests. If a candidate changes, `cleanup.external_changes` indicates that the staging contents were preserved for review. Never delete or retry automatically. Keep `cleanup.staging_paths` private and use only `diagnostic_summary` for sharing.

The deadline starts when the tool is called, before executable lookup or input fingerprinting. `readTimeoutMs` covers `docwen_info`, `docwen_inspect` and `docwen_resources`; `writeTimeoutMs` covers every document task, including the read-only `docwen_validate_markdown` tool. Preparing multiple input files, checking existing outputs, running Machine and validating output before commit share that one budget. Starting Machine does not reset it. Input and pre-commit fingerprint streams stop on cancellation or expiry without waiting for EOF. An expired budget reports `docwen_machine_timeout`; caller cancellation reports `docwen_machine_cancelled`. Cooperative cancellation and process cleanup retain their separate bounded grace periods. Once the final commit starts, it can finish after the deadline. If the outcome cannot be confirmed, the tool reports the recovery paths so they can be checked before retrying.

The plugin starts a local DocWen process for each request. Read-only checks do not publish conversion output; write tools require an explicit destination. The following details explain the safeguards for file paths, process cleanup, and failed writes.

- DocWen remains an independently installed product. The supported Core releases start at 0.24.2. Each session verifies Machine Protocol 2.0 and Artifact Bundle v3 during initialization. A server that rejects the parameters only receives a version-mismatch diagnosis when its response identifies an incompatible protocol. The plugin never downloads, installs, upgrades, or replaces DocWen.
- Every call uses JSON-RPC 2.0 over Content-Length framed stdio. No DocWen argv, route ID, or legacy CLI JSON envelope enters a tool result.
- Related reads in `docwen_info` share one process. Task capability discovery, planning and execution also share one initialized process, which closes after Bundle validation. Preparation queries retain `readTimeoutMs` response deadlines within the overall `writeTimeoutMs` budget. No process is cached between calls; input and publication integrity checks remain in place.
- Machine transport failure and shutdown use a separate bounded cleanup phase. Linux uses two native subreapers outside the business session. They adopt and terminate owned descendants even after `setsid()` or double-fork, using kernel wait-parenthood and pidfds instead of historical numeric PID authority. Completion requires every owned child to be reaped; control-channel loss, a supervisor crash or incomplete cleanup remains an explicit failure. The helper requires an executable temporary directory, mounted procfs and kernel pidfd support, and removes its private image before starting Machine. Windows starts DocWen under the bundled x64 Job Object controller before execution begins, so owned descendants remain terminable after the direct DocWen process exits without name scans or stale-PID targeting. The controller does not retain a duplicate stdin reader, preserving asynchronous broken-pipe detection. Cooperative task cancellation keeps its existing grace period before forced cleanup.
- Every Machine input has an explicit `kind`, `role`, and case-sensitive relative POSIX `logical_path`. The plugin never guesses document-relative resources from physical paths, the current directory, or disk siblings.
- Supported Gateway hosts are Windows x64 and Ubuntu 24.04 x64. A Linux container must expose readable procfs task child lists. A restricted host returns `docwen_machine_host_unsupported` before DocWen starts. `binaryPath` must be an explicit absolute path to `DocWenCLI.exe` on Windows or the executable `DocWenCLI` on Linux. Release verification runs the actual plugin archive's Machine client against one pinned immutable DocWen release, version 0.24.2 or later, on both platforms. Protocol compatibility is checked separately from the product version.
- The DocWen child receives a bounded environment that preserves the relevant platform home and profile-directory variables, temporary directories, and `DOCWEN_DATA_DIR`, `DOCWEN_CONFIG_DIR`, `DOCWEN_LOG_DIR` and truthy `DOCWEN_LOG_TO_TEMP`. DATA selects a whole profile; CONFIG and LOG override only their components. Relative selectors are resolved before changing the child working directory. Other ambient `DOCWEN_*` variables, credentials and Node options are not forwarded.
- Accepted Artifact Bundles are limited to 256 artifacts, 512 MiB per artifact, and 1 GiB in aggregate. Artifact SHA-256 verification is streamed and fails closed if a file changes while being read.
- Markdown validation accepts a verified `docwen.proofread_report.v2` whose source digest matches the submitted Markdown bytes. Invalid reports return an error without a report payload.
- Read operations do not retain converter artifacts. OpenClaw's effective tool policy controls access to persistent writes.
- Every persistent write commits a complete, integrity-checked Artifact Bundle to an explicit directory.

## Capability discovery

Call `docwen_info` with `{}` for connection and capability discovery. The response includes `machine_protocol`, `artifact_bundle_schema`, `server`, `health`, and the plugin’s `conversion_targets`. Each entry in `capabilities` has just `capability_id`, `operation`, and `availability` from Core’s Machine Protocol catalog so the reply stays compact.

To check a capability’s input slots, output shape, or supported options, call `docwen_info` with its exact, case-sensitive `capabilityId`, for example `{"capabilityId":"convert.markdown_source.to_docx"}`. The `capability` object contains the selected capability in full. This response includes the same connection metadata and conversion targets. The `capabilities` array belongs to the overview response.

An unknown `capabilityId` returns `docwen_capability_not_found` with the recovery action `check_capabilities`. Read the overview to get the exact ID advertised by the installed DocWen.

Choose from the registered tools allowed for the current OpenClaw agent. Use the selected tool’s input schema for the call. Core’s capability details describe its Machine Protocol inputs and options and help determine whether an operation exposed by the plugin is supported by the installation.

- Core advertises `split.pdf.every_page` for producing a file per page. The registered `docwen_split_pdf` tool uses `split.pdf.partition` and produces two PDFs containing the selected and remaining pages.
- Core’s `convert.docx.to_markdown` can advertise `base64` in its `image_mode` options. The registered `docwen_convert` tool exposes `keepImages` for this conversion. When the plugin maps it to `image_mode`, the values are `file` and `omit`.

## Tool write behavior

The write tools require a new absolute `outputDir`. On Windows, use a drive-qualified path such as `C:\Reports\result` or a complete UNC path such as `\\server\share\result` for inputs, outputs, and `binaryPath`. The plugin checks the destination before starting Core and commits the verified bundle with an atomic no-replace operation. Concurrent writers cannot replace the result, and each copied artifact is revalidated before publication. The plugin remembers the nearest existing parent at preflight and checks directory identities again before creating missing parents and before publication. If the parent was replaced or a link appeared in the missing path, it stops with `docwen_output_changed`. These path checks and the atomic no-replace operation are separate system calls.

Publication preserves newly appearing targets. Windows uses native directory rename semantics; Linux x64 uses the included minimal Node-API component for `renameat2(RENAME_NOREPLACE)`. Unsupported filesystems fail explicitly. See [the component's source and build instructions](../native/README.md).

For outputs governed by access control lists, choose a new subfolder under the directory with the intended inherited policy.

Write results include status, publication state, retry guidance and the output paths. If cleanup fails after publication, the output remains available and warning codes appear in the diagnostic summary. If publication cannot be confirmed, preserve the recovery paths and check them before retrying. Cancellation stops work before the final commit.

Markdown checks return counts by rule and a diagnostic summary. To save the detailed report on the Gateway computer, run the installed DocWen CLI locally with `validate input.md --report report.json`. Tool responses omit document excerpts, suggestions, raw errors and staging details except paths needed for output recovery.

Use the current content after a source changes. Inspect the destination if it changes. Choose a new folder when the target exists, and wait for the active writer if the output is busy. Published cleanup warnings keep the valid outputs; unconfirmed results require review of the preserved recovery paths. Do not apply positions or repairs from a report to a changed source without revalidation.

Output locks use a Windows named pipe or a Linux abstract Unix-domain socket derived from the canonical destination. The operating system releases them when the owning process exits. There are no lock files, PID-based stale-lock deletion, TCP listeners, or network requests. This follows [Node's IPC lifetime contract](https://nodejs.org/docs/latest-v24.x/api/net.html#ipc-support).

`docwen_convert`, `docwen_merge_pdfs`, `docwen_merge_tables`, and `docwen_merge_images_to_tiff` accept typed `inputs`. Each item contains `{ file, kind, role, logicalPath }`. Supply a unique relative POSIX path of up to 1,024 characters as `logicalPath`. Keep colons out of its first segment. For example, a Markdown source at `doc/report.md` can reference the explicitly supplied linked PNG at `doc/assets/chart.png` even when their physical files are in unrelated directories.

For an ordinary Markdown-to-Word task, use a Markdown `source` document and explicitly supplied `linked_resource` images. This requires the installed DocWen to advertise `convert.markdown_source.to_docx`. The plugin chooses the capability from the actual input roles and target format; it does not manufacture parsed document JSON when the source-based capability is unavailable.

`docwen_validate_markdown` returns counts by rule and a diagnostic summary without publishing a file. Running `DocWenCLI validate input.md --report report.json` locally on the Gateway computer checks the Markdown again and saves the detailed JSON report. The CLI uses the local DocWen settings, including the default rules when `--check` is omitted. The rule and skip options supplied to OpenClaw apply only to that tool call. To choose symbol correction for the CLI run, add `--check symbol`. See the [DocWen 0.24.2 CLI rule mapping](https://github.com/ZHYX91/docwen/blob/038793c8f1e0f8e99b5b396386e22127072f01a8/packages/apps/cli/src/docwen_cli/commands/execution_options.py#L84-L100).

The optional write tool `docwen_validate_docx` sends an existing DOCX to `validate.docx` and publishes a separate copy with comments in `outputDir`, preserving the source. Its optional `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule`, and `enableSensitiveWord` flags use Core defaults when omitted. For Markdown-to-DOCX conversion, `docwen_convert.proofread` accepts the same four flags in an object; it checks only the generated Word document. The selected conversion must advertise that option, so an older Core, resolved-document route or spreadsheet export rejects an explicit unsupported request before task planning. New capabilities do not raise the plugin's existing minimum Core requirement: use `docwen_info` and update the separately installed Core when a needed capability is absent.

The separate `convert.markdown.to_docx` capability is for integrations that already have a resolved document and numbering plan. Its two inputs are a `neutral_document` document and a `numbering_export_plan` resource, using the JSON media types `application/vnd.docwen.resolved-document+json` and `application/vnd.docwen.numbering-export-plan+json` respectively. For an ordinary Markdown file and its linked images, use the source-based route. [Examples](examples/basic.md)

`docwen_convert` accepts an optional `optimization` resource ID. It selects a unique available transform capability whose `optimization_id`, typed input shape, and output media type match the request. A resource listing alone does not make an optimizer executable. Legacy Word inputs also require an available preconversion chain; an unavailable or ambiguous optimization fails without reverting to ordinary conversion. Options must satisfy the selected capability's contract.

`docwen_split_pdf` splits a PDF into two files with the selected pages and the remaining pages. Page numbers start at 1. Select at least one page and leave at least one unselected. Both files appear in `output.artifacts`. When Core identifies the selected-pages file as preferred, its path also appears in `output.preferred_artifact`.

## Testing and package acceptance

The development SDK is pinned to OpenClaw `2026.10.5` (the plugin and build SDK declarations use the same version). A version-scoped npm override replaces that SDK's nested npm dependency with the published npm `11.21.2` maintenance release, originally selected to repair earlier advisories in its bundled dependencies. This replaces the upstream npm package as a whole; npm cannot repair those bundled leaf dependencies independently. The override applies only to `openclaw@2026.10.5`, so a future SDK upgrade must review the new dependency tree instead of silently forcing npm 11 into a different SDK.

The maintenance release was published under npm's `next-11` distribution tag when selected. Merely switching to OpenClaw `2026.9.33` or the then-current stable `2026.10.5` did not resolve these advisories: those versions include npm `11.20.0` and `12.2.0`, whose shipped bundles still contained the affected files. Remove the override when a supported SDK release includes a fixed npm bundle, then regenerate the lock and rerun the full audit, source gate and package checks. The repository's initiating build toolchain remains npm `11.17.0`; the override changes the SDK's dependency, not that toolchain or the plugin's declared host compatibility range.

Vitest and its coverage provider are pinned to `4.1.12`, which includes the current mocker fixes. Ordinary transitive dependencies use published compatible fixes: `body-parser` `2.4.0` and `fast-uri` `3.1.9` are resolved within their parents' existing ranges. Because the SDK pins affected versions, overrides scoped to `openclaw@2026.10.5` replace only `undici@8.11.2` with `8.12.3` and `zod@4.6.5` with `4.6.7`. These selectors do not force a new major into another dependency branch. Review and remove them when a supported SDK supplies the fixes; SDK/build declarations, the initiating toolchain and host compatibility remain unchanged.

The ordinary SDK copies of minimatch and tar have compatible updates. The SDK's npm distribution still bundles affected copies of glob, minimatch and tar. The full audit reports these leaves and any affected parent packages. See the [dependency audit policy](dependency-audit.md) for the exact advisory scope and remaining blockers.

`npm run check:source` runs both `audit:prod` (production dependencies, high severity and above) and `audit:all` (including development dependencies, moderate severity and above). The full audit includes the SDK's bundled npm dependencies; a clean production-only audit does not establish that the development graph is clean. Audit results depend on the current advisory database, so retain each check's exact revision and output rather than treating an older finding count as a permanent limit. Update through supported parent releases or published compatible fixes with explicitly scoped overrides, then regenerate `package-lock.json` with the pinned npm version. Do not patch bundled lock entries by hand or hide advisories. Only the exact reviewed development exceptions in the [audit policy](dependency-audit.md) may pass with findings; all other release gates remain required.

The source suite exercises cancellation at accepted/running protocol frames through the registered tool adapter and a controlled real subprocess. Publication tests inject cancellation and competing writes at the final filesystem commit, checking original bytes, reported publication state, lock release and temporary cleanup. These deterministic tests do not constitute live Gateway or LLM acceptance; record those host checks separately against the exact package.

Preparation regressions also hold a real input's fingerprint stream open: cancellation and deadline expiry must close that stream before EOF, avoid starting Machine or reading later inputs, and preserve original files. Controlled-clock tests verify that preparation consumes the same budget as the subsequent Machine operation, that read and document-task budgets remain distinct, and that timers/listeners are disposed after completion. Publication tests check deadline expiry on both sides of the commit boundary.

Run `npm run acceptance:docwen-package` to verify the packaged plugin against a packaged DocWen release. It requires the exact extracted `DocWenCLI` path plus its SHA-256, byte size, and stable version at least 0.24.2 through `DOCWEN_TEST_BINARY`, `DOCWEN_TEST_SHA256`, `DOCWEN_TEST_SIZE_BYTES`, and `DOCWEN_TEST_VERSION`. Set `DOCWEN_PLUGIN_CANDIDATE_DIR` to the absolute directory containing the plugin tarball, `CANDIDATE.json` and `SHA256SUMS` from the candidate workflow. The wrapper verifies and extracts that archive into owned temporary storage, loads its compiled client, and rechecks both candidates after the real Machine round trip. It uses an isolated DocWen profile and removes successful temporary work.

## Source layout

- `src/plugin.ts`: thin OpenClaw plugin composition.
- `src/config.ts`: strict plugin configuration schema.
- `src/tools/`: tool catalog and parameter schemas.
- The development client comes from DocWen commit `6fb352833a7db4d01572d4ca9cf296efc7921f61`. Its tarball SHA-256 is `aada6953adf4dbba4a632f86f6b70ff19d0163456d9faa8a5f097323ee008a37`. Replace this development input with the final verified archive before release. Update the local dependency integrity, archive pin, embedded file inventory, contract snapshot and reviewed lock digest together. Use a clean source directory when changing pins. Preparation rejects stale or unexpected generated files.
- `docwen_info` lists the server’s full Machine 2.0 catalog. For a task, the plugin first excludes capabilities whose input slots, relation payloads or option defaults the embedded client cannot use. An unavailable capability cannot authorize a plan. Gateway policy and the explicit plugin grant still apply independently.
- The pinned Machine client in `vendor/` handles framing, negotiation, request routing, cancellation and Bundle validation. Run `npm run client:prepare` before direct TypeScript or Vitest invocations. The npm scripts prepare these inputs automatically.
- `src/docwen/machine-client.ts` adapts the owned process, checks input snapshots and empty staging directories, and retains locally verified copies until publication.
- Both builds embed the client's ESM modules, declarations and MIT license in `dist/machine-runtime/`. Package verification compares each entry with the pinned archive. No external client installation is required.
- `src/docwen/client.ts`: capability selection plus consumer-owned transactional commits.
- `src/docwen/output-lock.ts`: OS-owned Windows/Linux output locking and release.
- `src/process/runner.ts`: process-tree termination for cancellation and failure containment.
- [`skills/docwen/SKILL.md`](../skills/docwen/SKILL.md): model-facing usage and safety rules.
