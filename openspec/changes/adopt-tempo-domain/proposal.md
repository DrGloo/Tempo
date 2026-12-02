## Why

Tempo is local-only. Every hosted URL now points at the reserved, non-resolving placeholder `tempo.example`, and the upstream-hosted services (web app, relay, Clerk auth, install/update endpoints) are disabled. Once Tempo has a real domain, those placeholders need to become real addresses, and we need to decide which hosted features, if any, come back on infrastructure we control.

## What Changes

- Replace the `tempo.example` placeholder family (`tempo.example`, `app.tempo.example`, `relay.tempo.example`, `chat.tempo.example`, `nightly.app.tempo.example`, `preview.tempo.example`, `clerk.tempo.example`) with the real domain, ideally from one configuration source instead of hard-coded strings.
- Decide per hosted feature whether to restore it on our own infrastructure or leave it removed:
  - Hosted web app (`app.<domain>`) serving the web client
  - Relay / Tempo Connect tunnel (`infra/relay`) for remote and mobile access
  - Account auth (previously Clerk); this would need our own Clerk instance or a replacement
  - Install scripts (`install.sh`/`install.ps1`) and the marketing/download site (`apps/marketing`)
  - Desktop/CLI update channel (GitHub releases on `DrGloo/Tempo`; private repos need auth or a public release mirror)
- Update the mobile app identifiers, deep links, and universal-link associations (`apple-app-site-association`, Android asset links) for the new domain.
- **BREAKING**: any locally saved connections or pairing links that reference placeholder hosts stop resolving and must be re-created.
- Must not reintroduce telemetry, analytics, crash reporting, or any other tracking. Restored services must not collect usage data.

## Capabilities

### New Capabilities

- `brand-domain-config`: a single source of truth for Tempo's public hostnames, used by server, web, desktop, mobile, marketing, and infra.
- `self-hosted-remote-access`: optional relay/tunnel and account auth running on infrastructure we own (only if we decide to restore remote access).

### Modified Capabilities

<!-- None yet; openspec/specs/ is empty at the time of writing. -->

## Impact

- Code: every `tempo.example` reference (`git grep -n 'tempo\.example'`), across apps/server, apps/web, apps/desktop, apps/mobile, apps/marketing, infra/relay, packages/*, scripts, docs, and CI workflows.
- Infra: DNS, TLS, hosting for marketing/web app, Cloudflare/relay deployment (`.github/workflows/deploy-relay.yml`, `relay-preview.yml`), Clerk or replacement auth.
- Mobile: app store identifiers (`com.drgloo.tempo`), associated domains, EAS config.
- Security: re-run the supply-chain and outbound-endpoint audit after the change. The only outbound hosts should be ours and the agent providers the user chooses.

### Removed by the local-only pass (2026-11-25)

Tempo no longer depends on any hosted service, so these were deleted rather than repointed. Restore them deliberately, from git history, once a real domain and infrastructure exist:

- Hosted relay and Tempo Connect: `infra/relay`, `infra/task-cache`, `.task-cache.json`, the server `cloud/` link, endpoint, tunnel, CLI-token, and relay modules, `tempo connect`, and relay webhook delivery (migration `119_DropWebhookRelayDeliveries` drops its table). The `cloud.*` RPCs and the `connect` HTTP group still exist, but their handlers fail with "not available in this build". The client-runtime relay transport stays in place, disabled with an empty relay URL.
- Auth: Clerk in web, desktop, and mobile, including passkey RP-domain staging in `scripts/build-desktop-artifact.ts` (now an optional `TEMPO_MACOS_PASSKEY_RP_DOMAINS`) and the `.env.example` keys.
- Hosting and CI: the Vercel configs for web and marketing, the deploy, preview, and EAS workflows, the AUR packaging, npm publish and the npm launcher, `scripts/install.{sh,ps1}`, the Discord release announcement, and the Blacksmith runners (now GitHub-hosted).
- Mobile: Expo OTA (opt in with `TEMPO_MOBILE_UPDATES_ENABLED=1` plus `TEMPO_MOBILE_UPDATES_URL`), the EAS project ID (`TEMPO_EAS_PROJECT_ID`), associated domains, store links, relay push notifications, and agent-activity widgets.
- npm: the package is now `@drgloo/tempo` (the bin is still `tempo`). The server's npm release lookup and every `npx tempo` instruction are gone. `npx tempo` resolves to an unrelated third-party package.
- GitHub App install link: removed. App sign-in stays dormant unless `github_app_client_id` is configured.
