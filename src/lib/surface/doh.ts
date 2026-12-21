/**
 * Client DNS-over-HTTPS (format JSON). Cloudflare en premier, Google en secours si le premier
 * échoue (réseau, délai, SERVFAIL). Les deux autorisent le CORS. Seules ces deux origines
 * figurent dans la CSP (connect-src) : voir public/_headers.
 */
export const RR = { A: 1, NS: 2, CNAME: 5, SOA: 6, MX: 15, TXT: 16, AAAA: 28, DS: 43, CAA: 257 } as const;
export type RRType = keyof typeof RR;

export interface Answer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

export interface DnsResult {
  /** 0 NOERROR, 2 SERVFAIL, 3 NXDOMAIN ; -1 = aucune réponse exploitable (réseau). */
  status: number;
  /** Réponse validée DNSSEC par le résolveur. */
  ad: boolean;
  /** Enregistrements du type demandé (les CNAME suivis sont filtrés). */
  answers: Answer[];
  /** Chaîne CNAME rencontrée, dans l'ordre. */
  cnames: string[];
}

const RESOLVERS = [
  (name: string, type: string) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}&do=1`,
  (name: string, type: string) => `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}&do=1`,
];

const TIMEOUT_MS = 6000;
const MAX_PARALLEL = 6;

export class Resolver {
  queries = 0;
  errors = 0;
  private cache = new Map<string, Promise<DnsResult>>();
  private active = 0;
  private waiting: (() => void)[] = [];

  constructor(private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  query(name: string, type: RRType): Promise<DnsResult> {
    const key = `${name.toLowerCase()}|${type}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.limit(() => this.resolve(name, type));
      this.cache.set(key, p);
    }
    return p;
  }

  private async limit<R>(fn: () => Promise<R>): Promise<R> {
    if (this.active >= MAX_PARALLEL) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  private async resolve(name: string, type: RRType): Promise<DnsResult> {
    let last: DnsResult | null = null;
    for (const url of RESOLVERS) {
      this.queries++;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        const res = await this.fetchImpl(url(name, type), { headers: { accept: "application/dns-json" }, signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) continue;
        const raw = (await res.json()) as { Status?: number; AD?: boolean; Answer?: Answer[] };
        const all = Array.isArray(raw.Answer) ? raw.Answer : [];
        last = {
          status: typeof raw.Status === "number" ? raw.Status : -1,
          ad: raw.AD === true,
          answers: all.filter((a) => a.type === RR[type]),
          cnames: all.filter((a) => a.type === RR.CNAME && type !== "CNAME").map((a) => stripDot(a.data)),
        };
        // SERVFAIL : on tente le second résolveur avant de conclure.
        if (last.status !== 2) return last;
      } catch {
        // réseau ou délai : résolveur suivant
      }
    }
    if (!last) this.errors++;
    return last ?? { status: -1, ad: false, answers: [], cnames: [] };
  }
}

export const stripDot = (s: string) => s.replace(/\.$/, "").toLowerCase();

/** Texte d'un TXT : segments entre guillemets concaténés (Cloudflare), ou brut (Google). */
export function txtData(data: string): string {
  const d = data.trim();
  if (!d.startsWith('"')) return d;
  const parts = d.match(/"((?:[^"\\]|\\.)*)"/g) ?? [];
  return parts
    .map((p) => p.slice(1, -1).replace(/\\(\d{3})|\\(.)/g, (_, dec: string | undefined, ch: string | undefined) => (dec ? String.fromCharCode(+dec) : ch!)))
    .join("");
}
