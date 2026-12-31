#!/bin/bash
# Double-click to start Trackspend on a Mac.
cd "$(dirname "$0")" || exit 1

# Windows opened from Finder may not have Homebrew or nvm on the path.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi

pause() {
  if [ -t 0 ]; then read -r -p "Press Enter to close this window. "; fi
}

if ! command -v node >/dev/null 2>&1; then
  echo "Trackspend needs Node.js 22 or newer, which is not installed."
  echo "Download the LTS version from https://nodejs.org, install it, then start again."
  pause; exit 1
fi
if [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22')" != "true" ]; then
  echo "Trackspend needs Node.js 22 or newer. You have $(node -v)."
  echo "Download the LTS version from https://nodejs.org, install it, then start again."
  pause; exit 1
fi

node scripts/launch.mjs || { pause; exit 1; }
