# Release Runbook

Unified release workflow: `.github/workflows/release.yml`. Beta is a product label, not a release channel—channels remain `stable` and `nightly` (plus `preview` for maintainer test builds). Changing the label strands macOS installs older than `keepMacAppName` in `DesktopUpdates.ts`: they are renamed and do not relaunch, so wait until few remain.

## Channels and triggers

- **Stable (`channel=stable` on `main`, or pushing a `vX.Y.Z` tag):** Manual dispatch promotes the commit from the **highest published nightly version** using its base version unless overridden. Pushing a `vX.Y.Z` tag ships that exact commit. Finalization commits version bumps to `main` using `RELEASE_APP_ID` / `RELEASE_APP_PRIVATE_KEY`.
- **Nightly (scheduled every 30 min when new commits exist and >=6 h elapsed, or manual `channel=nightly` on `main`):** Publishes a GitHub prerelease and the `nightly` desktop updater channel. Does not bump versions on `main`.
  - Pause/resume automatic nightlies: `gh variable set PAUSE_NIGHTLY -b true -R DrGloo/Tempo` / `gh variable delete PAUSE_NIGHTLY -R DrGloo/Tempo`.
- **Preview (`channel=preview`, any branch—default dispatch channel):** Exercises build, signing, notarization, and smoke tests into a **draft** GitHub release and skips the updater feeds. **Never publish a preview draft or push a test tag**—there is no dry-run tag path (any non-nightly `v*` tag publishes stable), and published preview tags hide nightlies from the update feed. Rebase onto `main` before dispatching `preview`.

## Critical release invariants

- **Server self-update:** Connected servers update to the exact client version by downloading the GitHub Release CLI archive and checking it against the signed `SHA256SUMS`. The `release` job publishes the archives, `SHA256SUMS`, and desktop installers together; never publish clients without the matching archives.
- **Publishing is all or nothing:** `.github/scripts/publish-release.cjs` uploads every file to a draft, then makes it public. A re-run reuses the draft a failed attempt left. A release that is already public is never changed; to replace its files, delete the release first.
- **Standalone CLI archives & Node pin:** `engines.node` in root `package.json` must stay exact (Node SEA builds reject mismatches). There is no macOS x64 CLI archive (SEA is unsupported there; x64 desktop uses Electron).
- **Smoke fixture:** `scripts/fixtures/desktop-launch` is intentionally an old SQLite snapshot to verify forward migrations on packaged builds—never regenerate it on schema changes.

## Update feed

The desktop updater takes the higher version from GitHub's `releases.atom` and the `update-feed` release's `nightly.json`. It can also scan the GitHub API if Atom has no nightly. **Never delete the `update-feed` release.**

- **Retrying a release.** Once a higher nightly ships, start a fresh run on `main`. Retrying an older run can use an old workflow that predates the rollback check.
- **Pointer failure.** Each nightly and unpaused scheduled run checks `nightly.json` against the highest published nightly version and verifies repairs at the public download URL. Check the download and the GitHub release assets if verification fails. The next scheduled run retries the repair.
- **Atom warning.** Older installs rely on the first nightly among GitHub's ten most recent tags. GitHub can lag just after publication. If the warning persists, inspect the tags in the job log. Only remove confirmed stray tags. Converting a release to a draft leaves its tag in place.
- **To pull a bad nightly:** delete its release and tag, then run `gh release delete-asset update-feed nightly.json` (so installs fall back until the next tick rewrites it).

## Mobile

There is no mobile release pipeline or store listing. The app is built from source; see [apps/mobile/README.md](../../apps/mobile/README.md).

## Windows payload topology and update validation

Windows packages the bundled server and its unpacked native modules in `resources/server.asar` (+ `server.asar.unpacked`) and embeds the matching-architecture Linux CLI archive as `resources/wsl-runtime.tar.gz` + SHA-256 sidecar (passed via `--wsl-runtime`). Avoid whole-package smart unpacking (keeps unpacked file counts and NSIS differential blockmaps bounded). `scripts/build-desktop-artifact.ts` enforces all structural, native-load, and WSL archive checks at build time.

## One-time credentials setup

### Update signatures

Stable and Nightly releases use one Ed25519 private key in PEM format for desktop installers and CLI archives. Keep the existing Actions secret name `TEMPO_MAC_UPDATE_PRIVATE_KEY`. Its public key must match [the key bundled with Tempo](../../packages/shared/src/releaseSignature.ts). Keep an offline backup. Forks distributing their own builds must generate their own pair before the first release. Replacing the pinned key without a transition release strands existing installations.

The release job hashes the final Windows EXEs, Mac ZIPs, Linux AppImages and Debian packages for x64 and ARM64. It signs the platform, version, architecture and digest for each file in the update manifests. Missing or mismatched credentials stop publication. Linux verifies the offer and rechecks the cached file before installation.

The first line of `SHA256SUMS` is an OpenSSH signature comment covering all subsequent bytes. Preserve it and the original line endings. CLI and server installers require this signature, including over SSH, where the remote host needs `ssh-keygen -Y verify`. Older unsigned releases and unsigned preview drafts require manual installation. Keep the production signing key out of preview builds from arbitrary branches.

Windows builds verify the offer and recheck the cached executable before starting NSIS. Authenticode publisher checks still apply when configured. Ed25519 does not establish Windows publisher reputation. Existing installations gain verification after upgrading to a build that includes it.

Mac builds without Developer ID use these signatures and a bundled installer. Users need a one-time manual installation of a build containing the helper in a writable location. The helper swaps bundles after quit and restores the old app if Launch Services rejects the new one. macOS can still show security prompts. Developer ID builds keep the native Squirrel.Mac installer.

### Apple signing and notarization (macOS)

- **Secrets:** `CSC_LINK` (base64 `.p12`), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (raw `.p8`), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, `MACOS_PROVISIONING_PROFILE` (base64 profile for `com.drgloo.tempo`).
- **Variables:** `APPLE_TEAM_ID`.

### Azure Trusted Signing (Windows)

Set secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME`, `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME`, and `AZURE_TRUSTED_SIGNING_PUBLISHER_NAME` with an Entra service principal granted Trusted Signing permissions.

## Ongoing stable release checklist

1. Verify the latest nightly (desktop launch, remote server update + DB migration smoke test).
2. Dispatch **Release** on `main` with `channel=stable` (leave `version` blank unless overriding the nightly's base version).
3. Confirm the commit `Preflight` reports matches the verified nightly, then verify `release` and `finalize` succeed.
4. Smoke-test the published artifacts.
