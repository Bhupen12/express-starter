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

| Command          | What it does                  |
| ---------------- | ----------------------------- |
| `pnpm dev`       | Start every app in watch mode |
| `pnpm build`     | Compile every package and app |
| `pnpm test`      | Run all tests                 |
| `pnpm typecheck` | Type-check everything         |
| `pnpm lint`      | Run ESLint                    |
| `pnpm format`    | Format with Prettier          |
| `pnpm clean`     | Delete all `dist` folders     |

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

## Webhooks (when an app needs them)

The starter ships no webhook code. Add it to a single app only when that app needs it.

### Rules

1. **Raw body first.** Providers sign the exact bytes they sent. Mount webhook routes **before** `express.json()` and give them `express.raw({ type: "application/json" })`, so `req.body` is a `Buffer`.
2. **Verify separately from business logic.** Signature checking is one small function per provider. Handlers only ever see an already verified event.
3. **Respond fast.** Verify, hand off the event, and return `200`. Providers retry slow or failed deliveries.
4. **Handle duplicates.** Providers deliver the same event more than once. Save the event ID (Stripe: the event `id`, GitHub: the `X-GitHub-Delivery` header, Razorpay: the `X-Razorpay-Event-Id` header) in Postgres with a unique constraint, or in Redis with `SET key value NX EX <seconds>`. If it already exists, return `200` and skip the work.
5. **Move heavy work to a worker when needed.** The route verifies and puts the event on a BullMQ queue. A worker app (`pnpm new:app ... --type worker`) processes it. Add `bullmq` to both apps and use `@repo/redis` for the connection.

### Suggested layout inside an API app

```text
src/webhooks/github/
├── verify.ts    signature check only
├── handler.ts   business logic only
└── route.ts     raw body, verify, call handler, respond
```

Add `stripe/` or `razorpay/` next to it with the same three files.

### Example: GitHub

`src/webhooks/github/verify.ts`

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export function isValidGithubSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader) {
    return false;
  }

  const expected = Buffer.from(
    "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex"),
  );
  const received = Buffer.from(signatureHeader);

  if (received.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(received, expected);
}
```

`src/webhooks/github/handler.ts`

```ts
export async function handleGithubEvent(eventName: string, payload: unknown): Promise<void> {
  console.log(`GitHub event received: ${eventName}`);
  // Business logic goes here.
}
```

`src/webhooks/github/route.ts`

```ts
import express, { Router } from "express";
import { handleGithubEvent } from "./handler.ts";
import { isValidGithubSignature } from "./verify.ts";

export function createGithubWebhookRouter(secret: string): Router {
  const router = Router();

  router.post("/webhooks/github", express.raw({ type: "application/json" }), async (req, res) => {
    const signature = req.header("x-hub-signature-256");

    if (!isValidGithubSignature(req.body, signature, secret)) {
      res.status(401).json({ error: "Invalid signature" });
      return;
    }

    const eventName = req.header("x-github-event") ?? "unknown";
    const payload: unknown = JSON.parse(req.body.toString("utf8"));

    await handleGithubEvent(eventName, payload);
    res.status(200).json({ received: true });
  });

  return router;
}
```

In `app.ts`, the order is what matters:

```ts
app.use(createGithubWebhookRouter(secret)); // raw body, must come first
app.use(express.json()); // everything else
```

Stripe and Razorpay follow the same shape. Only `verify.ts` differs: for Stripe, use `stripe.webhooks.constructEvent(rawBody, signature, secret)` from the official SDK, and Razorpay's SDK has a matching signature validation helper. Read each provider's current docs when you implement it.

## Worker Architecture

The starter supports two kinds of workers. Neither is the default for every app, and both use the same shape: **a small runner that decides _when_ work happens, and a handler that decides _what_ the work is.**

|                 | Polling worker                               | Event-driven worker                        |
| --------------- | -------------------------------------------- | ------------------------------------------ |
| Work arrives by | The worker asks "anything to do?" on a timer | A message or event is pushed to the worker |
| Needs a broker  | No (just a data source, such as a database)  | Yes (Redis, RabbitMQ, Kafka, ...)          |
| Latency         | Up to one poll interval                      | Near instant                               |
| Idle cost       | Queries the data source even when empty      | Nothing while waiting                      |
| Retries         | You write them                               | Built into BullMQ and most brokers         |
| Template        | `pnpm new:app <name> --type worker`          | Convert the polling template (see below)   |

**Choose polling when:** the work lives in a database table, a delay of a few seconds is fine, you want no extra infrastructure, or the job is a schedule ("every 5 minutes, clean up expired rows").

**Choose event-driven when:** something should happen right after something else, work must not be lost, you need retries with backoff, or several workers must share a queue.

### Polling worker

This is the template that `pnpm new:app my-worker --type worker` creates.

**Flow**

```text
start -> loop: handleTask() -> wait POLL_INTERVAL_MS -> handleTask() -> ...
                                   Ctrl+C / SIGTERM -> abort signal -> loop exits -> stopped
```

**Folder structure**

```text
apps/my-worker/
├── src/
│   ├── config/env.ts   Zod-validated environment
│   ├── worker.ts       runWorker(): the loop (rarely edited)
│   └── main.ts         wiring: env, shutdown, handleTask (you edit this)
├── tests/worker.test.ts
├── .env.example
├── package.json
└── tsconfig.json
```

**Dependencies:** none beyond the template (`zod`, `@repo/shared`). Add `@repo/postgres` if the work is in Postgres.

**Environment** (`.env`):

```text
NODE_ENV=development
POLL_INTERVAL_MS=5000
```

**Run and stop**

```bash
pnpm --filter @app/my-worker dev     # start with auto-restart
# Ctrl+C or SIGTERM: the current task finishes, then the loop exits
pnpm --filter @app/my-worker test
```

**Error handling and retries:** `runWorker` catches every error, reports it through `onError`, and keeps running. Retrying is natural: if a failed task is still marked pending, the next poll picks it up again. Put a limit on attempts in your own data (see the example), or one bad task will be retried forever.

**Realistic example: claim tasks from Postgres**

Create the table:

```sql
CREATE TABLE tasks (
  id         SERIAL PRIMARY KEY,
  payload    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  attempts   INTEGER NOT NULL DEFAULT 0
);
```

Install and configure:

```bash
pnpm --filter @app/my-worker add @repo/postgres@workspace:*
```

Add `DATABASE_URL: z.url()` to the schema in `src/config/env.ts`, and `DATABASE_URL=postgres://postgres:postgres@localhost:5432/app` to `.env.example` and `.env`.

**File:** `apps/my-worker/src/main.ts`

```ts
import { createPostgresPool } from "@repo/postgres";
import { getErrorMessage } from "@repo/shared";
import { loadEnv } from "./config/env.ts";
import { runWorker } from "./worker.ts";

const MAX_ATTEMPTS = 3;

const env = loadEnv();
const controller = new AbortController();
const pool = createPostgresPool({ url: env.DATABASE_URL });

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  controller.abort();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

async function doWork(payload: string): Promise<void> {
  console.log(`Working on: ${payload}`);
}

async function handleTask(): Promise<void> {
  // SKIP LOCKED lets several workers run at once without taking the same row.
  const result = await pool.query<{ id: number; payload: string }>(
    `UPDATE tasks SET status = 'processing'
     WHERE id = (
       SELECT id FROM tasks WHERE status = 'pending'
       ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, payload`,
  );

  const task = result.rows[0];
  if (!task) return;

  try {
    await doWork(task.payload);
    await pool.query("UPDATE tasks SET status = 'done' WHERE id = $1", [task.id]);
  } catch (error) {
    await pool.query(
      `UPDATE tasks
       SET attempts = attempts + 1,
           status = CASE WHEN attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END
       WHERE id = $1`,
      [task.id, MAX_ATTEMPTS],
    );
    throw error;
  }
}

console.log("my-worker started");

await runWorker({
  intervalMs: env.POLL_INTERVAL_MS,
  signal: controller.signal,
  handleTask,
  onError: (error) => {
    console.error(`Task failed: ${getErrorMessage(error)}`);
  },
});

await pool.end();
console.log("my-worker stopped");
```

If the process crashes mid-task, that row stays in `processing`. For production, add a cleanup that resets old `processing` rows.

### Event-driven worker (BullMQ)

BullMQ stores jobs in Redis, which the starter already runs through `pnpm infra:up`.

**Flow**

```text
producer (an API, script or other worker)
   └─ queue.add("send-email", data) ─> Redis
                                         └─ BullMQ pushes the job to the worker
                                               └─ processEmail(data)
                                                    ├─ success -> job completed
                                                    └─ error   -> retry with backoff, up to `attempts`
```

**Folder structure**

```text
apps/email-worker/
├── src/
│   ├── config/env.ts     Zod-validated environment
│   ├── queue.ts          the queue name (shared by worker and producer)
│   ├── processor.ts      the actual work, no BullMQ inside
│   ├── main.ts           starts the BullMQ worker and handles shutdown
│   └── enqueue.ts        demo producer, for testing only
├── tests/processor.test.ts
├── .env.example
├── package.json
└── tsconfig.json
```

#### Create it, or convert an existing polling worker

For a new worker, start with `pnpm new:app email-worker --type worker`, then follow the same steps below. For an existing polling worker, start at step 1.

**1. Install the dependency.** The polling parts (`runWorker`, the abort signal) are no longer needed, but nothing else is.

```bash
pnpm --filter @app/email-worker add bullmq
```

**2. Delete the polling loop and its test.**

```bash
rm apps/email-worker/src/worker.ts apps/email-worker/tests/worker.test.ts
```

**3. Replace the environment.** `POLL_INTERVAL_MS` goes away. The worker now needs the Redis address and how many jobs to run at once.

**File:** `apps/email-worker/src/config/env.ts`

```ts
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  REDIS_HOST: z.string().default("localhost"),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  CONCURRENCY: z.coerce.number().int().positive().default(5),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    console.error("Invalid environment variables:");
    console.error(z.prettifyError(result.error));
    process.exit(1);
  }

  return result.data;
}
```

**File:** `apps/email-worker/.env.example` (copy the same values to `.env`)

```text
NODE_ENV=development
REDIS_HOST=localhost
REDIS_PORT=6379
CONCURRENCY=5
```

BullMQ takes a host and a port instead of a URL, and it manages its own Redis connections, so `@repo/redis` is not used here.

**4. Create the queue name.**

**File:** `apps/email-worker/src/queue.ts`

```ts
export const QUEUE_NAME = "emails";
```

**5. Move the work into a plain function.** It knows nothing about BullMQ, so it is easy to test.

**File:** `apps/email-worker/src/processor.ts`

```ts
export type EmailJobData = {
  to: string;
  subject: string;
};

export async function processEmail(data: EmailJobData): Promise<void> {
  if (!data.to.includes("@")) {
    throw new Error(`Invalid recipient: ${data.to}`);
  }

  console.log(`Sending "${data.subject}" to ${data.to}`);
}
```

**6. Replace `main.ts`.**

**File:** `apps/email-worker/src/main.ts`

```ts
import { Worker } from "bullmq";
import { getErrorMessage } from "@repo/shared";
import { loadEnv } from "./config/env.ts";
import { processEmail, type EmailJobData } from "./processor.ts";
import { QUEUE_NAME } from "./queue.ts";

const env = loadEnv();

const worker = new Worker<EmailJobData>(QUEUE_NAME, async (job) => processEmail(job.data), {
  connection: { host: env.REDIS_HOST, port: env.REDIS_PORT },
  concurrency: env.CONCURRENCY,
});

worker.on("completed", (job) => {
  console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(`Job ${job?.id} failed (attempt ${job?.attemptsMade}): ${getErrorMessage(error)}`);
});

// Without this listener, a Redis connection error would crash the process.
worker.on("error", (error) => {
  console.error(`Worker error: ${getErrorMessage(error)}`);
});

console.log("email-worker started, waiting for jobs");

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, finishing current jobs`);
  await worker.close();
  console.log("email-worker stopped");
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
```

**7. Add a demo producer and a test.**

**File:** `apps/email-worker/src/enqueue.ts`

```ts
import { Queue } from "bullmq";
import { loadEnv } from "./config/env.ts";
import type { EmailJobData } from "./processor.ts";
import { QUEUE_NAME } from "./queue.ts";

const env = loadEnv();
const to = process.argv[2] ?? "ana@example.com";

// Retry rules belong to whoever adds the job.
const queue = new Queue<EmailJobData>(QUEUE_NAME, {
  connection: { host: env.REDIS_HOST, port: env.REDIS_PORT },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  },
});

await queue.add("send-email", { to, subject: "Hello" });
await queue.close();

console.log(`Job added for ${to}`);
```

**File:** `apps/email-worker/tests/processor.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { processEmail } from "../src/processor.ts";

describe("processEmail", () => {
  it("accepts a valid address", async () => {
    await expect(processEmail({ to: "ana@example.com", subject: "Hi" })).resolves.toBeUndefined();
  });

  it("rejects an invalid address", async () => {
    await expect(processEmail({ to: "nope", subject: "Hi" })).rejects.toThrow("Invalid recipient");
  });
});
```

Add one line to the `scripts` block of `apps/email-worker/package.json` (mind the comma on the line before):

```json
"enqueue": "node --env-file=.env src/enqueue.ts"
```

In a real project the producer is usually another app (for example, an API), which depends on `bullmq`, uses the same queue name, and sets the same job options. Delete `enqueue.ts` once you have a real producer.

#### Run, test, stop

```bash
pnpm infra:up                                        # Redis must be running
pnpm --filter @app/email-worker test                 # no Redis needed
pnpm --filter @app/email-worker dev                  # terminal 1

pnpm --filter @app/email-worker enqueue              # terminal 2: a job that succeeds
pnpm --filter @app/email-worker enqueue bad-address  # terminal 2: a job that fails and retries
```

Expected in terminal 1: `Sending "Hello" to ana@example.com`, then `Job 1 completed`. For `bad-address`, you'll see `failed (attempt 1)`, then `(attempt 2)` about 1 second later, then `(attempt 3)` about 2 seconds after that. After the last attempt the job stays in BullMQ's failed list.

**Graceful shutdown:** on Ctrl+C or SIGTERM, `worker.close()` stops taking new jobs and waits for the running ones to finish. If the process is killed hard, BullMQ detects the stalled job and gives it to a worker again.

**Error handling and retries**

- Any error thrown by `processEmail` marks that attempt as failed. BullMQ retries it according to `attempts` and `backoff`.
- For errors that retrying cannot fix (bad input), throw `UnrecoverableError` from `bullmq` instead. The job fails at once with no retries.
- Make handlers **idempotent**: a job can run twice (a retry, or a crash after the work but before the "completed" mark), so running it twice must not send two emails or charge twice.

### Event-driven variant: Redis Pub/Sub

Use this only for **fire-and-forget** events. Pub/Sub keeps nothing: if the worker is down or the handler fails, the message is gone, and there are no retries. If that is not acceptable, use BullMQ.

```bash
pnpm new:app order-listener --type worker
pnpm --filter @app/order-listener add @repo/redis@workspace:*
rm apps/order-listener/src/worker.ts apps/order-listener/tests/worker.test.ts
```

**File:** `apps/order-listener/src/config/env.ts`

```ts
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  REDIS_URL: z.url().default("redis://localhost:6379"),
  CHANNEL: z.string().default("orders"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    console.error("Invalid environment variables:");
    console.error(z.prettifyError(result.error));
    process.exit(1);
  }

  return result.data;
}
```

`.env.example` and `.env`:

```text
NODE_ENV=development
REDIS_URL=redis://localhost:6379
CHANNEL=orders
```

**File:** `apps/order-listener/src/main.ts`

```ts
import { z } from "zod";
import { createRedisClient } from "@repo/redis";
import { getErrorMessage } from "@repo/shared";
import { loadEnv } from "./config/env.ts";

const orderSchema = z.object({ orderId: z.string() });

const env = loadEnv();

// A connection that subscribes cannot run normal commands, so it is used only for listening.
const subscriber = createRedisClient({ url: env.REDIS_URL });

subscriber.on("error", (error) => {
  console.error(`Redis error: ${getErrorMessage(error)}`);
});

async function handleMessage(message: string): Promise<void> {
  try {
    const order = orderSchema.parse(JSON.parse(message));
    console.log(`Processing order ${order.orderId}`);
  } catch (error) {
    // No retries exist in Pub/Sub, so a bad message is logged and skipped.
    console.error(`Message skipped: ${getErrorMessage(error)}`);
  }
}

subscriber.on("message", (_channel, message) => {
  void handleMessage(message);
});

await subscriber.connect();
await subscriber.subscribe(env.CHANNEL);
console.log(`order-listener subscribed to "${env.CHANNEL}"`);

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  await subscriber.quit();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
```

ioredis reconnects and subscribes again automatically after a Redis restart. Messages are handled concurrently, in the order they arrive.

Test it:

```bash
pnpm infra:up
pnpm --filter @app/order-listener dev
docker compose exec redis redis-cli publish orders '{"orderId":"42"}'
```

Expected: `Processing order 42`. Publishing `not json` prints `Message skipped`.

### RabbitMQ and Kafka

These are not installed. Both follow the same pattern as the BullMQ worker, because only the part that **receives** messages changes:

1. Keep `processor.ts`, `config/env.ts` and the tests.
2. Install the client library in that one app only (for example `amqplib` for RabbitMQ, or `kafkajs` for Kafka).
3. Add the connection variables to the Zod schema, `.env.example` and `.env`.
4. Rewrite `main.ts`: connect, subscribe, call `processEmail(data)` for each message, acknowledge it on success, and on shutdown stop consuming, wait for in-flight messages, then disconnect.
5. Put a shared connection factory in `packages/rabbitmq` (or `kafka`) with `pnpm new:package` only if two or more apps need it. It follows the rule of the other infrastructure packages: it takes configuration and never reads `process.env`.

Retries, dead-letter queues, and ordering are provided by the broker and configured in the broker, not in the starter.

## Development Guidelines

This section is for people working on the repository. AI assistants follow the shorter rules in `CLAUDE.md`.

The error classes, middleware and module layout shown below are conventions. The starter templates do not contain them yet. Create them in an app the first time you need them, and copy the shapes shown here.

### Coding philosophy

- Write code the next developer understands in one read.
- Pick the simplest solution that works. Add structure only when a real problem asks for it.
- Three similar lines are better than a premature abstraction.
- Make invalid states hard to represent: validate input early, use precise types.
- Fail loudly at startup (bad env) and clearly at runtime (clean errors). Never fail silently.
- Every change is verified: format, lint, typecheck, tests.

### Folder and file organization

An API app with several features:

```text
apps/orders-api/
├── src/
│   ├── config/env.ts
│   ├── errors/app-error.ts
│   ├── middleware/error-handler.ts
│   ├── modules/
│   │   └── orders/
│   │       ├── order.controller.ts
│   │       ├── order.service.ts
│   │       ├── order.repository.ts
│   │       ├── order.routes.ts
│   │       ├── order.schema.ts
│   │       └── order.types.ts
│   ├── app.ts
│   └── server.ts
└── tests/
    └── orders/
        ├── order.service.test.ts
        └── order.routes.test.ts
```

- Group code by feature (`modules/orders`), not by type. All order code stays together.
- A tiny API with two or three routes can stay flat. Do not create `modules/` until it helps.
- A worker uses `main.ts`, `worker.ts` and `config/env.ts`, plus a `jobs/` folder when it has several jobs. It has no controllers or routes.
- Tests mirror the `src` structure inside `tests/`.
- One main thing per file. If a file passes about 200 lines, check whether it does two jobs.

### Naming conventions

| What                   | Style                               | Example                            |
| ---------------------- | ----------------------------------- | ---------------------------------- |
| Files and folders      | `kebab-case` with role suffix       | `order.service.ts`, `order-items/` |
| Variables              | `camelCase`                         | `orderTotal`                       |
| Booleans               | `is`, `has`, `can` prefix           | `isPaid`, `hasAccess`              |
| Functions              | `camelCase`, start with a verb      | `getOrder`, `calculateTotal`       |
| Factory functions      | `create` prefix                     | `createOrderService`               |
| Constants              | `UPPER_SNAKE_CASE`                  | `MAX_RETRIES`                      |
| Classes                | `PascalCase`                        | `AppError`, `NotFoundError`        |
| Types                  | `PascalCase`, no `I` prefix         | `Order`, `CreateOrderInput`        |
| Union types            | `PascalCase` type, lowercase values | `"pending" \| "paid"`              |
| SQL tables and columns | `snake_case`, plural tables         | `order_items`, `customer_id`       |
| Mongo collections      | plural `camelCase`                  | `orderItems`                       |
| API routes             | plural kebab-case nouns             | `/orders/:id/items`                |
| JSON and query fields  | `camelCase`                         | `customerId`                       |
| Env variables          | `UPPER_SNAKE_CASE`, prefixed        | `REDIS_URL`                        |
| Apps and packages      | kebab-case with scope               | `@app/orders-api`, `@repo/redis`   |

Notes:

- Use constants only for values that never change. A normal `const` that holds a computed value is `camelCase`.
- Do not use `enum`. Node runs our TypeScript directly and `enum` needs a compiler step. Use union types:

```ts
export const ORDER_STATUSES = ["pending", "paid", "shipped"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
```

The array is useful at runtime too, for example `z.enum(ORDER_STATUSES)`.

### SOLID in practice

SOLID is a set of tools. Use one when it fixes a real problem.

**Single responsibility.** A function or file has one reason to change. Split a handler that validates, calculates and writes to the database:

```ts
// Before: one function doing everything
async function createOrder(req: Request, res: Response) {
  // validate, calculate total, run SQL, send response
}

// After: each part has one job
// controller: read request, call service, send response
// service: calculate total, apply rules
// repository: run SQL
```

**Open/closed.** Add behavior by adding code, not by editing a growing `if/else`. Use a lookup object:

```ts
type NotificationChannel = "email" | "sms";

const senders: Record<NotificationChannel, (message: string) => Promise<void>> = {
  email: sendEmail,
  sms: sendSms,
};

export async function notify(channel: NotificationChannel, message: string): Promise<void> {
  await senders[channel](message);
}
```

Adding `"push"` means adding one entry. TypeScript reports an error until you do.

**Liskov substitution.** A replacement must behave like the original. If the real repository returns `null` for a missing order, the in-memory fake used in tests must also return `null`, not throw.

**Interface segregation.** Depend on the small type you need:

```ts
type OrderReader = {
  findById(id: string): Promise<Order | null>;
};

export function createOrderReport(orders: OrderReader) {
  // can only read orders, so it cannot accidentally delete them
}
```

**Dependency inversion.** Business code receives its dependencies as arguments instead of creating them:

```ts
// Good: easy to test, easy to swap
export function createOrderService(orderRepository: OrderRepository) { ... }

// Avoid: the service creates its own database connection
export function createOrderService() {
  const pool = new Pool({ ... });
}
```

Do not create an interface for a class that has one implementation and no tests that need a fake. Add it when the need appears.

### TypeScript standards

- Strict mode is on. Do not turn rules off to make an error go away.
- Never use `any`. Use `unknown` and narrow it.
- Avoid `as` and `!`. If you need them, the data is probably not validated. Parse it with Zod.
- Use `import type` for type-only imports. Import local files with `.ts`.
- Write return types on exported functions. Let TypeScript infer local variables.
- Use `type` by default. Use `interface` only if you need declaration merging (rare).
- No `enum`, `namespace` or constructor parameter properties (`constructor(private x: string)`). Node cannot run them directly.
- Keep generics to a minimum. If a type needs a long explanation, simplify it.

Handling `unknown` safely:

```ts
import { getErrorMessage } from "@repo/shared";

try {
  await sendEmail(order);
} catch (error) {
  // error is unknown, never assume it is an Error
  console.error("Failed to send email", { orderId: order.id, error: getErrorMessage(error) });
  throw error;
}
```

### Express standards

- `app.ts` builds the app and `server.ts` starts it. Tests import `app.ts`.
- Middleware order in `app.ts`: body parser, routes, 404 handler, error handler last.
- Set a body size limit: `express.json({ limit: "100kb" })`.
- One router per module. A routes file only maps paths to controller functions.
- Express 5 passes errors from async handlers to the error middleware. Do not add try/catch only to call `next(error)`.
- Keep handlers thin. If a handler has business rules, move them to a service.

```ts
// order.routes.ts
import { Router } from "express";
import type { OrderController } from "./order.controller.ts";

export function createOrderRoutes(controller: OrderController): Router {
  const router = Router();

  router.get("/orders/:id", controller.getOrder);
  router.post("/orders", controller.createOrder);

  return router;
}
```

Authentication and authorization:

- **Authentication** answers "who is calling?". A middleware verifies the token and puts the user on the request.
- **Authorization** answers "may they do this?". Check it in a route middleware (role) or in the service (ownership, such as "is this their order?").
- Never trust a role or user id sent in the request body.

### Controllers, services and repositories

| Layer      | Does                                                                 | Never does                       |
| ---------- | -------------------------------------------------------------------- | -------------------------------- |
| Controller | Reads and validates the request, calls a service, sends the response | Business rules, database queries |
| Service    | Business rules, coordinates repositories                             | Uses `req` or `res`, writes SQL  |
| Repository | Database queries, maps rows to domain types                          | Business rules, HTTP             |

Not every app needs all three. A small app can use controllers and one service file. A worker has services and repositories but no controllers.

Types:

```ts
// order.types.ts
import type { OrderStatus } from "./order.schema.ts";

export type Order = {
  id: string;
  customerId: string;
  status: OrderStatus;
};
```

Repository:

```ts
// order.repository.ts
import type { Pool } from "pg";
import type { Order } from "./order.types.ts";

export type OrderRepository = {
  findById(id: string): Promise<Order | null>;
};

type OrderRow = {
  id: string;
  customer_id: string;
  status: Order["status"];
};

export function createOrderRepository(pool: Pool): OrderRepository {
  return {
    async findById(id) {
      const result = await pool.query<OrderRow>(
        "SELECT id, customer_id, status FROM orders WHERE id = $1",
        [id],
      );

      const row = result.rows[0];
      if (!row) {
        return null;
      }

      return { id: row.id, customerId: row.customer_id, status: row.status };
    },
  };
}
```

Service:

```ts
// order.service.ts
import { NotFoundError } from "../../errors/app-error.ts";
import type { OrderRepository } from "./order.repository.ts";
import type { Order } from "./order.types.ts";

export function createOrderService(orderRepository: OrderRepository) {
  return {
    async getOrder(id: string): Promise<Order> {
      const order = await orderRepository.findById(id);

      if (!order) {
        throw new NotFoundError(`Order ${id} not found`);
      }

      return order;
    },
  };
}

export type OrderService = ReturnType<typeof createOrderService>;
```

Controller:

```ts
// order.controller.ts
import type { Request, Response } from "express";
import { orderParamsSchema } from "./order.schema.ts";
import type { OrderService } from "./order.service.ts";

export function createOrderController(orderService: OrderService) {
  return {
    async getOrder(req: Request, res: Response): Promise<void> {
      const { id } = orderParamsSchema.parse(req.params);
      const order = await orderService.getOrder(id);

      res.json({ data: order });
    },
  };
}

export type OrderController = ReturnType<typeof createOrderController>;
```

Wire everything once at startup (in `server.ts`), then pass the routes to `createApp`:

```ts
const orderRepository = createOrderRepository(pool);
const orderService = createOrderService(orderRepository);
const orderController = createOrderController(orderService);
const orderRoutes = createOrderRoutes(orderController);
```

### Error handling conventions

Two kinds of errors:

- **Operational errors** are expected: not found, invalid input, conflict. Throw an `AppError` subclass. The client gets a clear message.
- **Unexpected errors** are bugs or outages. Log the full error once. The client gets a generic 500.

```ts
// errors/app-error.ts
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(409, "CONFLICT", message);
  }
}
```

One central error middleware, registered last:

```ts
// middleware/error-handler.ts
import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors/app-error.ts";

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
    return;
  }

  console.error("Unexpected error", error);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
};
```

Rules:

- Never swallow errors. An empty `catch {}` is a bug.
- Catch an error only to handle it, add context, or clean up. Then handle it or rethrow it.
- Controllers do not build error responses. They throw and let the middleware answer.
- Never send stack traces, SQL or internal messages to clients.
- Workers catch errors per task, log them, and keep the loop running.
- Do not silence `unhandledRejection`. Let the process crash and let Docker restart it.

### Validation conventions

- Validate at the edge, with Zod, before data reaches a service.
- Put schemas in `<name>.schema.ts` and derive types from them:

```ts
// order.schema.ts
import { z } from "zod";

export const ORDER_STATUSES = ["pending", "paid", "shipped"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const orderParamsSchema = z.object({
  id: z.string().min(1),
});

export const createOrderSchema = z.object({
  customerId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
```

- Query and route params are strings. Use `z.coerce` for numbers.
- Call `.parse()` in the controller. A failure throws a `ZodError`, and the error middleware turns it into a 400.
- Services trust data that was already validated. They do not validate again.
- Environment variables follow the same rule in `config/env.ts`.

### Database interaction guidelines

- Only repositories run queries. Infrastructure packages (`@repo/postgres`, `@repo/mongodb`) only create clients.
- Always use parameters, never string building:

```ts
// Good
await pool.query("SELECT id FROM orders WHERE customer_id = $1", [customerId]);

// Never
await pool.query(`SELECT id FROM orders WHERE customer_id = '${customerId}'`);
```

- MongoDB injection: do not pass request data straight into a filter. A body like `{ "email": { "$ne": null } }` matches every user. Validate with Zod so the value must be a string:

```ts
const { email } = loginSchema.parse(req.body); // email is a string
await users.findOne({ email });
```

- Select the columns you need. Avoid `SELECT *`.
- Convert database rows (`customer_id`) to domain types (`customerId`) inside the repository. Services never see raw rows.
- Writes that must succeed together use a transaction, started inside a repository method.
- The app opens and closes connections in `server.ts` (see Example 4).

### Logging conventions

- Levels: `error` for failures that need attention, `warn` for recoverable problems, `info` for important events (startup, shutdown).
- Write a short message and put details in an object:

```ts
console.error("Failed to create order", { customerId, error: getErrorMessage(error) });
```

- Log an error once, in the error middleware or at the top of a worker task. Do not log and rethrow at every layer.
- Never log passwords, tokens, secrets, personal data, or full request bodies.
- Operational errors (404, 409) are normal events. Do not log them as errors.
- When an app needs structured JSON logs, create a package with `pnpm new:package logger`, built on `pino`. The app passes it the log level from its own env.

### API response conventions

Success:

```json
{ "data": { "id": "order-1", "customerId": "customer-1", "status": "pending" } }
```

List with paging:

```json
{ "data": [], "meta": { "page": 1, "pageSize": 20, "total": 0 } }
```

Error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "path": "customerId", "message": "Too small" }]
  }
}
```

| Status | When                              |
| ------ | --------------------------------- |
| 200    | Successful read or update         |
| 201    | Created, with the new resource    |
| 204    | Success with no body (delete)     |
| 400    | Invalid input                     |
| 401    | Not authenticated                 |
| 403    | Authenticated but not allowed     |
| 404    | Not found                         |
| 409    | Conflict (duplicate, wrong state) |
| 500    | Unexpected error                  |

- JSON fields are `camelCase`. Dates are ISO 8601 strings. Ids are strings.
- `/health` is the one route that may return a different shape (`{ "status": "ok" }`).
- Security basics for internet-facing APIs: add `helmet` for secure headers, set an explicit CORS origin list, rate-limit login routes, and hash passwords with argon2 or bcrypt.

### Testing standards

- Tools: Vitest for everything, Supertest for HTTP.
- Test file location: `tests/<module>/<name>.test.ts`.
- Test names describe behavior, not implementation: `it("throws NotFoundError when the order does not exist")`.
- Structure each test as arrange, act, assert.

Unit test (service with a fake repository):

```ts
import { describe, expect, it } from "vitest";
import { NotFoundError } from "../../src/errors/app-error.ts";
import { createOrderService } from "../../src/modules/orders/order.service.ts";
import type { OrderRepository } from "../../src/modules/orders/order.repository.ts";
import type { Order } from "../../src/modules/orders/order.types.ts";

function buildOrder(overrides: Partial<Order> = {}): Order {
  return { id: "order-1", customerId: "customer-1", status: "pending", ...overrides };
}

describe("OrderService.getOrder", () => {
  it("returns the order when it exists", async () => {
    const repository: OrderRepository = { findById: async () => buildOrder() };
    const service = createOrderService(repository);

    const order = await service.getOrder("order-1");

    expect(order.id).toBe("order-1");
  });

  it("throws NotFoundError when the order does not exist", async () => {
    const repository: OrderRepository = { findById: async () => null };
    const service = createOrderService(repository);

    await expect(service.getOrder("missing")).rejects.toThrow(NotFoundError);
  });
});
```

Test types:

- **Unit tests:** services and helper functions, with fake repositories. Fast, no database.
- **Integration tests:** repositories against a real database from `pnpm infra:up`. Use a separate database (for example `app_test`) and clean the tables between tests.
- **API tests:** Supertest on `createApp()`. Check status codes and response shape. No real port.

Rules:

- Mock only boundaries: repositories, external HTTP calls, clocks. Never mock the code under test.
- Build test data with small factory functions like `buildOrder()`.
- Tests must not depend on each other or on run order.
- Every bug fix gets a test that fails without the fix.

### Dependency management rules

- Each app and package owns its dependencies. The root `package.json` holds tooling only: `pnpm add -D -w <tool>`.
- Add dependencies with a filter. Never run a bare `pnpm add <name>` at the root for app code.
- Use workspace links for local packages: `pnpm --filter @app/orders-api add @repo/redis@workspace:*`.
- Apps never import other apps. Packages never import apps.
- Import packages by name (`@repo/shared`). Never import across folders with relative paths like `../../packages/shared`.
- Keep `@repo/shared` small and free of heavy dependencies. Infrastructure packages do not depend on each other.
- Before adding a dependency, check whether Node or an existing dependency already does the job. Prefer well-maintained packages.
- Commit `pnpm-lock.yaml`. Docker builds use `--frozen-lockfile`.
- Run `pnpm audit` now and then, and when you change dependencies.

### Git and code quality practices

Before every commit, run from the root:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

- Fix formatting with `pnpm format`.
- Commit small, focused changes. One reason per commit.
- Use conventional commit prefixes:

```text
feat: add order lookup endpoint
fix: return 404 when order is missing
refactor: move order queries into repository
test: cover order service not-found case
docs: update development guidelines
chore: add redis package
```

- Branch names: `feature/order-lookup`, `fix/order-404`.
- Never commit `.env` files. Commit `.env.example` only, with placeholders.
- Update this README when you change a command, a convention, or the project structure.
- Review your own diff before asking for review. Remove debug logs, dead code and unfinished TODOs.
