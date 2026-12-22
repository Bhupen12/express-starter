# CLAUDE.md

Rules for AI coding assistants working in this repository.
Explanations and examples live in `README.md`, section "Development Guidelines". Read it before writing feature code.

## Project overview

Node.js 24 + Express + TypeScript monorepo, managed with pnpm workspaces.
No Turborepo, no bundler, no `tsx`. Do not add them.

- `apps/*`: deployable apps (`@app/<name>`). An API (Express) or a worker (plain Node.js).
- `packages/*`: reusable packages (`@repo/<name>`): `shared`, `redis`, `postgres`, `mongodb`, ...
- `scripts/`: scaffolding scripts (`new:app`, `new:package`) and their templates.
- `docker/`: one reusable `Dockerfile.app`.

Stack: ESM, strict TypeScript, Zod, Vitest, Supertest, ESLint (flat config), Prettier, Docker Compose.
The developer works on Windows. Smart App Control blocks unsigned native executables, so ask before adding any tool that ships a native binary.

## Commands (run from the repo root)

- `pnpm dev`, `pnpm build`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm clean`
- One app: `pnpm --filter @app/<name> dev|test|build`
- Create things with `pnpm new:app <name> --type api|worker` and `pnpm new:package <name>`. Never hand-copy folders. If a convention changes, update `scripts/templates/` too.
- Add or remove dependencies with `pnpm --filter <package> add|remove <dependency>`.

## Monorepo boundaries

- Every app and package owns its dependencies. Never install app dependencies at the root. The root holds tooling only (`pnpm add -D -w`).
- Apps never import other apps. Packages never import apps.
- Import packages by name (`@repo/shared`), never by relative path across package folders.
- Use `@repo/<name>@workspace:*` for local packages.
- Packages receive configuration as arguments. They never read `process.env` and never connect on their own.
- The app owns connection lifecycle: create the client, connect, and close it on SIGINT/SIGTERM.
- Each app validates its own environment with Zod in `src/config/env.ts`. `process.env` is read only there.
- Architecture depends on the app. API apps split `app.ts` (builds the app) from `server.ts` (starts it). Workers use no Express. Do not add controller/service/repository layers to a small app that does not need them.

## Code quality

- Simple and readable beats clever. No over-engineering, no speculative abstractions.
- Small functions that do one thing. Early returns instead of deep nesting.
- Comments explain why, never what. No commented-out code.
- No unfinished TODOs, placeholder implementations or dead code.
- Prefer plain functions and factory functions. Use a class only when it holds state or extends `Error`.

## Naming

- Files and folders: `kebab-case`. Role suffixes: `order.service.ts`, `order.controller.ts`, `order.repository.ts`, `order.routes.ts`, `order.schema.ts`, `order.test.ts`.
- Variables and functions: `camelCase`. Functions are verbs (`getOrder`). Booleans start with `is`, `has`, `can`.
- Constants: `UPPER_SNAKE_CASE` only for fixed module-level values (`MAX_RETRIES`).
- Classes, types, interfaces: `PascalCase`. No `I` prefix. Use `type` by default.
- No `enum`. Use string union types (`type OrderStatus = "pending" | "paid"`).
- SQL tables and columns: `snake_case`, plural tables (`order_items`). Mongo collections: plural `camelCase`. TypeScript types are singular (`Order`).
- Routes: plural, kebab-case nouns (`/orders`, `/orders/:id/items`). Actions are `POST /orders/:id/cancel`.
- Env variables: `UPPER_SNAKE_CASE` with a clear prefix (`REDIS_URL`, `DATABASE_URL`).
- Packages: `@app/<kebab-name>`, `@repo/<kebab-name>`. The folder name matches the name after the slash.

## TypeScript

- Strict mode is on. Never use `any`. Use `unknown` and narrow it (`getErrorMessage` from `@repo/shared` for caught errors).
- Avoid `as` and `!`. Validate with Zod instead.
- Import local files with the real extension: `./app.ts`. Use `import type` for type-only imports.
- Node runs TypeScript directly, so use erasable syntax only: no `enum`, no `namespace`, no constructor parameter properties.
- Explicit return types on exported functions. Keep types plain. No clever generics or conditional types.

## Express

- Routes map a path to a controller. Controllers handle HTTP only: read the request, call a service, send the response. Services hold business logic and never touch `req` or `res`. Repositories hold all database queries.
- Wire dependencies by passing them as function arguments.
- Middleware order in `app.ts`: body parser, routes, 404 handler, error handler last.
- Validate `body`, `params` and `query` with Zod at the edge, in `*.schema.ts`.
- Success responses: `{ "data": ... }`. Error responses: `{ "error": { "code", "message", "details"? } }`. Exception: `/health`.
- Status codes: 200, 201 (create), 204 (no body), 400, 401, 403, 404, 409, 500.
- Express 5 forwards errors from async handlers. Do not wrap handlers in try/catch just to call `next(error)`.
- Authentication proves who the caller is (middleware). Authorization checks what they may do (service or route-level check). Never trust client-sent roles or user ids.

## Error handling

- Throw `AppError` subclasses (`NotFoundError`, `ConflictError`, ...) for expected failures (operational errors).
- Anything else is a bug: log the full error once, respond with a generic 500.
- One central error middleware turns errors into responses. Do not build responses for errors inside controllers.
- Never swallow errors: no empty `catch`. Catch only to handle, add context, or rethrow.
- Workers catch errors per task, log them, and keep running.
- Never return stack traces or internal details to clients.

## Database

- Queries live only in repositories (or in the infrastructure package for client creation). Never in controllers or services.
- Always use parameterized queries. Never build SQL with string concatenation or template values.
- Never pass `req.body` or `req.query` straight into a Mongo filter. Validate it with Zod first.
- Select explicit columns. No `SELECT *`. Map database rows to domain types inside the repository.
- Multi-step writes that must succeed together use a transaction.

## Testing

- Vitest. Tests live in the app's `tests/` folder and end in `.test.ts`.
- Unit test services with fake repositories. Integration test repositories against a real test database. Test APIs with Supertest on `createApp()` (no real port).
- Test names describe behavior: `it("throws NotFoundError when the order does not exist")`.
- Mock only boundaries (repositories, external HTTP). Never mock the code under test.
- Build test data with small factory functions. Tests must not depend on each other.
- Every bug fix gets a regression test.

## Security

- Validate all external input. Parse environment variables with Zod. Fail at startup if invalid.
- Never hardcode or log secrets, tokens, passwords or full request bodies. `.env` is never committed. `.env.example` holds placeholders only.
- Internet-facing APIs use `helmet`, an explicit CORS origin list, and a body size limit.
- Hash passwords with argon2 or bcrypt. Never write your own crypto.
- Add new dependencies only with a clear reason. Prefer Node built-ins. Run `pnpm audit` when changing dependencies.

## SOLID (apply with judgment)

- Single responsibility: split a file or function when it has two reasons to change.
- Open/closed: when a growing `if/else` or `switch` picks behavior by type, use a lookup object instead.
- Liskov: any fake or alternative implementation must behave like the real one (same return shape, same errors).
- Interface segregation: depend on the small type you actually use, not a large one.
- Dependency inversion: services receive repositories and clients as arguments instead of creating them.
- Do not add interfaces, factories or patterns "for the future". Stop when the code is clear.

## Working rules for AI assistants

1. Read the existing code before changing anything. Follow the patterns already there.
2. Do not rewrite working code unless asked. Keep changes focused.
3. Do not add a dependency without a good reason. Say why when you add one.
4. Search for existing helpers (especially `@repo/shared`) before writing new ones.
5. Explain important architectural decisions briefly when making them.
6. After changes, run what is relevant: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`. Report the real result.
7. Never claim something works without verifying it. If you cannot run a command, say so.
8. Update `README.md` (and `scripts/templates/` if relevant) when a convention or command changes.
9. Do not create files that were not requested.
