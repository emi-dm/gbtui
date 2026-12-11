#!/usr/bin/env bash
# gbtui installer:  curl -fsSL https://raw.githubusercontent.com/emi-dm/gbtui/main/install.sh | bash
#
# Installs gbtui (`gbt` and `gbtui`) for the current user, no sudo:
#   ~/.local/share/gbtui/app    the sources, built (dist/)
#   ~/.local/share/gbtui/node   a private Node.js 24, only if yours is missing or older
#   ~/.local/bin/gbt, gbtui     small launchers
# then installs uv (if missing) and gbench (`gbt setup`).
#
# Options (environment variables):
#   GBTUI_REF=main          branch or tag to install
#   GBTUI_HOME=…            install root (default ~/.local/share/gbtui)
#   GBTUI_BIN=…             where the launchers go (default ~/.local/bin)
#   GBTUI_NO_SETUP=1        skip uv + gbench (`gbt setup` later)
# Run it again to update. Uninstall (sandbox, images, gbench, data…): see the README's Uninstall section.

set -euo pipefail

REPO="emi-dm/gbtui"
REF="${GBTUI_REF:-main}"
ROOT="${GBTUI_HOME:-$HOME/.local/share/gbtui}"
BIN="${GBTUI_BIN:-$HOME/.local/bin}"
NODE_MAJOR=24

bold=$'\033[1m'; dim=$'\033[2m'; green=$'\033[32m'; yellow=$'\033[33m'; red=$'\033[31m'; reset=$'\033[0m'
[ -t 1 ] || { bold=""; dim=""; green=""; yellow=""; red=""; reset=""; }
step() { printf '%s==>%s %s\n' "$bold" "$reset" "$*"; }
ok()   { printf '%s✓%s %s\n' "$green" "$reset" "$*"; }
warn() { printf '%s!%s %s\n' "$yellow" "$reset" "$*"; }
die()  { printf '%s✗%s %s\n' "$red" "$reset" "$*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "$1 is required ($2)"; }
need curl "to download gbtui"
need tar "to unpack it"

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) die "unsupported OS $(uname -s): gbtui runs on macOS and Linux (Windows: use WSL)" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  *) die "unsupported CPU $(uname -m)" ;;
esac

# ── Node.js ≥ 24: yours if it is new enough, otherwise a private copy ───────
NODE=""
if command -v node >/dev/null 2>&1; then
  v="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [ "$v" -ge "$NODE_MAJOR" ] 2>/dev/null; then NODE="$(command -v node)"; fi
fi
if [ -z "$NODE" ] && [ -x "$ROOT/node/bin/node" ]; then NODE="$ROOT/node/bin/node"; fi
if [ -z "$NODE" ]; then
  step "Node.js $NODE_MAJOR not found: installing a private copy in $ROOT/node"
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  file="$(curl -fsSL "$base/SHASUMS256.txt" | awk -v p="node-v.*-${os}-${arch}.tar.gz" '$2 ~ p { print $2; exit }')"
  [ -n "$file" ] || die "no Node.js $NODE_MAJOR build for ${os}-${arch}"
  sum="$(curl -fsSL "$base/SHASUMS256.txt" | awk -v f="$file" '$2 == f { print $1 }')"
  tmp="$(mktemp -d)"
  curl -fsSL "$base/$file" -o "$tmp/$file"
  got="$( (command -v sha256sum >/dev/null && sha256sum "$tmp/$file" || shasum -a 256 "$tmp/$file") | awk '{print $1}')"
  [ "$got" = "$sum" ] || die "Node.js download checksum mismatch"
  rm -rf "$ROOT/node" && mkdir -p "$ROOT/node"
  tar -xzf "$tmp/$file" -C "$ROOT/node" --strip-components 1
  rm -rf "$tmp"
  NODE="$ROOT/node/bin/node"
fi
NODE_DIR="$(dirname "$NODE")"
export PATH="$NODE_DIR:$PATH"
ok "Node.js $("$NODE" --version) ($NODE)"

# ── gbtui sources, built ────────────────────────────────────────────────────
step "Downloading gbtui ($REF)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$REF" -o "$tmp/gbtui.tgz" \
  || die "could not download https://github.com/$REPO ($REF)"
mkdir -p "$tmp/src"
tar -xzf "$tmp/gbtui.tgz" -C "$tmp/src" --strip-components 1

step "Building (npm ci + build)"
( cd "$tmp/src" && "$NODE_DIR/npm" ci --no-audit --no-fund --loglevel=error && "$NODE_DIR/npm" run --silent build >/dev/null ) \
  || die "build failed (see the output above)"
mkdir -p "$ROOT"
rm -rf "$ROOT/app.old"
[ -d "$ROOT/app" ] && mv "$ROOT/app" "$ROOT/app.old"
mv "$tmp/src" "$ROOT/app"
rm -rf "$ROOT/app.old"
ok "gbtui $("$NODE" -p "require('$ROOT/app/package.json').version") in $ROOT/app"

# ── Launchers ───────────────────────────────────────────────────────────────
mkdir -p "$BIN"
for name in gbt gbtui; do
  cat > "$BIN/$name" <<EOF
#!/bin/sh
# gbtui launcher (install.sh). Update: curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | bash
exec "$NODE" "$ROOT/app/dist/main.js" "\$@"
EOF
  chmod +x "$BIN/$name"
done
ok "launchers: $BIN/gbt, $BIN/gbtui"

case ":$PATH:" in
  *":$BIN:"*) ;;
  *)
    shell_rc="$HOME/.profile"
    case "${SHELL:-}" in */zsh) shell_rc="$HOME/.zshrc" ;; */bash) shell_rc="$HOME/.bashrc" ;; esac
    warn "$BIN is not on your PATH. Add it:"
    printf '    echo '\''export PATH="%s:$PATH"'\'' >> %s && source %s\n' "$BIN" "$shell_rc" "$shell_rc"
    ;;
esac
export PATH="$BIN:$PATH"

# Another `gbt` earlier on the PATH (e.g. the old Python gbench-tui) would win.
other="$(type -ap gbt 2>/dev/null | grep -v "^$BIN/gbt$" | head -1 || true)"
if [ -n "$other" ]; then
  if grep -qs "gbench_tui\|gbench-tui" "$other" 2>/dev/null || [ -n "$(readlink "$other" 2>/dev/null | grep gbench-tui)" ]; then
    warn "the old Python gbench-tui's gbt is on your PATH ($other); remove it: gbtui legacy --remove --yes"
  else
    warn "another gbt comes first on your PATH ($other) and will run instead of this one; remove it or put $BIN first"
  fi
fi

# ── uv + gbench ─────────────────────────────────────────────────────────────
if [ "${GBTUI_NO_SETUP:-}" != "1" ]; then
  if ! command -v uv >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/uv" ]; then
    step "Installing uv (Astral), which installs gbench"
    curl -LsSf https://astral.sh/uv/install.sh | sh >/dev/null
  fi
  export PATH="$HOME/.local/bin:$PATH"
  step "Installing gbench (gbt setup)"
  "$BIN/gbtui" setup || warn "gbt setup failed; run it again later: gbt setup"
fi

printf '\n%sgbtui is installed.%s Next:\n' "$bold" "$reset"
printf '  gbt                 %s# the TUI%s\n' "$dim" "$reset"
printf '  gbt doctor          %s# check everything%s\n' "$dim" "$reset"
printf '  gbt endpoint add --url http://localhost:11434 --model <id>\n'
