# Changelog

## 4.0.0 (unreleased)

- Start read-only on new installs and upgrades, even under the full Gateway profile. List each requested write tool in `plugins.entries.docwen.config.writeTools`. Gateway restrictions continue to apply. Existing paths, language and timeout settings are preserved.
- Keep discovery complete while excluding unsupported routes from task selection.
- Embed the shared Machine client and verify the source, report contents and enabled checks before returning Markdown proofreading counts. Keep owned process cleanup active when cancellation occurs during startup.
- Document [upgrade and recovery](docs/technical-details.md#upgrade-and-recovery), including how to restore the previous Gateway configuration.
- Require OpenClaw 2026.10.5 and DocWen Core 0.24.2 or later.
- Write each result to a new directory. Existing directories and input files are preserved, including when numbering Markdown headings.
- Return Markdown finding counts and shareable diagnostics, with the full report available through the local DocWen CLI.
- Add Word proofreading and optional proofreading of Markdown-to-Word exports when Core advertises the operation.
- Explain unsupported conversions, invalid PDF page ranges, and PDFs with shared form fields. Keep confirmed temporary locations available for operator review after cleanup failures.
- Recheck release dependency and toolchain inputs before reusing a candidate.
- Report the same actionable size-limit error for oversized Machine requests and responses. Preserve ordinary initialization errors and identify incompatible protocol versions explicitly.
- Add worked document conversion examples in all twelve supported languages, including output and recovery guidance.

## 3.1.5 - 2026-11-28

- Protect source documents and linked resources during output replacement and in-place numbering. Preserve restrictive permissions on Linux output folders.
- Verify Machine message order and proofreading report bytes. Save all independent outputs in a valid bundle without requiring a preferred file.
- Discover HTML and Evernote inputs supported by DocWen and validate the selected document template target.

## 3.1.4 - 2026-11-20

- Update Hono and its Node.js adapter in the development SDK. The plugin keeps the same runtime dependencies and Gateway compatibility.

## 3.1.3 - 2026-11-10

- Ensure owned Linux descendants are reaped after cancellation, timeout or direct-child exit, without terminating unrelated processes.
- Clarify supported Gateway versions, ordinary image inputs and setup examples.

- Update the scoped SDK npm dependency to 11.21.2, repairing its bundled IP-address and Undici dependencies. Retain full development audit reports and narrowly evaluate the reviewed glob/minimatch availability findings with an expiring, lock-bound exception.

- Refresh the pinned DocWen test-contract snapshot so the resolved-numbering example keeps an omitted task language absent from both its schema defaults and effective options.

## 3.1.2 - 2026-10-21

- Update the build SDK to OpenClaw 2026.10.5 and bind both package build declarations to the locked SDK version.
- Carry forward the scoped npm dependency repair for the new SDK and update Vite's development dependency graph; both production and full dependency audits are clean.

## 3.1.0 - 2026-10-18

- Accept DOC, WPS, RTF, ODT, OFD and XPS inputs using DocWen's declared media types; keep conversions and optimizations gated by the installed capabilities.
- Return actionable setup errors with stable configuration codes when DocWenCLI is missing or incorrectly configured.
- Clarify ordinary Markdown-to-Word inputs, simplify plugin descriptions and examples, and move language settings and package acceptance details out of the README.
- Add localized README guides with shared language navigation, and keep reference links usable from the plugin archive.

## 3.0.4 - 2026-10-14

- Update the build SDK to OpenClaw 2026.9.9 and its development dependency graph, including MCP SDK 1.31.0.
- Verify build metadata against the locked OpenClaw package and the installed SDK before compilation; reject stale or mismatched package declarations.
- Keep repository checks, prepack, build cleanup and production audit on the initiating npm CLI when the SDK installs its own npm dependency.
- Validate the registered workspace identity before allocating release work in shared temporary storage.

## 3.0.3 - 2026-10-09

- Probe the actual output location before conversion and reject unsupported atomic publication with actionable diagnostics, while retaining final identity, cancellation and no-overwrite checks.
- Include the output preflight module in the published package.
- Add a minimal read-only operator setup and clarify optional write permissions and Linux mount limitations.

## 3.0.2 - 2026-09-28

- Bound Machine startup, input-stream failure, cancellation and shutdown while preserving the primary operation error.
- Preserve timeout, cancellation and protocol/remote errors when process cleanup also fails; share bounded cleanup evidence separately through publication diagnostics.
- Use a Linux native process owner to retain the process-group identity through cleanup and avoid signaling a reused numeric process group after ownership ends.
- Report temporary native-image cleanup failures separately from process cleanup, including failures before startup is ready, with bounded diagnostic fields.

## 3.0.1 - 2026-09-27

- Detect edits within existing output directories across overwrite and rollback boundaries, preserving recovery material when publication cannot be confirmed.
- Submit PDF split sources as resources according to the Core input contract.
- Bound cancellation shutdown independently of the ordinary operation timeout, including unresponsive child processes.

## 3.0.0 - 2026-09-20

- Update the build/acceptance SDK to OpenClaw 2026.9.5 and the test framework to Vitest 4.1.11; refresh vulnerable development dependencies.

- Require DocWen 0.12.0 or later, Machine Protocol v2 and Artifact Bundle v3; reject older protocols instead of falling back.
- Validate canonical template IDs, origin, defaults, capability-selected options and document optimizations. Preserve the selected profile when starting DocWen.
- Reuse one initialized process for each operation's discovery, planning and execution, with per-query deadlines and the overall task budget intact.
- Validate malformed framing, UTF-8, task ownership and Bundle topology against shared, provenance-bound conformance fixtures.
- Commit complete output directories without hidden manifests. Use OS-owned IPC locks and atomic no-replace publication on Windows and Linux; preserve published outputs on cleanup warnings and expose recovery paths for unconfirmed results.
- Provide bounded diagnostic summaries and cause-specific recovery advice without document text, paths or raw remote errors.
- Build one package per release, reuse exact candidates across verification and publication, pin one Core release, and resume matching drafts without replacing assets. Verify public bytes and provenance independently.
- Changed post-publication verification to use GitHub's REST `immutable: true` field instead of the removed GraphQL field and added a manual CI recovery trigger.

## 2.0.0 - 2026-08-26

- Replaced CLI argument adapters with DocWen Machine Protocol v1 over framed stdio.
- Added strict capability discovery, task lifecycle, cancellation, and Artifact Bundle v2 validation.
- Added typed OpenClaw tools with explicit logical input paths and transactional output commits.
- Added Windows and Ubuntu packaged-DocWen acceptance gates.
- Added deterministic package construction, clean-build byte comparison, provenance attestations, and immutable GitHub Release verification.
- Bound both platform gates to one resolved immutable DocWen release and publish its exact tag, asset identities, sizes, and SHA-256 digests with the plugin.
