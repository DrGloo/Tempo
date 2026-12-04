# Codex integration security review

## Trust model

Codex runs as a local subprocess with the user’s workspace access under Codex’s own
`approvalPolicy` / `sandboxPolicy`. Tempo maps `RuntimeMode` into those policies and must never
advertise a mode the binary will not enforce ([providers](../03_providers.md)).

## Boundaries Tempo must keep

| Risk                                        | Control                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Unrestricted host access                    | Map modes honestly; `full-access` only when Codex danger-full-access is set                   |
| Approval bypass via UI                      | Server-side runtime requests; native enforcement for Codex                                    |
| Credential leakage across instances         | Shadow/`CODEX_HOME` layout; strip ambient creds other instances did not configure             |
| Attachments escaping sandbox                | Keep uploads outside project tree                                                             |
| Cross-user / cross-env data                 | Environment-scoped DB and provider homes; never share mutable provider state across instances |
| Managed ChatGPT tokens                      | Tempo-owned broker; do not log tokens; limit process env                                      |
| Experimental unsandboxed APIs (`process/*`) | Do not expose until product + security review                                                 |
| Guardian override                           | Treat as privileged approval; persist decision; never auto-approve from client alone          |
| Review turns                                | Same sandbox/approval as normal turns; review must not widen filesystem rights                |
| Prompt injection via tool output            | Existing adapter presentation; no new privileged side channels in review items                |
| Telemetry                                   | Do not enable Codex feedback upload or any call-home from Tempo                               |

## Local-first

No analytics. Pairing and remote access stay on Tempo’s auth model
([environment auth](../04_environment-auth.md), [SECURITY.md](../../../SECURITY.md)).

## Testing focus

Unauthorized path reads, command policy, workspace root escape, approval decline paths, Guardian
deny/override, multi-instance credential isolation, review turn interruption.
