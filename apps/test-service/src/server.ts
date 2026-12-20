import { getErrorMessage } from "@repo/shared";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

const env = loadEnv();
const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`delivery-service listening on port ${env.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);

  server.close((error) => {
    if (error) {
      console.error(getErrorMessage(error));
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
