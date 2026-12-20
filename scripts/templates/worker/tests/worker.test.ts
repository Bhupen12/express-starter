import { describe, expect, it } from "vitest";
import { runWorker } from "../src/worker.ts";

describe("runWorker", () => {
  it("runs tasks until the signal is aborted", async () => {
    const controller = new AbortController();
    let calls = 0;

    await runWorker({
      intervalMs: 5,
      signal: controller.signal,
      handleTask: async () => {
        calls++;
        if (calls === 3) controller.abort();
      },
      onError: () => {},
    });

    expect(calls).toBe(3);
  });

  it("keeps running after a task fails", async () => {
    const controller = new AbortController();
    const errors: unknown[] = [];
    let calls = 0;

    await runWorker({
      intervalMs: 5,
      signal: controller.signal,
      handleTask: async () => {
        calls++;
        if (calls === 2) controller.abort();
        throw new Error("boom");
      },
      onError: (error) => errors.push(error),
    });

    expect(calls).toBe(2);
    expect(errors).toHaveLength(2);
  });
});
