# Building and publishing releases

Packaged Machine acceptance compares the archive's runtime dependencies with the checked-out lockfile and makes those exact installed packages available beside the extracted candidate. Run `npm ci` before acceptance, including in registered engineering workspaces whose temporary directory is outside the checkout.

## Release assets

Maintainers can create a local package in an explicit directory outside the repository; the command compiles once in an owned temporary directory, runs actual `npm pack`, verifies the complete archive, and writes a stable checksum manifest. Successful work is removed. Failed work retains a process-bound lease in the registered workspace's `runtime/temp` or legacy `.workspace/temp`, including when invoked from a linked checkout. Standalone clones use their own `build` directory. CI and release share `check:source` and then this single package build. Build artifacts transfer by exact ID with digest mismatch rejection; reproducibility comparisons are optional engineering checks.

```bash
npm run release:build -- /absolute/path/to/new-output-directory
```

The source gate and package producer check both build version fields against the resolved OpenClaw lock entry and the installed SDK before compilation. Archive verification uses that locked version, so a stale declaration cannot pass by agreeing with another declaration.

The local command creates exactly these release-build outputs:

- `openclaw-docwen-X.Y.Z.tgz`
- `SHA256SUMS`

The workflow adds `CANDIDATE.json`, which binds the version, tarball size and SHA-256 to its original repository, commit, full tree, ref, run and attempt. The tarball and this record receive provenance at build time. The immutable GitHub Release also publishes `DOCWEN-CORE.json`, pinning one supported numeric DocWen tag and the exact Linux and Windows asset identities, sizes and SHA-256 digests used by both packaged acceptance jobs. Published `SHA256SUMS` covers the other three assets.

Dispatch the release workflow to check source, build once, verify both platforms, publish and independently read back the result. The publisher creates the numeric `x.y.z` tag matching `package.json`. The Linux package gate installs the same archive into an isolated OpenClaw Gateway and checks a Markdown-to-Word-to-Markdown round trip against the same Core executable. Choose any additional Gateway scenarios according to changes in integration, process/cancellation behavior, installation or shared runtime behavior. Confirmed serious product defects affecting a release block that release. Claim acceptance for observed passing scope and expand platform coverage for distinct risks. The handoff is:

1. Dispatch `Publish Release` on the candidate branch with mode `candidate` and no artifact inputs. This checks source and retains one plugin package with its original provenance, without requiring an already published Core release. Save the artifact ID and digest from the run summary and use these exact bytes for the selected host checks. Candidates from the retired workflow need a fresh build and acceptance run.
2. Once the required Core release is public, dispatch mode `verify` on a ref with the same source tree as the candidate, with that `candidate_artifact_id` and `candidate_artifact_digest`. Both platform checks install the candidate's exact lock and use the retained plugin bytes and one Core pin. Save the resulting publication artifact ID and digest. Omitting the artifact inputs in `verify` builds a fresh candidate first.
3. After the default branch accepts the candidate source, dispatch mode `publish` on that branch with the verified publication ID and digest. This reuses the archive and Core pin without recompiling or rerunning completed package tests. Source acceptance requires the original commit, its ancestry, or an identical full tree after squash/rebase; the numeric tag always points to the original candidate commit.

Artifact reuse verifies the exact ID, digest, repository, workflow attempt and successful producer job, then checks the original source provenance. A publication artifact also has to come from a verification run on the same source tree. The current workflow re-audits the candidate's exact dependency lock without reinstalling project packages. Release jobs use the official npm archive only after its integrity and bundled dependencies pass the toolchain audit. A retained candidate built with a different Node version needs a fresh build. The publication step requires an audit from the same run attempt and checks that any exception used in the scan is still valid before writing. Resume a failed publish by dispatching again with the same verified artifact and Core pin or by re-running all jobs.

Publication requires GitHub Immutable Releases and separate active repository rulesets that restrict numeric tag creation and prevent tag updates and deletions. The creation rule permits the dedicated release GitHub App. The `docwen-openclaw-release` environment restricts deployment to the default branch and supplies that App's `DOCWEN_RELEASE_APP_CLIENT_ID` variable and `DOCWEN_RELEASE_APP_PRIVATE_KEY` secret. The publisher requests a short-lived token for this repository and uses it only to create the tag. Release assets use the job's regular GitHub token. Final release state is read back through the REST `immutable: true` field.

The publisher requires the candidate's `.github/workflows` tree to match the current default branch before authorizing the tag. This keeps later non-workflow changes compatible with a tested candidate and prevents a new tag from activating a legacy tag-triggered workflow at its target. The prior `release.yml` workflow must remain disabled in GitHub Actions to prevent new triggers and retries on historical refs.

Publication creates a draft first and resumes matching drafts by uploading only missing assets. Existing names with different bytes, incomplete uploads, or unexpected assets stop publication; nothing is overwritten or deleted. After a write loses its response, the publisher reads the release again before deciding whether the operation completed. A complete matching immutable release is a read-only no-op. One independent post-verification job downloads the public assets and checks their bytes and provenance.

After obtaining that exact tarball, install it with OpenClaw:

```bash
openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
```
