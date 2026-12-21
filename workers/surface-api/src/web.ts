/** Collecte web passive : une requête GET par URL connue, redirections suivies à la main, corps tronqués. */
import type { FileFacts, Fetched, Hop, PageFacts, WebResult } from "../../../src/lib/surface/api-types";
import { isPrivateIp, normalizeDomain } from "../../../src/lib/surface/parse";

const UA = "audit-hq-surface/1 (+https://audit-hq.dev/outils/; passive check)";
const TIMEOUT_MS = 8000;
const MAX_HOPS = 5;

const KEEP_HEADERS = [
  "strict-transport-security", "content-security-policy", "content-security-policy-report-only", "x-frame-options",
  "x-content-type-options", "referrer-policy", "permissions-policy", "cross-origin-opener-policy",
  "cross-origin-resource-policy", "cross-origin-embedder-policy", "server", "x-powered-by", "x-aspnet-version",
  "x-aspnetmvc-version", "x-generator", "x-drupal-cache", "access-control-allow-origin", "access-control-allow-credentials",
  "content-type",
];

/* ---------- Garde-fou SSRF : l'hôte doit se résoudre uniquement vers des IP publiques ---------- */

const ipCache = new Map<string, Promise<boolean>>();

async function resolve(host: string, type: "A" | "AAAA"): Promise<string[]> {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" } });
  if (!res.ok) return [];
  const j = (await res.json()) as { Answer?: { type: number; data: string }[] };
  const want = type === "A" ? 1 : 28;
  return (j.Answer ?? []).filter((a) => a.type === want).map((a) => a.data);
}

export function publicHost(host: string): Promise<boolean> {
  let p = ipCache.get(host);
  if (!p) {
    p = (async () => {
      if (!normalizeDomain(host)) return false;
      const ips = [...(await resolve(host, "A")), ...(await resolve(host, "AAAA"))];
      return ips.length > 0 && !ips.some(isPrivateIp);
    })().catch(() => false);
    ipCache.set(host, p);
  }
  return p;
}

/* ---------- Récupération bornée ---------- */

async function readLimited(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(size, max));
  let o = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, buf.length - o));
    buf.set(part, o);
    o += part.length;
  }
  return new TextDecoder("utf-8").decode(buf);
}

interface Final extends Fetched {
  res?: Response;
}

/** Suit les redirections (≤ 5), en vérifiant chaque hôte avant de l'interroger. */
async function follow(start: string, fetchImpl: typeof fetch = fetch): Promise<Final> {
  const chain: Hop[] = [];
  let url = start;
  for (let i = 0; i <= MAX_HOPS; i++) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return { chain, error: "bad_url" };
    }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.port || u.username || u.password) return { chain, error: "refused_url" };
    if (!(await publicHost(u.hostname))) return { chain, error: "not_public" };
    let res: Response;
    try {
      res = await fetchImpl(u.toString(), {
        redirect: "manual",
        headers: { "user-agent": UA, accept: "text/html,text/plain;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      return { chain, error: shortError(e) };
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, u).toString();
      chain.push({ url: u.toString(), status: res.status, location: next });
      res.body?.cancel().catch(() => {});
      url = next;
      continue;
    }
    chain.push({ url: u.toString(), status: res.status });
    return { chain, finalUrl: u.toString(), status: res.status, res };
  }
  return { chain, error: "too_many_redirects" };
}

function shortError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/timed? ?out|abort/i.test(m)) return "timeout";
  if (/certificate|tls|ssl|handshake/i.test(m)) return "tls";
  return "network";
}

/* ---------- Analyse ---------- */

function cookieFacts(raw: string) {
  const [pair, ...attrs] = raw.split(";");
  const name = pair.split("=")[0].trim().slice(0, 80);
  const a = attrs.map((x) => x.trim().toLowerCase());
  const same = a.find((x) => x.startsWith("samesite="));
  const dom = a.find((x) => x.startsWith("domain="));
  return {
    name,
    secure: a.includes("secure"),
    httpOnly: a.includes("httponly"),
    sameSite: same ? same.slice(9) : null,
    domain: dom ? dom.slice(7) : null,
  };
}

async function htmlFacts(html: string, pageUrl: URL): Promise<NonNullable<PageFacts["html"]>> {
  const out: NonNullable<PageFacts["html"]> = { generator: null, scripts: [], mixed: [], insecureForms: 0 };
  const abs = (v: string) => {
    try {
      return new URL(v, pageUrl);
    } catch {
      return null;
    }
  };
  const noteMixed = (v: string | null) => {
    if (pageUrl.protocol === "https:" && v && /^http:\/\//i.test(v.trim()) && out.mixed.length < 20) out.mixed.push(v.trim().slice(0, 200));
  };
  const rw = new HTMLRewriter()
    .on("meta[name]", {
      element(e) {
        if ((e.getAttribute("name") ?? "").toLowerCase() === "generator") out.generator = (e.getAttribute("content") ?? "").slice(0, 120) || null;
      },
    })
    .on("script[src]", {
      element(e) {
        const src = e.getAttribute("src") ?? "";
        noteMixed(src);
        const u = abs(src);
        if (u && u.host !== pageUrl.host && out.scripts.length < 60) out.scripts.push({ host: u.host, sri: e.hasAttribute("integrity") });
      },
    })
    .on("link[href]", {
      element(e) {
        if (/stylesheet/i.test(e.getAttribute("rel") ?? "")) noteMixed(e.getAttribute("href"));
      },
    })
    .on("img[src], iframe[src]", {
      element(e) {
        noteMixed(e.getAttribute("src"));
      },
    })
    .on("form[action]", {
      element(e) {
        const u = abs(e.getAttribute("action") ?? "");
        if (u && u.protocol === "http:") out.insecureForms++;
      },
    });
  await rw.transform(new Response(html, { headers: { "content-type": "text/html" } })).text();
  return out;
}

async function page(url: string, fetchImpl?: typeof fetch): Promise<PageFacts> {
  const f = await follow(url, fetchImpl);
  const base: PageFacts = { chain: f.chain, finalUrl: f.finalUrl, status: f.status, error: f.error, headers: {}, cookies: [], html: null };
  if (!f.res) return base;
  for (const k of KEEP_HEADERS) {
    const v = f.res.headers.get(k);
    if (v) base.headers[k] = v.slice(0, 2000);
  }
  base.cookies = (f.res.headers as Headers & { getSetCookie(): string[] }).getSetCookie().slice(0, 30).map(cookieFacts);
  if (/html/i.test(f.res.headers.get("content-type") ?? "")) {
    const html = await readLimited(f.res, 512 * 1024);
    base.html = await htmlFacts(html, new URL(f.finalUrl!));
  } else {
    f.res.body?.cancel().catch(() => {});
  }
  return base;
}

async function file(url: string, max: number, fetchImpl?: typeof fetch): Promise<FileFacts> {
  const f = await follow(url, fetchImpl);
  const out: FileFacts = { chain: f.chain, finalUrl: f.finalUrl, status: f.status, error: f.error, body: null, contentType: null };
  if (!f.res) return out;
  out.contentType = f.res.headers.get("content-type");
  if (f.res.status === 200 && !/html/i.test(out.contentType ?? "")) out.body = await readLimited(f.res, max);
  else f.res.body?.cancel().catch(() => {});
  return out;
}

const strip = (f: Final): Fetched => ({ chain: f.chain, finalUrl: f.finalUrl, status: f.status, error: f.error });

export async function webLookup(domain: string, fetchImpl?: typeof fetch): Promise<WebResult> {
  const [http, https, www, securityTxt, robots, mtaSts] = await Promise.all([
    follow(`http://${domain}/`, fetchImpl).then((f) => (f.res?.body?.cancel().catch(() => {}), strip(f))),
    page(`https://${domain}/`, fetchImpl),
    follow(`https://www.${domain}/`, fetchImpl).then((f) => (f.res?.body?.cancel().catch(() => {}), strip(f))),
    file(`https://${domain}/.well-known/security.txt`, 8 * 1024, fetchImpl),
    file(`https://${domain}/robots.txt`, 16 * 1024, fetchImpl),
    file(`https://mta-sts.${domain}/.well-known/mta-sts.txt`, 8 * 1024, fetchImpl),
  ]);
  return { http, https, www, securityTxt, robots, mtaSts };
}
