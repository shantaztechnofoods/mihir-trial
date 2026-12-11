#!/usr/bin/env bash
# CI: install Playwright $PW_VERSION + chromium (with OS deps) where the e2e suites import it.
# Used by BOTH e2e jobs in .github/workflows/ci.yml (e2e-shard and e2e-perf), so a fix lands once.
#
# The suites import /usr/local/lib/node_modules_global/playwright/index.js (the dev box's global
# install); recreate that path here. One frozen suite also saves a screenshot under /home/claude/work.
# On a cache hit the package + browsers come from the cache; the OS libraries/fonts are always
# installed (--with-deps) so rendering matches every run.
#
# Fallback (2026-12-10, 4 failed jobs): some ubuntu-26.04 runners have no Ubuntu archive in their apt
# sources (apt-get update reads only packages.microsoft.com), so --with-deps fails with
# "Unable to locate package fonts-..." / "Failed to install browsers" (exit 100). Then add the Ubuntu
# archive and retry once. Same packages, same install.
#
# Env: PW_VERSION (required), PW_CACHE_HIT / APT_CACHE_HIT ("true" on an actions/cache hit).
set -euo pipefail
: "${PW_VERSION:?PW_VERSION is not set}"
PW="$RUNNER_TEMP/pw"

if [ "${PW_CACHE_HIT:-}" != "true" ]; then
  npm install --no-save --no-audit --no-fund --prefix "$PW" "playwright@$PW_VERSION" >/dev/null
fi
sudo mkdir -p /usr/local/lib/node_modules_global /home/claude/work
sudo ln -sfn "$PW/node_modules/playwright" /usr/local/lib/node_modules_global/playwright
sudo chown -R "$USER" /home/claude

if ls "$HOME"/.apt-pw/*.deb >/dev/null 2>&1; then
  sudo cp --update=none "$HOME"/.apt-pw/*.deb /var/cache/apt/archives/ 2>/dev/null \
    || sudo cp -n "$HOME"/.apt-pw/*.deb /var/cache/apt/archives/ || true
fi

if ! "$PW/node_modules/.bin/playwright" install --with-deps chromium; then
  echo "::warning title=Playwright install::first install failed; checking apt sources and retrying once"
  if ! grep -rqs "archive.ubuntu.com" /etc/apt/sources.list /etc/apt/sources.list.d/; then
    . /etc/os-release
    echo "::warning title=Playwright install::apt has no Ubuntu archive on this runner (${PRETTY_NAME:-unknown}); adding it"
    printf 'Types: deb\nURIs: http://azure.archive.ubuntu.com/ubuntu/\nSuites: %s %s-updates %s-security\nComponents: main universe restricted multiverse\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n' \
      "$VERSION_CODENAME" "$VERSION_CODENAME" "$VERSION_CODENAME" \
      | sudo tee /etc/apt/sources.list.d/ci-ubuntu-archive.sources >/dev/null
  fi
  sudo apt-get update
  "$PW/node_modules/.bin/playwright" install --with-deps chromium
fi

if [ "${APT_CACHE_HIT:-}" != "true" ] && ls /var/cache/apt/archives/*.deb >/dev/null 2>&1; then
  mkdir -p "$HOME/.apt-pw" && cp /var/cache/apt/archives/*.deb "$HOME/.apt-pw/"
  echo "kept $(ls "$HOME"/.apt-pw | wc -l) .deb files for the next runs"
fi
