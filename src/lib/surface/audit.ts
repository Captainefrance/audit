/** Point d'entrée de l'audit passif : enchaîne les étapes disponibles et assemble le rapport. */
import { Resolver } from "./doh";
import { dnsChecks } from "./dns";
import { mailChecks } from "./mail";
import type { Report } from "./types";

export type Phase = "dns" | "mail";

export async function runAudit(domain: string, opts: { fetchImpl?: typeof fetch; onPhase?: (p: Phase, queries: number) => void } = {}): Promise<Report | { nx: true; domain: string }> {
  const r = new Resolver(opts.fetchImpl);
  opts.onPhase?.("dns", r.queries);
  const dns = await dnsChecks(r, domain);
  if ("nx" in dns) return { nx: true, domain };
  opts.onPhase?.("mail", r.queries);
  const mail = await mailChecks(r, domain, dns.ctx.apexTxt);
  return {
    domain,
    findings: [...dns.findings, ...mail.findings],
    inventory: [...dns.inventory, ...mail.inventory],
    queries: r.queries,
    errors: r.errors,
  };
}
