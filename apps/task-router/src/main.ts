import { getErrorMessage } from "@repo/shared";
import { loadEnv } from "./config/env.ts";
import { runWorker } from "./worker.ts";

const env = loadEnv();
const controller = new AbortController();

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  controller.abort();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

console.log("task-router started");

await runWorker({
  intervalMs: env.POLL_INTERVAL_MS,
  signal: controller.signal,
  handleTask: async () => {
    console.log("Checking for tasks...");
  },
  onError: (error) => {
    console.error(`Task failed: ${getErrorMessage(error)}`);
  },
});

console.log("task-router stopped");
