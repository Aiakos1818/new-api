# New API — Agent Guide

Go backend (Gin + GORM) with two React frontends (`web/default`, `web/classic`). Docker multi-arch release.

## Commands

```sh
# Backend (root)
go run main.go                          # dev server, loads .env
go build -ldflags "-s -w -X '...common.Version=X'" -o new-api  # production build

# Frontend (web/default) — Bun, Rsbuild, Tailwind CSS 4, TanStack Router
cd web/default && bun install && DISABLE_ESLINT_PLUGIN='true' bun run build
bun run dev                             # dev server
bun run typecheck                       # tsc -b (run after every TS/TSX change)
bun run lint                            # eslint
bun run format                          # prettier
bun run knip                            # dead code detection
bun run i18n:sync                       # sync translation files

# Frontend (web/classic) — Bun, Vite, Semi UI, React 18
cd web/classic && bun install && bun run build
bun run dev

# Everything via make (orchestrates both frontends + backend)
make dev                                # docker-compose backend + default frontend dev
make dev-api                            # backend only (docker compose -f docker-compose.dev.yml up -d)
make dev-web                            # default frontend only
make dev-web-classic                    # classic frontend only
make build-frontend                     # default frontend production build
make build-all-frontends               # both frontends production build
```

## Architecture

| Layer | Path | Tech |
|-------|------|------|
| Routes | `router/` | Gin route setup (api, relay, dashboard, web, video) |
| Controllers | `controller/` | HTTP handlers (67 files) |
| Models/Database | `model/` | GORM (SQLite/MySQL/PostgreSQL) |
| Business Logic | `service/` | Pure logic, no HTTP |
| Relay | `relay/` | AI model adapters (OpenAI, Claude, Gemini, Midjourney, etc.) |
| Middleware | `middleware/` | Gin middleware (auth, rate-limit, i18n, caching, etc.) |
| Constants | `constant/` | Package-level constants only — **must not import any other project package** |
| Frontend default | `web/default` | React 19, Rsbuild, TanStack Router, Tailwind 4, i18next |
| Frontend classic | `web/classic` | React 18, Vite, Semi UI, legacy codebase |

Entrypoint: `main.go` — embeds both frontend dist dirs via `//go:embed`, sets up Gin server on `:PORT` (default 3000).

## Key Rules

- **`constant/` package**: may only import Go standard library. No project-internal imports. (`constant/README.md`)
- **`web/default/` frontend dev**: see `web/default/AGENTS.md` for full coding standards (i18n, TanStack Router, state management, etc.)
- **No SSE gzip**: `main.go` line 175 has a comment noting gzip breaks SSE; do not enable it.
- **i18n**: done at both backend (`i18n/`) and frontend levels (i18next). Frontend uses `useTranslation()` in components, `t()` from `i18next` in non-React code.
- **Build order**: Dockerfile builds both frontends first, then Go binary. The `VERSION` file drives release tags.
- **PR rules**: CI runs `peakoss/anti-slop` — PRs need description + template, AI-generated PRs get auto-closed.
- **Env**: Copy `.env.example` to `.env`. Key vars: `SESSION_SECRET`, `SQL_DSN`, `REDIS_CONN_STRING`, `STREAMING_TIMEOUT`, `NODE_TYPE=master`.
