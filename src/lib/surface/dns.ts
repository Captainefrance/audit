/** Contrôles DNS et délégation (étape 1). Règles et barème : docs/SURFACE.md. */
import { Resolver, stripDot, txtData } from "./doh";
import { isPrivateIp, orgDomain, parseCaa } from "./parse";
import { nsProvider, txtService } from "./providers";
import { T, type Finding, type InventoryItem } from "./types";

export interface DnsContext {
  /** Zone qui porte le domaine (le domaine lui-même ou un parent). */
  zone: string;
  apexA: string[];
  apexTxt: string[];
  /** Domaines d'AC autorisés par la CAA (null : pas de CAA). */
  caaIssuers: string[] | null;
}

const uniq = <V>(a: V[]) => [...new Set(a)];

/** Remonte jusqu'à la zone (premier nom qui a des NS). */
async function findZone(r: Resolver, domain: string): Promise<{ zone: string; ns: string[] }> {
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join(".");
    const res = await r.query(name, "NS");
    const ns = res.answers.map((a) => stripDot(a.data));
    if (ns.length) return { zone: name, ns };
  }
  return { zone: orgDomain(domain), ns: [] };
}

export async function dnsChecks(r: Resolver, domain: string): Promise<{ findings: Finding[]; inventory: InventoryItem[]; ctx: DnsContext } | { nx: true }> {
  const f: Finding[] = [];
  const inv: InventoryItem[] = [];

  const [a, aaaa, www, wwwAAAA, txt] = await Promise.all([
    r.query(domain, "A"),
    r.query(domain, "AAAA"),
    r.query(`www.${domain}`, "A"),
    r.query(`www.${domain}`, "AAAA"),
    r.query(domain, "TXT"),
  ]);
  const { zone, ns } = await findZone(r, domain);
  if (a.status === 3 && !ns.length) return { nx: true };
  // Aucun résolveur joignable (réseau, bloqueur) : on s'arrête plutôt que de conclure à des absences.
  if (a.status === -1 && txt.status === -1 && !ns.length) throw new Error("dns-unreachable");

  /* --- Délégation --- */
  if (ns.length) {
    inv.push({ label: T("Serveurs DNS (NS)", "Name servers (NS)"), values: ns });
    const providers = uniq(ns.map((h) => nsProvider(h) ?? orgDomain(h)));
    inv.push({ label: T("Hébergeur DNS", "DNS provider"), values: providers });
  }
  if (ns.length < 2) {
    f.push({
      id: "dns.ns.count", cat: "dns", status: "fail", sev: "M",
      title: T("Moins de deux serveurs DNS", "Fewer than two name servers"),
      detail: T("Un seul serveur DNS : s'il tombe, le domaine (site, messagerie) devient injoignable.", "A single name server: if it fails, the domain (website, email) becomes unreachable."),
      fix: T("Déclarer au moins deux serveurs NS, idéalement sur des réseaux distincts.", "Declare at least two NS servers, ideally on separate networks."),
      evidence: ns,
    });
  } else {
    const orgs = uniq(ns.map((h) => orgDomain(h)));
    f.push(orgs.length > 1
      ? { id: "dns.ns.diversity", cat: "dns", status: "pass", sev: "L", title: T("Serveurs DNS répartis sur plusieurs domaines", "Name servers spread across several domains"), evidence: ns }
      : {
        id: "dns.ns.diversity", cat: "dns", status: "warn", sev: "L",
        title: T("Tous les serveurs DNS chez un seul fournisseur", "All name servers with a single provider"),
        detail: T("Une panne ou une attaque DDoS chez ce fournisseur rend le domaine injoignable. Risque accepté par la plupart des organisations, à arbitrer selon la criticité.", "An outage or DDoS at this provider makes the domain unreachable. Most organisations accept this risk; weigh it against how critical the domain is."),
        fix: T("Pour un domaine critique : un DNS secondaire chez un autre fournisseur (zone synchronisée).", "For a critical domain: a secondary DNS at another provider (synchronised zone)."),
        evidence: ns,
      });
  }

  // Chaque NS doit se résoudre : un NS dont le domaine a expiré peut être racheté et détourner toute la zone.
  const nsAddr = await Promise.all(ns.map(async (h) => ({ h, a: await r.query(h, "A"), aaaa: await r.query(h, "AAAA") })));
  const nxNs = nsAddr.filter((x) => x.a.status === 3);
  const emptyNs = nsAddr.filter((x) => x.a.status === 0 && !x.a.answers.length && !x.aaaa.answers.length);
  if (nxNs.length) {
    f.push({
      id: "dns.ns.resolve", cat: "dns", status: "fail", sev: "H",
      title: T("Serveur DNS inexistant dans la délégation", "Non-existent name server in the delegation"),
      detail: T("Un serveur NS déclaré n'existe plus. Si son domaine a expiré, n'importe qui peut le racheter et répondre à la place de vos serveurs : détournement du site et des e-mails.", "A declared NS server no longer exists. If its domain has expired, anyone can register it and answer for your zone: hijacking of the website and email."),
      fix: T("Retirer ce serveur de la délégation chez le registrar et de la zone.", "Remove this server from the delegation at the registrar and from the zone."),
      evidence: nxNs.map((x) => x.h),
    });
  } else if (emptyNs.length) {
    f.push({
      id: "dns.ns.resolve", cat: "dns", status: "warn", sev: "M",
      title: T("Serveur DNS sans adresse", "Name server without an address"),
      detail: T("Ce serveur NS n'a ni adresse IPv4 ni IPv6 : les résolveurs ne peuvent pas l'interroger.", "This NS server has no IPv4 or IPv6 address: resolvers cannot query it."),
      fix: T("Corriger ou retirer ce serveur de la délégation.", "Fix or remove this server from the delegation."),
      evidence: emptyNs.map((x) => x.h),
    });
  } else if (ns.length) {
    f.push({ id: "dns.ns.resolve", cat: "dns", status: "pass", sev: "H", title: T("Tous les serveurs DNS répondent", "All name servers resolve") });
  }

  /* --- SOA (inventaire) --- */
  const soa = await r.query(zone, "SOA");
  const soaData = soa.answers[0]?.data;
  if (soaData) {
    const p = soaData.split(/\s+/);
    inv.push({ label: T("Zone et SOA", "Zone and SOA"), values: [zone, `primary ${stripDot(p[0] ?? "")}`, `contact ${stripDot(p[1] ?? "").replace(".", "@")}`, `serial ${p[2] ?? "?"}`] });
  }

  /* --- DNSSEC --- */
  const ds = await r.query(zone, "DS");
  const signed = ds.answers.length > 0;
  const validated = soa.ad || a.ad;
  if (!signed) {
    f.push({
      id: "dns.dnssec", cat: "dns", status: "fail", sev: "M",
      title: T("DNSSEC non activé", "DNSSEC not enabled"),
      detail: T("Sans DNSSEC, une réponse DNS falsifiée (empoisonnement de cache, réseau compromis) ne peut pas être détectée : redirection du site ou des e-mails vers un serveur pirate.", "Without DNSSEC, a forged DNS answer (cache poisoning, compromised network) cannot be detected: the website or email can be redirected to a rogue server."),
      fix: T("Activer la signature DNSSEC chez l'hébergeur DNS, puis publier l'enregistrement DS chez le registrar (souvent automatique quand les deux sont chez le même acteur).", "Enable DNSSEC signing at the DNS host, then publish the DS record at the registrar (often automatic when both are with the same provider)."),
    });
  } else if (soa.status === 2 && a.status === 2) {
    f.push({
      id: "dns.dnssec", cat: "dns", status: "fail", sev: "H",
      title: T("Signature DNSSEC cassée", "Broken DNSSEC signature"),
      detail: T("Le DS est publié mais les résolveurs validants rejettent les réponses (SERVFAIL) : le domaine est injoignable pour une grande partie d'Internet.", "The DS is published but validating resolvers reject the answers (SERVFAIL): the domain is unreachable for a large part of the Internet."),
      fix: T("Vérifier que le DS chez le registrar correspond à la clé (KSK) active de la zone, ou retirer le DS le temps de corriger.", "Check that the DS at the registrar matches the zone's active key (KSK), or remove the DS while fixing it."),
      evidence: ds.answers.map((x) => x.data),
    });
  } else {
    f.push(validated
      ? { id: "dns.dnssec", cat: "dns", status: "pass", sev: "M", title: T("DNSSEC activé et validé", "DNSSEC enabled and validated"), evidence: ds.answers.map((x) => x.data) }
      : {
        id: "dns.dnssec", cat: "dns", status: "warn", sev: "M",
        title: T("DNSSEC publié mais non validé", "DNSSEC published but not validated"),
        detail: T("Un DS existe, mais le résolveur n'a pas confirmé la validation de la réponse.", "A DS exists, but the resolver did not confirm that the answer validates."),
        fix: T("Contrôler la chaîne de confiance (DS ↔ DNSKEY) avec un outil de diagnostic DNSSEC.", "Check the chain of trust (DS ↔ DNSKEY) with a DNSSEC diagnostic tool."),
        evidence: ds.answers.map((x) => x.data),
      });
  }

  /* --- CAA : premier ensemble trouvé en remontant l'arbre (RFC 8659) --- */
  let caa: { name: string; recs: ReturnType<typeof parseCaa>[] } | null = null;
  let caaIssuers: string[] | null = null;
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1 && !caa; i++) {
    const name = labels.slice(i).join(".");
    const res = await r.query(name, "CAA");
    if (res.answers.length) caa = { name, recs: res.answers.map((x) => parseCaa(x.data)) };
  }
  if (!caa) {
    f.push({
      id: "dns.caa", cat: "dns", status: "fail", sev: "M",
      title: T("Aucune restriction d'autorité de certification (CAA)", "No certificate authority restriction (CAA)"),
      detail: T("N'importe quelle autorité de certification peut émettre un certificat pour ce domaine : une validation trompée chez l'une d'elles suffit à obtenir un certificat valide pour un faux site.", "Any certificate authority may issue a certificate for this domain: fooling the validation at any one of them is enough to get a valid certificate for a fake site."),
      fix: T(`Publier les AC réellement utilisées, par exemple :\n${domain}. CAA 0 issue "letsencrypt.org"\n${domain}. CAA 0 iodef "mailto:securite@${domain}"`, `Publish the CAs actually in use, for example:\n${domain}. CAA 0 issue "letsencrypt.org"\n${domain}. CAA 0 iodef "mailto:security@${domain}"`),
    });
  } else {
    const recs = caa.recs.filter((x): x is NonNullable<typeof x> => !!x);
    const issuers = uniq(recs.filter((x) => x.tag === "issue" || x.tag === "issuewild").map((x) => x.value.split(";")[0].trim() || ";"));
    caaIssuers = issuers.filter((x) => x !== ";");
    inv.push({ label: T("AC autorisées (CAA)", "Authorised CAs (CAA)"), values: issuers.map((x) => (x === ";" ? "∅" : x)) });
    f.push({ id: "dns.caa", cat: "dns", status: "pass", sev: "M", title: T("Autorités de certification restreintes (CAA)", "Certificate authorities restricted (CAA)"), evidence: recs.map((x) => `${caa!.name}. CAA ${x.flags} ${x.tag} "${x.value}"`) });
    if (!recs.some((x) => x.tag === "iodef")) {
      f.push({
        id: "dns.caa.iodef", cat: "dns", status: "warn", sev: "L",
        title: T("CAA sans adresse de signalement (iodef)", "CAA without a reporting address (iodef)"),
        detail: T("Une AC qui refuse une demande de certificat non autorisée n'a personne à prévenir.", "A CA that refuses an unauthorised certificate request has nobody to notify."),
        fix: T(`${caa.name}. CAA 0 iodef "mailto:securite@${orgDomain(domain)}"`, `${caa.name}. CAA 0 iodef "mailto:security@${orgDomain(domain)}"`),
      });
    }
  }

  /* --- DNS joker --- */
  const probe = `zz-${Math.random().toString(36).slice(2, 10)}.${domain}`;
  const wild = await r.query(probe, "A");
  if (wild.answers.length) {
    f.push({
      id: "dns.wildcard", cat: "dns", status: "warn", sev: "L",
      title: T("DNS joker actif (*.domaine)", "Wildcard DNS enabled (*.domain)"),
      detail: T("N'importe quel sous-domaine répond, y compris ceux qui n'existent pas : cela facilite les liens trompeurs (connexion.votre-domaine…) et masque les erreurs de configuration.", "Any subdomain answers, including non-existent ones: this makes deceptive links easier (login.your-domain…) and hides configuration mistakes."),
      fix: T("Supprimer l'enregistrement * sauf besoin précis, et déclarer explicitement les sous-domaines utilisés.", "Remove the * record unless there is a specific need, and declare the subdomains in use explicitly."),
      evidence: [`${probe} → ${wild.answers.map((x) => x.data).join(", ")}`],
    });
  } else if (wild.status === 3 || wild.status === 0) {
    f.push({ id: "dns.wildcard", cat: "dns", status: "pass", sev: "L", title: T("Pas de DNS joker", "No wildcard DNS") });
  }

  /* --- Adresses publiées --- */
  const ips = (res: typeof a) => res.answers.map((x) => x.data);
  const apexIps = [...ips(a), ...ips(aaaa)];
  const wwwIps = [...ips(www), ...ips(wwwAAAA)];
  if (apexIps.length) inv.push({ label: T(`Adresses de ${domain}`, `Addresses of ${domain}`), values: apexIps });
  if (wwwIps.length) inv.push({ label: T(`Adresses de www.${domain}`, `Addresses of www.${domain}`), values: [...(www.cnames.length ? [`CNAME ${www.cnames.join(" → ")}`] : []), ...wwwIps] });
  const priv = uniq([...apexIps, ...wwwIps].filter(isPrivateIp));
  if (priv.length) {
    f.push({
      id: "dns.private", cat: "dns", status: "fail", sev: "M",
      title: T("Adresses internes publiées dans le DNS public", "Internal addresses published in public DNS"),
      detail: T("Le DNS public révèle un plan d'adressage interne : information utile à un attaquant, et signe d'une zone interne mélangée à la zone publique.", "Public DNS reveals an internal addressing plan: useful to an attacker, and a sign that the internal zone is mixed with the public one."),
      fix: T("Déplacer ces enregistrements vers un DNS interne (split-horizon).", "Move these records to an internal DNS (split-horizon)."),
      evidence: priv,
    });
  }
  f.push({
    id: "dns.ipv6", cat: "dns", status: "info", sev: "I",
    title: aaaa.answers.length || wwwAAAA.answers.length ? T("IPv6 publié", "IPv6 published") : T("Pas d'IPv6 publié", "No IPv6 published"),
    detail: T("Information : l'IPv6 n'est pas une exigence de sécurité, mais une surface à filtrer au même niveau que l'IPv4 quand il existe.", "For information: IPv6 is not a security requirement, but where it exists it must be filtered as strictly as IPv4."),
  });

  /* --- TXT : services tiers déclarés --- */
  const apexTxt = txt.answers.map((x) => txtData(x.data));
  const services = uniq(apexTxt.map(txtService).filter((x): x is string => !!x));
  if (services.length) {
    inv.push({ label: T("Services tiers révélés par les TXT", "Third-party services revealed by TXT"), values: services });
    f.push({
      id: "dns.txt.services", cat: "dns", status: "info", sev: "I",
      title: T(`${services.length} service(s) SaaS identifiable(s) par les TXT`, `${services.length} SaaS service(s) identifiable from TXT records`),
      detail: T("Les jetons de vérification laissés dans le DNS public dressent la liste des outils utilisés : une matière première pour un hameçonnage crédible. Supprimer ceux qui ne servent plus.", "Verification tokens left in public DNS list the tools you use: raw material for convincing phishing. Remove those no longer needed."),
      evidence: services,
    });
  }

  return { findings: f, inventory: inv, ctx: { zone, apexA: apexIps, apexTxt, caaIssuers } };
}
