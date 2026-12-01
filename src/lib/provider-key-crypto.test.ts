import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import {
  decryptProviderKey,
  encryptProviderKey,
  lastFour,
  readEncryptionKey,
} from "./provider-key-crypto.ts";
import {
  KeyTestError,
  redactSecret,
  testProviderKey,
} from "./provider-key-test.ts";
import { formatDebug, toAppError } from "./errors.ts";

const key = randomBytes(32);
const SECRET = "gsk_SENTINEL_0123456789abcdef";
const binding = { userId: "user-1", provider: "groq" };

describe("encryption", () => {
  it("round-trips", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    assert.ok(stored.startsWith("v1:"));
    assert.equal(decryptProviderKey(stored, binding, key), SECRET);
  });

  it("never stores the plaintext", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    assert.ok(!stored.includes(SECRET));
  });

  it("uses a fresh nonce each time", () => {
    assert.notEqual(
      encryptProviderKey(SECRET, binding, key),
      encryptProviderKey(SECRET, binding, key),
    );
  });

  it("detects tampering", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    const parts = stored.split(":");
    parts[3] = Buffer.from("tampered").toString("base64url");
    assert.throws(
      () => decryptProviderKey(parts.join(":"), binding, key),
      /Couldn't decrypt/,
    );
  });

  it("fails with the wrong encryption key", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    assert.throws(
      () => decryptProviderKey(stored, binding, randomBytes(32)),
      /Couldn't decrypt/,
    );
  });

  it("won't decrypt for another user or provider", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    assert.throws(() =>
      decryptProviderKey(stored, { ...binding, userId: "user-2" }, key),
    );
    assert.throws(() =>
      decryptProviderKey(stored, { ...binding, provider: "google" }, key),
    );
  });

  it("decrypt errors never include the secret or the ciphertext", () => {
    const stored = encryptProviderKey(SECRET, binding, key);
    try {
      decryptProviderKey(stored, { ...binding, userId: "other" }, key);
      assert.fail("should throw");
    } catch (err) {
      const text = JSON.stringify(formatDebug(toAppError("test", err)));
      assert.ok(!text.includes(SECRET));
      assert.ok(!text.includes(stored.split(":")[3]));
    }
  });

  it("rejects an unknown stored format", () => {
    assert.throws(
      () => decryptProviderKey("v9:a:b:c", binding, key),
      /unknown format/,
    );
  });
});

describe("lastFour", () => {
  it("returns only the last four characters", () => {
    assert.equal(lastFour(SECRET), "cdef");
  });
});

describe("readEncryptionKey", () => {
  it("names the variable when it is missing", () => {
    assert.throws(
      () => readEncryptionKey(undefined),
      /PROVIDER_KEY_ENCRYPTION_KEY/,
    );
  });
  it("names the variable when it is the wrong length", () => {
    assert.throws(
      () => readEncryptionKey(Buffer.from("short").toString("base64")),
      /PROVIDER_KEY_ENCRYPTION_KEY must be 32 bytes/,
    );
  });
  it("accepts 32 bytes of base64", () => {
    assert.equal(readEncryptionKey(key.toString("base64")).length, 32);
  });
});

describe("key test", () => {
  const respond = (status: number, headers: Record<string, string> = {}) =>
    (async () => new Response(null, { status, headers })) as typeof fetch;

  it("passes on a 200", async () => {
    await testProviderKey("groq", SECRET, respond(200));
  });

  it("sends the key in a header, never in the URL", async () => {
    let seenUrl = "";
    let seenAuth = "";
    await testProviderKey("google", SECRET, (async (
      url: string,
      init?: RequestInit,
    ) => {
      seenUrl = url;
      seenAuth = (init?.headers as Record<string, string>)["x-goog-api-key"];
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch);
    assert.ok(!seenUrl.includes(SECRET));
    assert.equal(seenAuth, SECRET);
  });

  it("classifies 401 and 403 as an invalid key", async () => {
    for (const status of [401, 403]) {
      await assert.rejects(
        testProviderKey("groq", SECRET, respond(status)),
        (err: KeyTestError) =>
          err.code === "invalid_key" && /Groq/.test(err.message),
      );
    }
  });

  it("classifies 429 as rate limited, with the retry time", async () => {
    await assert.rejects(
      testProviderKey("mistral", SECRET, respond(429, { "retry-after": "30" })),
      (err: KeyTestError) =>
        err.code === "rate_limited" && err.retryAfterSec === 30,
    );
  });

  it("classifies a network failure as unreachable and scrubs the key", async () => {
    const failing = (async () => {
      throw new TypeError(`fetch failed for https://x/?key=${SECRET}`);
    }) as typeof fetch;
    await assert.rejects(
      testProviderKey("cerebras", SECRET, failing),
      (err: KeyTestError) => {
        assert.equal(err.code, "provider_unreachable");
        assert.ok(!err.message.includes(SECRET));
        return true;
      },
    );
  });

  it("classifies other statuses as a provider error", async () => {
    await assert.rejects(
      testProviderKey("openrouter", SECRET, respond(500)),
      (err: KeyTestError) => err.code === "provider_error",
    );
  });
});

describe("no leaks", () => {
  it("no failure path puts the key in an AppError or its Debug info", async () => {
    const fetches = [
      (async () => new Response(null, { status: 401 })) as typeof fetch,
      (async () => new Response(null, { status: 429 })) as typeof fetch,
      (async () => {
        throw new Error(`boom ${SECRET}`);
      }) as typeof fetch,
    ];
    for (const f of fetches) {
      try {
        await testProviderKey("groq", SECRET, f);
        assert.fail("should throw");
      } catch (err) {
        const app = toAppError("server.saveProviderKey", err);
        const everything =
          JSON.stringify(app) + formatDebug(app, { "chat id": "c1" });
        assert.ok(!everything.includes(SECRET), everything);
      }
    }
  });

  it("redactSecret removes every occurrence", () => {
    assert.equal(
      redactSecret(`a ${SECRET} b ${SECRET}`, SECRET),
      "a [redacted] b [redacted]",
    );
    assert.equal(redactSecret("nothing here", ""), "nothing here");
  });
});
