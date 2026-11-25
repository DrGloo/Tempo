#!/usr/bin/env bash
# One-time container setup, baked into prebuilds. Content-dependent work
# (dependency install, Chromium) lives in update-content.sh.
set -euo pipefail

# The Vite+ CLI is the repo task runner (vp i, vp run dev, vp test run).
# Install the exact version the workspace pins (pnpm-workspace.yaml catalog)
# from the npm registry instead of piping a remote installer into a shell.
# Node comes from the devcontainer feature.
vp_version=$(sed -n 's/^  "\{0,1\}vite-plus"\{0,1\}: *"\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' pnpm-workspace.yaml | head -n 1)
test -n "$vp_version"
VP_PREFIX="$HOME/.local/share/vite-plus"
npm install --global --prefix "$VP_PREFIX" "vite-plus@$vp_version"

# Non-login lifecycle shells never source a profile, so expose vp on the
# default PATH. test -x keeps a bad install loud.
test -x "$VP_PREFIX/bin/vp"
sudo ln -sf "$VP_PREFIX/bin/vp" /usr/local/bin/vp
sudo ln -sf "$VP_PREFIX/bin/vpr" /usr/local/bin/vpr
sudo ln -sf "$VP_PREFIX/bin/vpx" /usr/local/bin/vpx

# First-run terminal notice, rendered by the devcontainers base image.
sudo mkdir -p /usr/local/etc/vscode-dev-containers
sudo tee /usr/local/etc/vscode-dev-containers/first-run-notice.txt >/dev/null <<'EOF'
Tempo devcontainer

  vp run dev            start server + web, then open the pairing URL it
                        prints (the bare forwarded port will not authenticate)

Details: docs/operations/01_devcontainer.md
EOF
