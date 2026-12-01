# Dependency audit policy

Production auditing remains blocking at high severity. Development auditing retains the complete npm JSON report in the job log and rejects unreviewed findings, invalid reports and process failures. It does not turn off auditing or globally raise the severity threshold.

## Temporary development exceptions

The exceptions in `scripts/audit-policy.mjs` expire at **2026-12-10 00:00 UTC**. They bind the complete parsed lockfile SHA-256, exact affected leaf versions and installed paths, development-only classification, moderate severity, and these advisory URLs:

| Advisory                                                                 | Reviewed copies                         | Impact                                                                               |
| ------------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------ |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | npm-bundled glob 13.0.6                 | Aborted directory walks may continue consuming I/O and CPU.                          |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | minimatch 10.2.6 and npm-bundled 10.2.5 | Attacker-controlled patterns can amplify CPU/memory use with optimizationLevel >= 2. |

Affected parent findings are accepted only when every reported cause recursively resolves to these reviewed advisories. Unknown causes, changed paths or lock inputs, elevated severity, production classification and expiry fail closed. A clean report needs no exception. Do not update the lock fingerprint mechanically: reassess dependency changes first, including host and installer behavior.

## Exposure assessment

The plugin does not accept glob patterns or directly import glob, minimatch or npm. Its nonlocal runtime imports are the OpenClaw tool-plugin SDK and typebox. TypeScript compilation does not bundle dependencies; the archive verifier requires an exact file list without node_modules and an empty npm bundled list.

Published packages for the pinned SDK and lint tooling were checked against their lockfile SHA-512 integrity. The reviewed minimatch implementation defaults to optimization level 1. ESLint 10.15.0, its config-array dependency and TypeScript ESLint 8.74.0 now resolve minimatch 11.0.9. The fixed lint paths remove eight propagated moderate findings from the development audit. The remaining affected minimatch and glob copies belong to the OpenClaw SDK and npm. Direct minimatch calls found in OpenClaw 2026.10.5 use default options or explicit level 0. This does not establish that every indirect npm call is unreachable: npm's bundled glob can still process filesystem patterns during tooling operations.

The Hono updates in this lock are development dependencies of the MCP SDK under the pinned OpenClaw host. The two records changed only their versions, tarball URLs and integrity hashes. The dependency edges, development flags, production dependencies and reviewed glob/minimatch paths are unchanged. Hono and its Node adapter have no audit exception.

The December 1 audit rejected a newly reported critical Windows command-injection finding in development-only cross-spawn 7.0.6 ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)). The lock now resolves cross-spawn 7.1.2 within the existing MCP SDK and ESLint dependency ranges. Its published tarball was checked against the lockfile SHA-512 integrity; the Windows batch-file escaping changes, unchanged dependency edges and Node requirement were reviewed. Only that package's version, tarball URL and integrity changed. The full-lock fingerprint was refreshed after this review. Production dependencies, the SDK version, reviewed glob/minimatch copies and the December 10 exception expiry are unchanged. The critical advisory has no exception.

Glob 13.0.7 fixes its cancellation advisory, but the inspected npm 11.21.3 and 12.2.3 published archives still contain glob 13.0.6 and minimatch 10.2.5. A nested glob override did not replace the bundled copy. Upgrading npm or writing an override alone is therefore not evidence that the installed dependency is repaired. The remaining development exceptions still require an upstream bundled-package repair or a separately reviewed supported dependency graph. The same audit also reported [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c), a separate brace-expansion resource-exhaustion issue in glob ignore patterns. That advisory is not covered by the existing cancellation exception: the development audit remains blocking until it is repaired or separately assessed under the normal review policy.

Build and installation therefore remain bounded, isolated jobs using reviewed source/configuration and the initiating pinned npm CLI. Do not expose these development commands as services accepting untrusted patterns or reuse a failed worker as a successful candidate. The exceptions address availability findings; they do not authorize executing untrusted package lifecycle code with release credentials.

OpenClaw is also an external peer host. Repository dev flags and a zero production audit do **not** audit that host. Static literal-import inspection is limited and does not prove computed imports, external package internals or every supported host version safe. Before release, verify the final archive and the real host/plugin installation graph; confirm the plugin does not introduce an unexpected SDK/npm copy. A different host or dependency graph requires renewed assessment.

All source, native process-ownership, deterministic packaging and exact Core/Gateway acceptance gates still apply. The audit exception alone never authorizes publication. Remove each exception after supported parent repairs and retain the original audit evidence.
