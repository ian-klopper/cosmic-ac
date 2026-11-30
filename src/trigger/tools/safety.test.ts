import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertPublicUrl,
  isPrivateIp,
  parseIPv6,
  readCapped,
  ToolError,
  truncate,
  type LookupFn,
} from "./safety.ts";

const publicDns: LookupFn = async () => [
  { address: "93.184.216.34", family: 4 },
];
const dnsTo =
  (...addresses: string[]): LookupFn =>
  async () =>
    addresses.map((address) => ({
      address,
      family: address.includes(":") ? 6 : 4,
    }));

async function rejects(
  url: string,
  lookup: LookupFn = publicDns,
  code = "url_not_allowed",
) {
  await assert.rejects(
    () => assertPublicUrl(url, lookup),
    (err: unknown) => err instanceof ToolError && err.code === code,
    `expected ${url} to be rejected with ${code}`,
  );
}

describe("assertPublicUrl", () => {
  it("allows ordinary public URLs", async () => {
    const url = await assertPublicUrl("https://example.com/a?b=1", publicDns);
    assert.equal(url.hostname, "example.com");
    await assertPublicUrl("http://93.184.216.34/");
    await assertPublicUrl("http://[2606:2800:220:1:248:1893:25c8:1946]/");
  });

  it("rejects the cases from the issue", async () => {
    await rejects("http://localhost");
    await rejects("http://localhost:3000/admin");
    await rejects("http://169.254.169.254/latest/meta-data/");
    await rejects("http://10.0.0.1");
    await rejects("file:///etc/passwd");
    await rejects("https://user:pass@example.com/");
    await rejects("https://user@example.com/");
  });

  it("rejects other schemes and junk", async () => {
    await rejects("ftp://example.com/x");
    await rejects("javascript:alert(1)");
    await rejects("gopher://example.com");
    await rejects("not a url", publicDns, "invalid_url");
  });

  it("rejects internal host names", async () => {
    await rejects("http://metadata.google.internal/computeMetadata/v1/");
    await rejects("http://foo.localhost/");
    await rejects("http://printer.local/");
    await rejects("http://LOCALHOST./");
  });

  it("rejects IP literals in every spelling the URL parser normalises", async () => {
    await rejects("http://127.0.0.1/");
    await rejects("http://127.1/");
    await rejects("http://2130706433/");
    await rejects("http://0x7f000001/");
    await rejects("http://0177.0.0.1/");
    await rejects("http://0.0.0.0/");
    await rejects("http://192.168.1.1/");
    await rejects("http://172.16.5.4/");
    await rejects("http://100.64.0.1/");
    await rejects("http://[::1]/");
    await rejects("http://[::]/");
    await rejects("http://[fe80::1]/");
    await rejects("http://[fd00::1]/");
  });

  it("rejects IPv4-mapped IPv6, dotted and hex", async () => {
    await rejects("http://[::ffff:127.0.0.1]/");
    await rejects("http://[::ffff:7f00:1]/");
    await rejects("http://[::ffff:169.254.169.254]/");
    await rejects("http://[::ffff:a00:1]/");
    await rejects("http://[0:0:0:0:0:ffff:192.168.0.1]/");
    await rejects("http://[64:ff9b::a00:1]/");
    await rejects("http://[2002:7f00:1::]/");
  });

  it("allows IPv4-mapped IPv6 of a public address", async () => {
    await assertPublicUrl("http://[::ffff:5db8:d822]/");
  });

  it("rejects a name that resolves to a private address, or to a mix", async () => {
    await rejects("https://evil.example/", dnsTo("10.0.0.5"));
    await rejects("https://evil.example/", dnsTo("93.184.216.34", "127.0.0.1"));
    await rejects("https://evil.example/", dnsTo("::1"));
    await rejects("https://evil.example/", dnsTo("::ffff:169.254.169.254"));
  });

  it("reports DNS failures with their own code", async () => {
    await rejects(
      "https://nope.example/",
      async () => {
        throw new Error("ENOTFOUND");
      },
      "dns_failed",
    );
    await rejects("https://nope.example/", async () => [], "dns_failed");
  });
});

describe("isPrivateIp", () => {
  it("classifies edge addresses", () => {
    for (const ip of [
      "0.0.0.0",
      "10.255.255.255",
      "100.127.255.255",
      "127.0.0.1",
      "169.254.0.1",
      "172.31.255.255",
      "192.168.0.1",
      "198.19.255.255",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "fc00::",
      "fe80::1%eth0",
      "ff02::1",
      "2001:db8::1",
    ]) {
      assert.ok(isPrivateIp(ip), `${ip} should be private`);
    }
    for (const ip of [
      "1.1.1.1",
      "8.8.8.8",
      "93.184.216.34",
      "100.63.255.255",
      "100.128.0.0",
      "172.15.0.1",
      "172.32.0.1",
      "169.253.0.1",
      "198.17.0.1",
      "223.255.255.255",
      "2606:4700:4700::1111",
      "2a00:1450:4009:81f::200e",
    ]) {
      assert.ok(!isPrivateIp(ip), `${ip} should be public`);
    }
  });

  it("treats garbage as private", () => {
    assert.ok(isPrivateIp("not-an-ip"));
    assert.ok(isPrivateIp(""));
  });
});

describe("parseIPv6", () => {
  it("expands compressed and embedded forms", () => {
    assert.deepEqual(parseIPv6("::1"), [0, 0, 0, 0, 0, 0, 0, 1]);
    assert.deepEqual(parseIPv6("::"), [0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(parseIPv6("1::"), [1, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(
      parseIPv6("::ffff:1.2.3.4"),
      [0, 0, 0, 0, 0, 0xffff, 0x102, 0x304],
    );
    assert.deepEqual(parseIPv6("[fe80::1]"), [0xfe80, 0, 0, 0, 0, 0, 0, 1]);
    assert.equal(parseIPv6("1.2.3.4"), null);
    assert.equal(parseIPv6("1:2:3"), null);
  });
});

describe("truncate", () => {
  it("leaves short text and marks cut text", () => {
    assert.deepEqual(truncate("abc", 5), { text: "abc", truncated: false });
    const cut = truncate("abcdefghij", 5);
    assert.equal(cut.truncated, true);
    assert.equal(cut.text, "abcde… [truncated]");
  });
});

describe("readCapped", () => {
  const body = (chunks: string[], headers: Record<string, string> = {}) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const c of chunks)
            controller.enqueue(new TextEncoder().encode(c));
          controller.close();
        },
      }),
      { headers },
    );

  it("reads a small body", async () => {
    assert.equal(await readCapped(body(["hel", "lo"]), 100), "hello");
  });

  it("rejects by Content-Length without reading", async () => {
    await assert.rejects(
      () => readCapped(body(["x"], { "content-length": "999999999" }), 1000),
      (e: unknown) => e instanceof ToolError && e.code === "too_large",
    );
  });

  it("rejects a streamed body that outgrows the cap despite a lying header", async () => {
    await assert.rejects(
      () =>
        readCapped(
          body(["x".repeat(600), "x".repeat(600)], { "content-length": "10" }),
          1000,
        ),
      (e: unknown) => e instanceof ToolError && e.code === "too_large",
    );
  });
});
