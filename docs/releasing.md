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

Dispatch the release workflow to check source, build once, verify both platforms, publish and independently read back the result. The publisher creates the numeric `x.y.z` tag matching `package.json`. On Windows x64 and Ubuntu x64, both package gates install the verified archive in an isolated native OpenClaw Gateway. They check the Markdown-to-Word-to-Markdown round trip against the Core executable used for Machine acceptance. The filename case uses spaces and Unicode on Windows and a colon on Ubuntu. Windows runs each command in a private Job Object and verifies that no owned process remains before removing the temporary profile. Choose any additional Gateway scenarios according to changes in integration, process/cancellation behavior, installation or shared runtime behavior. Confirmed serious product defects affecting a release block that release. Claim acceptance for observed passing scope and expand platform coverage for distinct risks. The handoff is:

For the first release using `Publish Release`, require both the project lock audit and the CI job that audits the official npm release distribution before merging the pull request. GitHub registers the manual workflow once its file is on the default branch. Start the three steps below from the accepted default branch for that release. For later releases, the first two steps can also run on a candidate branch.

1. Dispatch `Publish Release` with mode `candidate` and no artifact inputs. This checks source and retains one plugin package with its original provenance, without requiring an already published Core release. Save the artifact ID and the full `sha256:` digest from the run summary and use these exact bytes for the selected host checks. Candidates from the retired workflow need a fresh build and acceptance run.
2. Once the required Core release is public, dispatch mode `verify` on a ref with the same source tree as the candidate, with that `candidate_artifact_id` and `candidate_artifact_digest`. Both platform checks install the candidate's exact lock and use the retained plugin bytes and one Core pin. Save the resulting publication artifact ID and digest. Omitting the artifact inputs in `verify` builds a fresh candidate first.
3. After the default branch accepts the candidate source, dispatch mode `publish` on that branch with the verified publication ID and digest. This reuses the archive and Core pin without recompiling or rerunning completed package tests. Source acceptance requires the original commit, its ancestry, or an identical full tree after squash/rebase; the numeric tag always points to the original candidate commit.

Artifact reuse verifies the exact ID, digest, repository, workflow attempt and successful producer job, then checks the original source provenance. A publication artifact also has to come from a verification run on the same source tree. The current workflow re-audits the candidate's exact dependency lock without reinstalling project packages. Release jobs use the official npm archive only after its integrity and bundled dependencies pass the toolchain audit. A retained candidate built with a different Node version needs a fresh build. The publication step requires an audit from the same run attempt and checks that any exception used in the scan is still valid before writing. Resume a failed publish by dispatching again with the same verified artifact and Core pin or by re-running all jobs.

Publication requires GitHub Immutable Releases and an active repository ruleset that prevents updates and deletions of numeric tags. The default-branch publish job uses its GitHub token to create a missing tag after checking the candidate and audit. An existing tag must point to the accepted candidate commit. Final release state is read back through the REST `immutable: true` field.

Keep the prior `release.yml` workflow disabled in GitHub Actions. A tag pushed by a maintainer can fire the `push` event on a historical ref. Retirement of the old workflow keeps that event from reaching the old publisher. The new `Publish Release` workflow starts only on manual dispatch.

Publication creates a draft first and resumes matching drafts by uploading only missing assets. Existing names with different bytes, incomplete uploads, or unexpected assets stop publication; nothing is overwritten or deleted. After a write loses its response, the publisher reads the release again before deciding whether the operation completed. A complete matching immutable release is a read-only no-op. One independent post-verification job downloads the public assets and checks their bytes and provenance.

After obtaining that exact tarball, install it with OpenClaw:

```bash
openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
```
