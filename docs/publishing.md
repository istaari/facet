# Install or publish Facet

## Install a release

Use Node.js 24 and an account with read access to `@istaari/facet` on GitHub Packages. The [v0.1.0 release](https://github.com/istaari/facet/releases/tag/v0.1.0) requires Git. For filesystem mode, [build from source](../README.md#quick-start).

For the password prompt, use a [personal access token (classic) with `read:packages`](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry). The login command routes the `@istaari` scope to GitHub Packages.

```sh
npm login --scope=@istaari --auth-type=legacy --registry=https://npm.pkg.github.com
npm install --global @istaari/facet
facet --help
```

Run these commands from the project root.

```sh
export FACET_REPOSITORY_PATH="$PWD"
export FACET_DATA_DIRECTORY="$HOME/.local/share/facet"
facet refresh
facet status
```

[Connect your MCP client](../README.md#connect-an-mcp-client) with `command = "facet"` and `args = ["serve"]`. If the client cannot find `facet`, use the absolute path from `command -v facet`. Give the client the same two directory paths. Keep the registry token out of the client configuration.

## Publish a version

1. Choose a commit on `main` with passing [checks](https://github.com/istaari/facet/actions/workflows/check.yml).
2. [Create a GitHub release](https://github.com/istaari/facet/releases/new) at that commit. Use an unused tag in the form `vMAJOR.MINOR.PATCH`, for example `v0.1.0`. Leave **Set as a pre-release** clear.
3. Publish the release. Check the [publish run](https://github.com/istaari/facet/actions/workflows/publish.yml) and verify the version with `npm view @istaari/facet version --registry=https://npm.pkg.github.com` after login.

A push, a tag alone or a prerelease cannot publish a package. The [release workflow](../.github/workflows/publish.yml) calls the [checks workflow](../.github/workflows/check.yml). The build removes the leading `v` and sets the version in its temporary checkout. The source version stays at `0.0.0`.

The checks build the server and install the tarball in a clean directory. The smoke test checks both source modes, the installed CLI, reported MCP version, tool discovery, a search and an invalid path. The publish job downloads this tarball and runs `npm publish` with scripts disabled. Only this job has `packages: write`. It uses the built-in `GITHUB_TOKEN`. No npm token is required.

If publication fails with a permission error, check the repository's package creation policy and the package's Actions access. If the version already exists, publish a new release with a higher version.
