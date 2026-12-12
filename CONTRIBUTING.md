# Contributing

Use [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) for questions, bug reports and suggestions. For sensitive matters or suspected vulnerabilities, use only [GitHub private vulnerability reporting](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new).

Only the repository owner and invited collaborators may submit pull requests. Preserve existing author credits and license notices.

Discuss proposed tool changes in an issue first. Each tool needs a clear user problem, permission class,
typed input and output, DocWen CLI mapping, timeout, cancellation behavior, and file-write boundary.

Use a topic branch and run `npm run check`. Changes to the manifest, package layout, tool catalog, process
runner, or Machine Protocol also require tarball and OpenClaw runtime verification. Never commit private files,
absolute paths, Gateway configuration, credentials, caches, build output, or maintainer plans.

Pull requests should state the supported OpenClaw and DocWen versions, tests run, write side effects, and
real Gateway acceptance that remains pending. Contributions are licensed under the repository's MIT license.
