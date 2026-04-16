# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: SQLite (better-sqlite3) for chat history; PostgreSQL + Drizzle ORM available
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **Build**: esbuild (ESM bundle)
- **Browser automation**: Playwright (Chromium)

## Unitool AI Chat (main artifact)

Imported from GitHub `qablove0-png/unitool-ai-chat`. Serves at `/` via the api-server artifact.

### Features
- Browser automation dashboard using Playwright to automate unitool.ai accounts
- Supports Gemini Pro 3.1 and Claude Opus 4.6 with auto account rotation
- WebSocket-based real-time chat with message streaming
- Persistent SQLite chat history per model
- Account management with health-check and auto-rotation

### Architecture
- **Frontend**: `artifacts/api-server/src/unitool/public/index.html` — served statically at `/`
- **Backend routes**: `artifacts/api-server/src/unitool/routes.ts` — `/api/*` endpoints + WebSocket on `/ws`
- **Browser module**: `artifacts/api-server/src/unitool/browser.ts` — Playwright session management
- **Account manager**: `artifacts/api-server/src/unitool/accountManager.ts` — multi-account rotation
- **Database**: `artifacts/api-server/src/unitool/db.ts` — SQLite chat history storage
- **Entry point**: `artifacts/api-server/src/index.ts` — HTTP + WebSocket server on port 8080

### System Dependencies Installed (for Playwright Chromium)
glib, nss, nspr, atk, at-spi2-atk, cups, libdrm, xorg.libXcomposite, xorg.libXdamage, xorg.libXrandr, xorg.libXfixes, xorg.libxcb, xorg.libX11, xorg.libXext, libxkbcommon, pango, cairo, alsa-lib, expat, dbus, fontconfig

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-server run dev` — run API server locally (builds then starts)

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
