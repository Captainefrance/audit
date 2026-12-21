/** Journaux de transparence des certificats : crt.sh, avec Cert Spotter en secours. */
import type { CtResult } from "../../../src/lib/surface/api-types";

const MAX_NAMES = 1000;
const MAX_BYTES = 20 * 1024 * 1024;

interface CertRow {
  issuer: string;
  notBefore: string;
  notAfter: string;
  names: string[];
}

/** Nom d'organisation (O=) d'un DN d'émetteur, sinon le CN. */
export function issuerOrg(dn: string): string {
  const o = dn.match(/(?:^|,\s*)O="?([^",]+)"?/);
  const cn = dn.match(/(?:^|,\s*)CN="?([^",]+)"?/);
  return (o?.[1] ?? cn?.[1] ?? dn).trim().slice(0, 100);
}

async function fromCrtSh(domain: string, fetchImpl: typeof fetch): Promise<CertRow[]> {
  const res = await fetchImpl(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json&deduplicate=Y`, {
    headers: { accept: "application/json", "user-agent": "audit-hq-surface/1" },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`crt.sh ${res.status}`);
  const len = +(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new Error("crt.sh too large");
  const rows = (await res.json()) as { issuer_name: string; name_value: string; not_before: string; not_after: string }[];
  return rows.map((r) => ({ issuer: issuerOrg(r.issuer_name), notBefore: r.not_before, notAfter: r.not_after, names: r.name_value.split(/\n/) }));
}

async function fromCertSpotter(domain: string, fetchImpl: typeof fetch): Promise<CertRow[]> {
  const res = await fetchImpl(
    `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(domain)}&include_subdomains=true&expand=dns_names&expand=issuer`,
    { headers: { accept: "application/json", "user-agent": "audit-hq-surface/1" }, signal: AbortSignal.timeout(20000) },
  );
  if (!res.ok) throw new Error(`certspotter ${res.status}`);
  const rows = (await res.json()) as { dns_names: string[]; not_before: string; not_after: string; issuer?: { friendly_name?: string; name?: string } }[];
  return rows.map((r) => ({ issuer: r.issuer?.friendly_name ?? issuerOrg(r.issuer?.name ?? "?"), notBefore: r.not_before, notAfter: r.not_after, names: r.dns_names }));
}

export function summarise(domain: string, source: CtResult["source"], rows: CertRow[]): CtResult {
  const names = new Set<string>();
  const issuers = new Map<string, { count: number; last: string }>();
  let latest: CtResult["latest"] = null;
  const suffix = `.${domain}`;
  for (const r of rows) {
    for (const raw of r.names) {
      const n = raw.trim().toLowerCase().replace(/\.$/, "");
      if (n === domain || n.endsWith(suffix)) names.add(n);
    }
    const i = issuers.get(r.issuer) ?? { count: 0, last: "" };
    i.count++;
    if (r.notBefore > i.last) i.last = r.notBefore;
    issuers.set(r.issuer, i);
    const covers = r.names.some((n) => {
      const x = n.trim().toLowerCase();
      return x === domain || x === `www.${domain}` || x === `*.${domain}`;
    });
    if (covers && (!latest || r.notBefore > latest.notBefore)) latest = { notBefore: r.notBefore, notAfter: r.notAfter, issuer: r.issuer, names: r.names.slice(0, 20) };
  }
  const sorted = [...names].sort();
  return {
    source,
    certs: rows.length,
    names: sorted.slice(0, MAX_NAMES),
    truncated: sorted.length > MAX_NAMES,
    issuers: [...issuers].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count).slice(0, 20),
    latest,
  };
}

export async function ctLookup(domain: string, fetchImpl: typeof fetch = fetch): Promise<CtResult> {
  try {
    return summarise(domain, "crt.sh", await fromCrtSh(domain, fetchImpl));
  } catch {
    return summarise(domain, "certspotter", await fromCertSpotter(domain, fetchImpl));
  }
}
