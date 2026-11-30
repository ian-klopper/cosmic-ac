/**
 * Safety helpers for tools that fetch URLs on the model's behalf.
 *
 * The agent reads untrusted text and picks URLs from it, so every URL it asks
 * us to fetch is checked here first: http(s) only, no credentials in the URL,
 * and a host that resolves only to public addresses. This is the SSRF guard.
 *
 * Known gap: the check resolves DNS, then `fetch` resolves it again. A hostile
 * DNS server could answer differently the second time (DNS rebinding). Close
 * it by pinning the checked address into the connection (an undici `Agent`
 * with a custom `lookup`), or by switching to an allowlist, before this agent
 * is opened to an audience you don't trust.
 *
 * Imported by tests (run by Node directly), so relative imports need `.ts`
 * and nothing here may import the Trigger.dev SDK.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/** A failure with a stable machine-readable code the model and the UI can act on. */
export class ToolError extends Error {
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ToolError";
    this.code = code;
    this.extra = extra;
  }
}

export type LookupFn = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const defaultLookup: LookupFn = (hostname) =>
  dnsLookup(hostname, { all: true, verbatim: true });

/** Host names that are never fetched, whatever they resolve to. */
function isDeniedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h === "metadata.google.internal" ||
    h.endsWith(".internal") ||
    h.endsWith(".local")
  );
}

function parseIPv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

/** Eight 16-bit groups, or null if `ip` isn't valid IPv6. Handles `::`, an embedded IPv4 tail and a zone id. */
export function parseIPv6(input: string): number[] | null {
  let ip = input.split("%")[0];
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  if (isIP(ip) !== 6) return null;

  // Turn an embedded dotted-quad tail ("::ffff:1.2.3.4") into two hex groups.
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const [head, rest, extra] = ip.split("::");
  if (extra !== undefined) return null;
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest === undefined ? [] : rest ? rest.split(":") : [];
  const missing = 8 - headGroups.length - restGroups.length;
  if (rest === undefined ? missing !== 0 : missing < 1) return null;
  const groups = [
    ...headGroups,
    ...Array<string>(rest === undefined ? 0 : missing).fill("0"),
    ...restGroups,
  ].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

function isPrivateIPv4([a, b, c]: number[]): boolean {
  return (
    a === 0 || // "this network"
    a === 10 || // private
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64.0.0/10
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local, includes cloud metadata 169.254.169.254
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 192 && b === 168) || // private
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

function isPrivateIPv6(g: number[]): boolean {
  const allZero = (from: number, to: number) =>
    g.slice(from, to).every((x) => x === 0);
  const v4From = (hi: number, lo: number) => [
    hi >> 8,
    hi & 0xff,
    lo >> 8,
    lo & 0xff,
  ];

  if (allZero(0, 7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  // IPv4-mapped ::ffff:a.b.c.d (and the deprecated IPv4-compatible ::a.b.c.d):
  // the address is whatever the IPv4 part is.
  if (allZero(0, 5) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIPv4(v4From(g[6], g[7]));
  }
  // NAT64 64:ff9b::/96 embeds an IPv4 address in the last 32 bits.
  if (g[0] === 0x64 && g[1] === 0xff9b && allZero(2, 6)) {
    return isPrivateIPv4(v4From(g[6], g[7]));
  }
  // 6to4 2002::/16 embeds an IPv4 address in bits 16-48.
  if (g[0] === 0x2002) return isPrivateIPv4(v4From(g[1], g[2]));
  return (
    (g[0] & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (g[0] & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (g[0] & 0xffc0) === 0xfec0 || // deprecated site-local fec0::/10
    (g[0] & 0xff00) === 0xff00 || // multicast ff00::/8
    (g[0] === 0x2001 && g[1] === 0) || // Teredo 2001::/32
    (g[0] === 0x2001 && g[1] === 0xdb8) || // documentation 2001:db8::/32
    g[0] === 0x100 // discard-only 100::/64
  );
}

/** True if `ip` is anything other than a normal public internet address. Unparseable input counts as private. */
export function isPrivateIp(ip: string): boolean {
  const v4 = parseIPv4(ip);
  if (v4) return isPrivateIPv4(v4);
  const v6 = parseIPv6(ip);
  return v6 ? isPrivateIPv6(v6) : true;
}

/**
 * Check that `raw` is a URL we're willing to fetch, and return it parsed.
 * Throws a `ToolError` (code `url_not_allowed`) naming the reason otherwise.
 * `lookup` is injectable for tests.
 */
export async function assertPublicUrl(
  raw: string,
  lookup: LookupFn = defaultLookup,
): Promise<URL> {
  const deny = (why: string) =>
    new ToolError("url_not_allowed", `Refusing to fetch ${why}.`);

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // Not a URL at all; the thrown error says so to the caller.
    throw new ToolError("invalid_url", "That is not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw deny(
      `a ${url.protocol.replace(":", "")}: URL (only http and https are allowed)`,
    );
  }
  if (url.username || url.password) {
    throw deny("a URL that contains a username or password");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isDeniedHostname(host)) throw deny(`the internal host "${host}"`);

  // An IP literal needs no DNS. (The URL parser has already normalised odd
  // IPv4 spellings such as 0x7f.1 or 2130706433 to dotted decimal.)
  if (isIP(host) !== 0) {
    if (isPrivateIp(host))
      throw deny(`the private or reserved address ${host}`);
    return url;
  }

  let addresses: { address: string }[];
  try {
    addresses = await lookup(host);
  } catch (err) {
    throw new ToolError(
      "dns_failed",
      `Could not resolve "${host}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (addresses.length === 0) {
    throw new ToolError("dns_failed", `"${host}" has no address.`);
  }
  // Every address must be public: a host that resolves to a mix is rejected.
  const bad = addresses.find((a) => isPrivateIp(a.address));
  if (bad) {
    throw deny(
      `"${host}", which resolves to the private or reserved address ${bad.address}`,
    );
  }
  return url;
}

/** Cut `text` to `max` characters, marking the cut so the model knows it is partial. */
export function truncate(
  text: string,
  max: number,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return {
    text: `${text.slice(0, max).trimEnd()}… [truncated]`,
    truncated: true,
  };
}

/**
 * Read a response body as text, refusing anything over `maxBytes`. Checks
 * `Content-Length` up front, then counts bytes as they stream so a lying or
 * missing header can't get past it. Throws `ToolError` code `too_large`.
 */
export async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const tooLarge = () =>
    new ToolError(
      "too_large",
      `The page is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`,
    );
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
