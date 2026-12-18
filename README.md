# ph-dsh-image

A DeepSeek Harness plugin for image generation and instruction-based image editing through a user-configured new-api service, with a native infinite canvas in DSH's right sidebar.

## Install

Install from a pinned commit so the in-settings updater can use DSH's plugin manager:

```
github:YaoGUanquan/ph-dsh-image#<full-commit-sha>
```

For local development, add this directory as a plugin from DSH. A local directory install works but cannot be updated in place through the settings button.

See [docs/INSTALL.md](docs/INSTALL.md) for a shareable install prompt, the Plugins page steps, and troubleshooting.

No build or install script is required: the runtime files are plain ESM and the client module is shipped as-is.

## Configure

Open **Settings → Image**:

1. Set the new-api base URL including the version prefix, such as `https://your-service.example/v1`.
2. Enter the API key for that service. It is kept in DSH credentials, not plugin data.
3. Choose generation and edit model IDs. Use **Test connection** to populate model suggestions from `/models`.
4. Choose the output folder.

Settings save automatically (including the model selection and the API key when its field loses focus), and reopening the page restores those saved values.

See [docs/DETAIL.md](docs/DETAIL.md) for behavior, limitations, and recovery details.

## Chat tools

- `image_generate` creates new images and saves them to the configured folder.
- `image_edit` edits an existing image using the Images edits endpoint and an optional canvas mask. It never falls back to regeneration.
- `image_assets` lists session images and the current canvas selection.

## Data

Internal, versioned records and immutable images live under `$DSH_HOME/data/ph-dsh-image` (default `~/.dsh/data/ph-dsh-image`). Temporary cache lives under `$DSH_HOME/cache/ph-dsh-image`. Results are also exported to the configured output folder; exports never overwrite an existing file.

## Development

Requires Node 20 or newer.

```
npm test
npm run check
```

Tests use the built-in Node test runner and a local mock Images API; no real API key or network request is needed.

## Releases

The in-settings update button reads the `latest.json` asset of the repository's latest GitHub release. The release workflow builds that asset from `package.json`, the tagged commit, and the configured tested DSH versions:

1. Update `version` in `package.json` and push the commit.
2. Push a matching tag such as `v0.2.0`.
3. Set repository variables `DSH_TESTED_VERSIONS` (comma-separated) and optionally `DSH_MIN_VERSION` before tagging.

The workflow verifies the tag against the package version, runs tests, generates `latest.json` with the full commit hash, and publishes a GitHub release. The upgrade uses that commit through DSH's plugin manager.
