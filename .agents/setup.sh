#!/usr/bin/env bash
set -euo pipefail

# Allow non-interactive shells sourcing ~/.bashrc to pick up PATH updates.
sed -i '/case \$- in/,/esac/d' ~/.bashrc 2>/dev/null || true

ensure_path() {
  local dir="$1"
  local line="export PATH=\"${dir}:\$PATH\""
  case ":$PATH:" in
    *":${dir}:"*) ;;
    *)
      grep -qxF "$line" ~/.bashrc 2>/dev/null || echo "$line" >> ~/.bashrc
      export PATH="${dir}:$PATH"
      ;;
  esac
}

# Match Node.js to .nvmrc and pnpm to docs/package.json.
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc)"
NVM_DIR="${NVM_DIR:-/opt/nvm}"
if [ ! -s "$NVM_DIR/nvm.sh" ] && [ -s "$HOME/.nvm/nvm.sh" ]; then
  NVM_DIR="$HOME/.nvm"
fi

if [ -s "$NVM_DIR/nvm.sh" ]; then
  set +u
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh"
  nvm install "$NODE_VERSION"
  nvm alias default "$NODE_VERSION"
  NODE_BIN="$(dirname "$(nvm which "$NODE_VERSION")")"
  set -u
  if [ -w "$NVM_DIR" ] && [ -L "$NVM_DIR/current" ]; then
    ln -sfn "$(dirname "$NODE_BIN")" "$NVM_DIR/current"
    ensure_path "$NVM_DIR/current/bin"
  else
    ensure_path "$NODE_BIN"
  fi
fi

PNPM_VERSION="$(node -e "const pm = JSON.parse(require('fs').readFileSync('docs/package.json', 'utf8')).packageManager || ''; const m = pm.match(/^pnpm@([^+]+)/); if (m) process.stdout.write(m[1]);")"
if [ -n "$PNPM_VERSION" ] && [ "$(pnpm -v 2>/dev/null || true)" != "$PNPM_VERSION" ]; then
  npm install -g "pnpm@${PNPM_VERSION}"
fi

# Warm the Go toolchain (go.mod), module cache, and embedded dist stub.
go version
go mod download
make dist-stub

# Install golangci-lint pinned to the CI workflow version.
GOLANGCI_LINT_VERSION="v2.15.0"
GOBIN_DIR="$(go env GOBIN)"
if [ -z "$GOBIN_DIR" ]; then
  GOBIN_DIR="$(go env GOPATH)/bin"
fi
mkdir -p "$GOBIN_DIR"
ensure_path "$GOBIN_DIR"
if ! golangci-lint --version 2>/dev/null | grep -Fq "${GOLANGCI_LINT_VERSION#v}"; then
  curl -sSfL https://raw.githubusercontent.com/golangci/golangci-lint/HEAD/install.sh | sh -s -- -b "$GOBIN_DIR" "$GOLANGCI_LINT_VERSION"
fi

if ! command -v shellcheck >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq shellcheck
fi

(cd frontend && npm ci && DEBIAN_FRONTEND=noninteractive npx playwright install --with-deps chromium)
(cd docs && pnpm install --frozen-lockfile)
