/** RDAP (successeur de WHOIS) : dates, registrar, verrous et DNSSEC du domaine enregistré. */
import type { RdapResult } from "../../../src/lib/surface/api-types";
import { orgDomain } from "../../../src/lib/surface/parse";

interface Rdap {
  events?: { eventAction: string; eventDate: string }[];
  status?: string[];
  secureDNS?: { delegationSigned?: boolean };
  entities?: { roles?: string[]; vcardArray?: [string, [string, unknown, string, string][]]; publicIds?: unknown }[];
}

export function parseRdap(j: Rdap): RdapResult {
  const ev = (a: string) => j.events?.find((e) => e.eventAction === a)?.eventDate ?? null;
  const reg = j.entities?.find((e) => e.roles?.includes("registrar"));
  const fn = reg?.vcardArray?.[1]?.find((x) => x[0] === "fn")?.[3] ?? null;
  return {
    found: true,
    registrar: typeof fn === "string" ? fn.slice(0, 120) : null,
    created: ev("registration"),
    expires: ev("expiration"),
    updated: ev("last changed"),
    status: (j.status ?? []).map((s) => s.toLowerCase()).slice(0, 20),
    dnssec: typeof j.secureDNS?.delegationSigned === "boolean" ? j.secureDNS.delegationSigned : null,
  };
}

export async function rdapLookup(domain: string, fetchImpl: typeof fetch = fetch): Promise<RdapResult> {
  const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(orgDomain(domain))}`, {
    headers: { accept: "application/rdap+json, application/json", "user-agent": "audit-hq-surface/1" },
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 404) return { found: false, registrar: null, created: null, expires: null, updated: null, status: [], dnssec: null };
  if (!res.ok) throw new Error(`rdap ${res.status}`);
  return parseRdap((await res.json()) as Rdap);
}
