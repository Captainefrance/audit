/**
 * Point d'entrée de l'audit passif. DNS et messagerie (DoH, navigateur) tournent en parallèle des
 * appels à l'API (CT, web, RDAP) ; les sous-domaines sont résolus quand les journaux CT sont arrivés.
 * Si l'API est injoignable, les catégories qui en dépendent sont marquées indisponibles, pas notées.
 */
import { getCt, getRdap, getWeb, isApiError } from "./api";
import { Resolver } from "./doh";
import { dnsChecks } from "./dns";
import { rdapChecks, subdomainChecks } from "./exposure";
import { mailChecks } from "./mail";
import type { Category, Finding, InventoryItem, Report } from "./types";
import { mtaStsPolicy, webChecks } from "./web";

export type Phase = "dns" | "mail" | "sub" | "web";

export async function runAudit(domain: string, opts: { fetchImpl?: typeof fetch; onPhase?: (p: Phase, queries: number) => void } = {}): Promise<Report | { nx: true; domain: string }> {
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const r = new Resolver(fetchImpl);
  const ctP = getCt(domain, fetchImpl);
  const webP = getWeb(domain, fetchImpl);
  const rdapP = getRdap(domain, fetchImpl);

  opts.onPhase?.("dns", r.queries);
  const dns = await dnsChecks(r, domain);
  if ("nx" in dns) return { nx: true, domain };
  opts.onPhase?.("mail", r.queries);
  const mail = await mailChecks(r, domain, dns.ctx.apexTxt);

  const findings: Finding[] = [...dns.findings, ...mail.findings];
  const inventory: InventoryItem[] = [...dns.inventory, ...mail.inventory];
  const unavailable: Category[] = [];

  opts.onPhase?.("sub", r.queries);
  const [ct, rdap] = await Promise.all([ctP, rdapP]);
  if (!isApiError(ct)) {
    const sub = await subdomainChecks(r, domain, ct, dns.ctx.caaIssuers);
    findings.push(...sub.findings);
    inventory.push(...sub.inventory);
  }
  if (!isApiError(rdap)) {
    const rd = rdapChecks(rdap);
    findings.push(...rd.findings);
    inventory.push(...rd.inventory);
  }
  if (isApiError(ct) && isApiError(rdap)) unavailable.push("exposure");

  opts.onPhase?.("web", r.queries);
  const web = await webP;
  if (!isApiError(web)) {
    const wc = webChecks(domain, web, isApiError(ct) ? null : ct);
    findings.push(...wc.findings);
    inventory.push(...wc.inventory);
    if (mail.mtaSts) {
      const p = mtaStsPolicy(domain, web);
      if (p) findings.push(p);
    }
  } else {
    unavailable.push("web");
  }

  return { domain, findings, inventory, queries: r.queries, errors: r.errors, unavailable };
}
