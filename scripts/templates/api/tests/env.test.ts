import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/config/env.ts";

describe("loadEnv", () => {
  it("uses defaults when nothing is set", () => {
    const env = loadEnv({});

    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe("development");
  });

  it("converts PORT to a number", () => {
    expect(loadEnv({ PORT: "4000" }).PORT).toBe(4000);
  });
});
