import { describe, expect, it } from "vitest";
import { HTTPError } from "../../src/errors";
import {
  assertCredits,
  assertRateLimit,
  PLAN_CREDITS,
} from "../../src/core/usage";
import type { AppEnv } from "../../src/config";

function mockEnv(used: number): AppEnv {
  return {
    CORS_ORIGINS: "",
    DB: {
      prepare: () => ({
        bind: () => ({
          first: async () => ({ used }),
          run: async () => ({ success: true }),
          all: async () => ({ results: [] }),
        }),
      }),
    },
  } as unknown as AppEnv;
}

describe("assertCredits", () => {
  it("allows when under plan", async () => {
    await expect(assertCredits(mockEnv(10), "key", 1)).resolves.toBeUndefined();
  });

  it("rejects when over plan", async () => {
    await expect(assertCredits(mockEnv(PLAN_CREDITS), "key", 1)).rejects.toBeInstanceOf(HTTPError);
  });
});

describe("assertRateLimit", () => {
  it("fails closed when CACHE throws", async () => {
    const env = {
      CACHE: {
        get: async () => {
          throw new Error("kv down");
        },
        put: async () => undefined,
      },
    } as unknown as AppEnv;
    await expect(assertRateLimit(env, "key")).rejects.toBeInstanceOf(HTTPError);
    await expect(assertRateLimit(env, "key")).rejects.toMatchObject({
      status: 503,
      message: "rate limiter unavailable",
    });
  });
});
