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

## Examples

### Example 1: Create a new API and run it

```bash
pnpm new:app orders-api --type api
pnpm install
pnpm --filter @app/orders-api dev
curl http://localhost:3000/health
```

The scaffolder copies the API template, creates `apps/orders-api/.env` from `.env.example`, and names the package `@app/orders-api`. If two apps run at once, give each its own `PORT` in its `.env`.

### Example 2: Add a route and a test

Create `apps/orders-api/src/routes/hello.ts`:

```ts
import { Router } from "express";

export const helloRouter = Router();

helloRouter.get("/hello/:name", (req, res) => {
  res.json({ message: `Hello, ${req.params.name}` });
});
```

Register it in `apps/orders-api/src/app.ts`, before the 404 handler:

```ts
import express, { type Express } from "express";
import { helloRouter } from "./routes/hello.ts";

export function createApp(): Express {
  const app = express();

  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use(helloRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  return app;
}
```

Test it in `apps/orders-api/tests/hello.test.ts`:

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";

describe("GET /hello/:name", () => {
  it("greets the user", async () => {
    const response = await request(createApp()).get("/hello/Ana");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ message: "Hello, Ana" });
  });
});
```

Run it with `pnpm --filter @app/orders-api test`.

### Example 3: Add an environment variable

Add it in three places.

1. The schema, in `apps/orders-api/src/config/env.ts`:

```ts
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  API_KEY: z.string().min(1),
});
```

2. The example file, `apps/orders-api/.env.example`:

```text
NODE_ENV=development
PORT=3000
API_KEY=change-me
```

3. Your real file, `apps/orders-api/.env`, with the real value.

`API_KEY` has no default, so the app refuses to start without it and prints which variable is wrong. Read it anywhere with `env.API_KEY` (the object returned by `loadEnv()`).

### Example 4: Use Redis in an app

```bash
pnpm infra:up
pnpm --filter @app/orders-api add @repo/redis@workspace:*
```

Add `REDIS_URL` to the schema, `.env.example` and `.env` as in Example 3. In the schema, use `REDIS_URL: z.url()`. Then update `apps/orders-api/src/server.ts`:

```ts
import { getErrorMessage } from "@repo/shared";
import { createRedisClient } from "@repo/redis";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

const env = loadEnv();
const app = createApp();

const redis = createRedisClient({ url: env.REDIS_URL });
await redis.connect();

const server = app.listen(env.PORT, () => {
  console.log(`orders-api listening on port ${env.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);

  server.close(async (error) => {
    if (error) {
      console.error(getErrorMessage(error));
      process.exit(1);
    }

    await redis.quit();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
```

The app decides when to connect and when to close. Postgres works the same way: `createPostgresPool` and `await pool.end()` on shutdown. MongoDB: `createMongoClient`, `await client.connect()` and `await client.close()`.

### Example 5: Create a shared package and use it

```bash
pnpm new:package validation
pnpm install
pnpm --filter @app/orders-api add @repo/validation@workspace:*
```

Put code in `packages/validation/src/index.ts`:

```ts
export function isEmail(value: string): boolean {
  return value.includes("@");
}
```

Use it in the app:

```ts
import { isEmail } from "@repo/validation";
```

In development the app reads the package source directly, so edits show up immediately. Run `pnpm build` before `pnpm typecheck` or deploying, so the package's compiled `dist/` exists.

### Example 6: Create a worker

```bash
pnpm new:app email-worker --type worker
pnpm install
pnpm --filter @app/email-worker dev
```

Put the real work inside `handleTask` in `apps/email-worker/src/main.ts`:

```ts
handleTask: async () => {
  console.log("Sending pending emails...");
},
```

The worker calls it every `POLL_INTERVAL_MS` milliseconds. A failed task is logged and the loop keeps running.

### Example 7: Ship both to Docker

```bash
docker build -f docker/Dockerfile.app --build-arg APP=orders-api -t orders-api .
docker build -f docker/Dockerfile.app --build-arg APP=email-worker --build-arg ENTRY=main.js -t email-worker .

docker run --rm --env-file apps/orders-api/.env -p 3000:3000 orders-api
docker run --rm --env-file apps/email-worker/.env email-worker
```

When running an app in Docker against the databases from `pnpm infra:up`, replace `localhost` in the URLs with `host.docker.internal`.