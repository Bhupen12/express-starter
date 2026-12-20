# Express Starter

A reusable Node.js + Express + TypeScript monorepo, managed with pnpm workspaces.

## Requirements

- Node.js 24 or newer
- pnpm 12 (`corepack enable`)
- Docker (only for local databases and production images)

## Structure

```text
apps/       Deployable apps (API or worker). Each has its own package.json, tsconfig.json and .env
packages/   Reusable packages: shared, redis, postgres, mongodb
scripts/    Scaffolding scripts and their templates
docker/     Dockerfile.app, one Dockerfile for any app
```

Apps are named `@app/<name>`. Packages are named `@repo/<name>`.

## First-time setup

```bash
pnpm install
pnpm build
```

Each app has a `.env.example`. Copy it to `.env` and edit the values:

```bash
cp apps/<app-name>/.env.example apps/<app-name>/.env
```

## Daily commands (run from the root)

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start every app in watch mode |
| `pnpm build` | Compile every package and app |
| `pnpm test` | Run all tests |
| `pnpm typecheck` | Type-check everything |
| `pnpm lint` | Run ESLint |
| `pnpm format` | Format with Prettier |
| `pnpm clean` | Delete all `dist` folders |

Run a single app:

```bash
pnpm --filter @app/<app-name> dev
pnpm --filter @app/<app-name> test
```

## Create new things

```bash
pnpm new:app my-api --type api
pnpm new:app my-worker --type worker
pnpm new:package my-package
pnpm install
```

## Dependencies

Each app and package owns its dependencies. Never add them at the root.

```bash
pnpm --filter @app/my-api add axios
pnpm --filter @app/my-api remove axios
pnpm --filter @app/my-api add @repo/redis@workspace:*
```

## Local databases

```bash
pnpm infra:up      # start Postgres, MongoDB and Redis
pnpm infra:down    # stop them
pnpm infra:reset   # stop them and delete their data
```

Connection URLs:

```text
DATABASE_URL=postgres://postgres:postgres@localhost:5432/app
MONGODB_URL=mongodb://localhost:27017/app
REDIS_URL=redis://localhost:6379
```

Infrastructure packages never read `process.env` and never connect on their own.
The app reads its validated env, creates the client, connects, and closes it on shutdown.

## Docker images

```bash
# API app (entry: dist/server.js)
docker build -f docker/Dockerfile.app --build-arg APP=my-api -t my-api .

# Worker app (entry: dist/main.js)
docker build -f docker/Dockerfile.app --build-arg APP=my-worker --build-arg ENTRY=main.js -t my-worker .

docker run --rm --env-file apps/my-api/.env -p 3000:3000 my-api
```

## Conventions

- ES modules. Import local files with their real extension: `./app.ts`. The compiler rewrites it to `.js` in the build output.
- Node runs TypeScript directly in development. No `tsx` and no bundler.
- API apps split `app.ts` (builds the app, used by tests) and `server.ts` (starts the server).
- Each app validates its environment with Zod in `src/config/env.ts` and fails at startup if it is invalid.