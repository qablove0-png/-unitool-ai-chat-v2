#!/bin/bash
set -e

echo "[BUILD] Building TypeScript..."
pnpm --filter @workspace/api-server run build

echo "[BUILD] Installing Playwright Chromium..."
export PLAYWRIGHT_BROWSERS_PATH="$(pwd)/playwright-browsers"
npx playwright install chromium

echo "[BUILD] Patching Chromium binary for libgbm..."
CHROME=$(find "$PLAYWRIGHT_BROWSERS_PATH" -name "chrome-headless-shell" -type f 2>/dev/null | head -1)
if [ -n "$CHROME" ]; then
  MESA=$(nix-build '<nixpkgs>' -A mesa.gbm --no-out-link 2>/dev/null || echo "")
  if [ -n "$MESA" ]; then
    CURRENT_RPATH=$(patchelf --print-rpath "$CHROME" 2>/dev/null || echo "")
    if ! echo "$CURRENT_RPATH" | grep -q "mesa-libgbm"; then
      patchelf --set-rpath "$MESA/lib${CURRENT_RPATH:+:$CURRENT_RPATH}" "$CHROME"
      echo "[BUILD] Chromium patched: $MESA/lib"
    else
      echo "[BUILD] Chromium already patched."
    fi
  else
    echo "[BUILD] Warning: mesa.gbm not found, libgbm may be missing at runtime"
  fi
else
  echo "[BUILD] Warning: chrome-headless-shell not found after install"
fi

echo "[BUILD] Done."
