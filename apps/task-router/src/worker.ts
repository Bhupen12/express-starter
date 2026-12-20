import { setTimeout as delay } from "node:timers/promises";

type WorkerOptions = {
  intervalMs: number;
  signal: AbortSignal;
  handleTask: () => Promise<void>;
  onError: (error: unknown) => void;
};

export async function runWorker(options: WorkerOptions): Promise<void> {
  const { intervalMs, signal, handleTask, onError } = options;

  while (!signal.aborted) {
    try {
      await handleTask();
    } catch (error) {
      onError(error);
    }

    // Wait for the next round. Aborting the signal ends the wait immediately.
    await delay(intervalMs, undefined, { signal }).catch(() => undefined);
  }
}
