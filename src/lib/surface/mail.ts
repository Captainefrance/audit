/** Contrôles de la messagerie : MX, SPF, DMARC, DKIM, MTA-STS, TLS-RPT, BIMI (étape 1). */
import { Resolver, stripDot, txtData } from "./doh";
import { dmarcReportDomains, isDmarc, isSpf, orgDomain, parseSpf, parseTags, rsaBits, SPF_LOOKUP, spfPrefix, type Spf } from "./parse";
import { DKIM_SELECTORS, mxProvider } from "./providers";
import { T, type Finding, type InventoryItem } from "./types";

const uniq = <V>(a: V[]) => [...new Set(a)];

interface SpfWalk {
  lookups: number;
  voids: string[];
  errors: string[];
  tree: string[];
}

/** Parcours récursif des include/redirect pour compter les requêtes DNS (limite 10). */
async function walkSpf(r: Resolver, spf: Spf, depth: number, seen: Set<string>, acc: SpfWalk) {
  for (const t of spf.terms) {
    if (!SPF_LOOKUP.has(t.name)) continue;
    acc.lookups++;
    if (t.name !== "include" && t.name !== "redirect") continue;
    const target = t.value.toLowerCase().replace(/\.$/, "");
    if (!target || target.includes("%{")) continue; // macros : non évaluables hors contexte
    if (seen.has(target)) {
      acc.errors.push(`boucle : ${target}`);
      continue;
    }
    if (depth >= 10 || acc.lookups > 25) continue;
    seen.add(target);
    const res = await r.query(target, "TXT");
    const recs = res.answers.map((x) => txtData(x.data)).filter(isSpf);
    acc.tree.push(`${"  ".repeat(depth)}${t.name}:${target}${recs.length ? "" : "  ✗"}`);
    if (!recs.length) {
      acc.voids.push(target);
      continue;
    }
    await walkSpf(r, parseSpf(recs[0]), depth + 1, seen, acc);
  }
}

export async function mailChecks(r: Resolver, domain: string, apexTxt: string[]): Promise<{ findings: Finding[]; inventory: InventoryItem[]; mtaSts: boolean }> {
  const f: Finding[] = [];
  const inv: InventoryItem[] = [];
  const org = orgDomain(domain);

  /* --- MX --- */
  const mxRes = await r.query(domain, "MX");
  const mx = mxRes.answers
    .map((x) => {
      const [pref, host] = x.data.trim().split(/\s+/);
      return { pref: +pref, host: stripDot(host ?? "") };
    })
    .sort((p, q) => p.pref - q.pref);
  const nullMx = mx.length === 1 && (mx[0].host === "" || mx[0].host === ".");
  const hasMail = mx.length > 0 && !nullMx;

  if (hasMail) {
    inv.push({ label: T("Serveurs de messagerie (MX)", "Mail servers (MX)"), values: mx.map((m) => `${m.pref} ${m.host}`) });
    const prov = uniq(mx.map((m) => mxProvider(m.host)).filter((x): x is string => !!x));
    if (prov.length) inv.push({ label: T("Messagerie hébergée chez", "Email hosted by"), values: prov });
    const addr = await Promise.all(mx.map(async (m) => ({ m, a: await r.query(m.host, "A"), aaaa: await r.query(m.host, "AAAA") })));
    const dead = addr.filter((x) => !x.a.answers.length && !x.aaaa.answers.length).map((x) => x.m.host);
    if (dead.length === mx.length) {
      f.push({
        id: "mail.mx", cat: "mail", status: "fail", sev: "H",
        title: T("Aucun serveur MX joignable", "No reachable MX server"),
        detail: T("Les serveurs de messagerie déclarés n'ont pas d'adresse : les e-mails entrants sont perdus ou en attente.", "The declared mail servers have no address: inbound email is lost or queued."),
        fix: T("Corriger les enregistrements MX.", "Fix the MX records."),
        evidence: dead,
      });
    } else if (dead.length) {
      f.push({
        id: "mail.mx", cat: "mail", status: "warn", sev: "M",
        title: T("Serveur MX sans adresse", "MX server without an address"),
        detail: T("Un MX secondaire ne répond pas : un MX abandonné peut aussi être repris par un tiers si son domaine expire.", "A secondary MX does not resolve: an abandoned MX can also be taken over if its domain expires."),
        fix: T("Retirer les MX qui ne servent plus.", "Remove MX records no longer in use."),
        evidence: dead,
      });
    } else {
      f.push({ id: "mail.mx", cat: "mail", status: "pass", sev: "H", title: T("Serveurs MX joignables", "MX servers resolve"), evidence: mx.map((m) => `${m.pref} ${m.host}`) });
    }
  } else if (nullMx) {
    f.push({ id: "mail.mx", cat: "mail", status: "pass", sev: "L", title: T("Domaine déclaré sans messagerie (null MX)", "Domain declared as not receiving email (null MX)") });
  } else {
    f.push({
      id: "mail.mx", cat: "mail", status: "warn", sev: "L",
      title: T("Pas de MX ni de null MX", "No MX and no null MX"),
      detail: T("Le domaine ne reçoit pas d'e-mail mais ne le dit pas : les serveurs d'envoi tentent alors l'adresse du site (MX implicite).", "The domain does not receive email but does not say so: sending servers then try the website's address (implicit MX)."),
      fix: T(`Publier un null MX (RFC 7505) :\n${domain}. MX 0 .`, `Publish a null MX (RFC 7505):\n${domain}. MX 0 .`),
    });
  }

  /* --- SPF --- */
  const spfRecs = apexTxt.filter(isSpf);
  const spfFix = hasMail
    ? T(`Un seul enregistrement, qui liste vos expéditeurs légitimes et se termine par -all, par exemple :\n${domain}. TXT "v=spf1 include:<fournisseur> -all"`, `A single record listing your legitimate senders and ending with -all, for example:\n${domain}. TXT "v=spf1 include:<provider> -all"`)
    : T(`Domaine qui n'envoie pas d'e-mail :\n${domain}. TXT "v=spf1 -all"`, `Domain that sends no email:\n${domain}. TXT "v=spf1 -all"`);
  let spfAllQ: string | null = null;
  if (!spfRecs.length) {
    f.push({
      id: "mail.spf", cat: "mail", status: "fail", sev: "H",
      title: T("Aucun enregistrement SPF", "No SPF record"),
      detail: T("Rien n'indique quels serveurs ont le droit d'envoyer au nom du domaine : usurpation facilitée (fraude au président, hameçonnage).", "Nothing states which servers may send on behalf of the domain: spoofing is easier (CEO fraud, phishing)."),
      fix: spfFix,
    });
  } else if (spfRecs.length > 1) {
    f.push({
      id: "mail.spf", cat: "mail", status: "fail", sev: "H",
      title: T("Plusieurs enregistrements SPF", "Several SPF records"),
      detail: T("La RFC 7208 impose un seul enregistrement : avec plusieurs, SPF échoue en erreur permanente et ne protège plus rien.", "RFC 7208 requires a single record: with several, SPF fails with a permanent error and protects nothing."),
      fix: T("Fusionner les enregistrements en un seul.", "Merge the records into one."),
      evidence: spfRecs,
    });
  } else {
    const spf = parseSpf(spfRecs[0]);
    inv.push({ label: T("SPF", "SPF"), values: [spfRecs[0]] });
    if (spf.invalid.length) {
      f.push({
        id: "mail.spf.syntax", cat: "mail", status: "fail", sev: "H",
        title: T("Erreur de syntaxe dans le SPF", "Syntax error in SPF"),
        detail: T("Un terme non reconnu rend l'enregistrement invalide (erreur permanente) : SPF ne protège plus.", "An unrecognised term makes the record invalid (permanent error): SPF no longer protects."),
        fix: T("Corriger ou retirer les termes signalés.", "Fix or remove the flagged terms."),
        evidence: spf.invalid,
      });
    } else {
      f.push({ id: "mail.spf.syntax", cat: "mail", status: "pass", sev: "H", title: T("SPF unique et syntaxe valide", "Single SPF record with valid syntax"), evidence: spfRecs });
    }

    const all = spf.terms.find((t) => !t.modifier && t.name === "all");
    const redirect = spf.terms.find((t) => t.modifier && t.name === "redirect");
    spfAllQ = all?.qualifier ?? (redirect ? "redirect" : null);
    if (all?.qualifier === "+") {
      f.push({
        id: "mail.spf.all", cat: "mail", status: "fail", sev: "C",
        title: T("SPF « +all » : tout le monde peut envoyer", "SPF \"+all\": anyone may send"),
        detail: T("+all autorise n'importe quel serveur au monde à envoyer au nom du domaine. C'est pire que pas de SPF du tout.", "+all authorises any server in the world to send on behalf of the domain. It is worse than no SPF at all."),
        fix: spfFix,
        evidence: spfRecs,
      });
    } else if (all?.qualifier === "?" || (!all && !redirect)) {
      f.push({
        id: "mail.spf.all", cat: "mail", status: "fail", sev: "M",
        title: T("SPF sans règle finale stricte", "SPF without a strict final rule"),
        detail: T("Sans « -all » ni « ~all », un serveur non listé reste « neutre » : le SPF n'empêche pas l'usurpation.", "Without \"-all\" or \"~all\", an unlisted server stays \"neutral\": SPF does not prevent spoofing."),
        fix: T("Terminer l'enregistrement par -all (ou ~all le temps de vérifier les expéditeurs).", "End the record with -all (or ~all while you check your senders)."),
        evidence: spfRecs,
      });
    } else {
      f.push({ id: "mail.spf.all", cat: "mail", status: "pass", sev: "M", title: all?.qualifier === "-" ? T("SPF strict (-all)", "Strict SPF (-all)") : all ? T("SPF en « ~all » (échec souple)", "SPF with \"~all\" (soft fail)") : T("SPF délégué par redirect=", "SPF delegated via redirect="), evidence: spfRecs });
    }

    const walk: SpfWalk = { lookups: 0, voids: [], errors: [], tree: [] };
    await walkSpf(r, spf, 0, new Set([domain]), walk);
    if (walk.lookups > 10) {
      f.push({
        id: "mail.spf.lookups", cat: "mail", status: "fail", sev: "H",
        title: T(`SPF : ${walk.lookups} requêtes DNS (limite 10)`, `SPF: ${walk.lookups} DNS lookups (limit 10)`),
        detail: T("Au-delà de 10 requêtes, les destinataires renvoient une erreur permanente : le SPF est ignoré, et les e-mails légitimes peuvent être rejetés.", "Beyond 10 lookups, receivers return a permanent error: SPF is ignored, and legitimate email may be rejected."),
        fix: T("Retirer les include inutiles, remplacer certains include par des plages ip4/ip6, ou déléguer l'envoi en masse à un sous-domaine.", "Remove unneeded includes, replace some includes with ip4/ip6 ranges, or move bulk sending to a subdomain."),
        evidence: walk.tree,
      });
    } else if (walk.lookups >= 8) {
      f.push({
        id: "mail.spf.lookups", cat: "mail", status: "warn", sev: "L",
        title: T(`SPF : ${walk.lookups} requêtes DNS sur 10`, `SPF: ${walk.lookups} of 10 DNS lookups`),
        detail: T("Proche de la limite : l'ajout d'un service ou un changement chez un fournisseur peut la faire dépasser.", "Close to the limit: adding a service or a change at a provider may push it over."),
        fix: T("Faire le ménage dans les include avant d'en ajouter.", "Clean up the includes before adding more."),
        evidence: walk.tree,
      });
    } else {
      f.push({ id: "mail.spf.lookups", cat: "mail", status: "pass", sev: "H", title: T(`SPF : ${walk.lookups} requête(s) DNS sur 10`, `SPF: ${walk.lookups} of 10 DNS lookups`), evidence: walk.tree.length ? walk.tree : undefined });
    }
    if (walk.voids.length || walk.errors.length) {
      f.push({
        id: "mail.spf.void", cat: "mail", status: "fail", sev: "H",
        title: T("SPF : include vers un domaine sans SPF", "SPF: include pointing to a domain without SPF"),
        detail: T("Un include qui ne trouve pas d'enregistrement SPF provoque une erreur permanente : tout le SPF est invalidé. Souvent un fournisseur abandonné.", "An include that finds no SPF record causes a permanent error: the whole SPF is invalidated. Often an abandoned provider."),
        fix: T("Retirer ou corriger ces include.", "Remove or fix these includes."),
        evidence: [...walk.voids, ...walk.errors],
      });
    }
    if (spf.terms.some((t) => t.name === "ptr")) {
      f.push({
        id: "mail.spf.ptr", cat: "mail", status: "warn", sev: "L",
        title: T("Mécanisme « ptr » dans le SPF", "\"ptr\" mechanism in SPF"),
        detail: T("Déconseillé par la RFC 7208 : lent, peu fiable, et ignoré par certains destinataires.", "Discouraged by RFC 7208: slow, unreliable, and ignored by some receivers."),
        fix: T("Le remplacer par des plages ip4/ip6 ou des include.", "Replace it with ip4/ip6 ranges or includes."),
      });
    }
    const wide = spf.terms.filter((t) => (t.name === "ip4" && spfPrefix(t) < 16) || (t.name === "ip6" && spfPrefix(t) < 32));
    if (wide.length) {
      f.push({
        id: "mail.spf.wide", cat: "mail", status: "fail", sev: "M",
        title: T("SPF : plages d'adresses trop larges", "SPF: address ranges too wide"),
        detail: T("Ces plages autorisent des dizaines de milliers d'adresses, dont beaucoup ne vous appartiennent pas.", "These ranges authorise tens of thousands of addresses, many of which are not yours."),
        fix: T("Restreindre aux adresses réellement utilisées par vos serveurs d'envoi.", "Restrict to the addresses your sending servers actually use."),
        evidence: wide.map((t) => `${t.name}:${t.value}`),
      });
    }
  }

  /* --- DMARC (sur le domaine, sinon hérité du domaine organisationnel) --- */
  let dmarcName = `_dmarc.${domain}`;
  let dmarcRecs = (await r.query(dmarcName, "TXT")).answers.map((x) => txtData(x.data)).filter(isDmarc);
  let inherited = false;
  if (!dmarcRecs.length && org !== domain) {
    dmarcName = `_dmarc.${org}`;
    dmarcRecs = (await r.query(dmarcName, "TXT")).answers.map((x) => txtData(x.data)).filter(isDmarc);
    inherited = dmarcRecs.length > 0;
  }
  const dmarcFix = T(`${dmarcName}. TXT "v=DMARC1; p=quarantine; rua=mailto:dmarc@${org}"\nPuis passer à p=reject une fois les rapports vérifiés.`, `${dmarcName}. TXT "v=DMARC1; p=quarantine; rua=mailto:dmarc@${org}"\nThen move to p=reject once the reports are checked.`);
  let dmarcPolicy: string | null = null;
  if (!dmarcRecs.length) {
    f.push({
      id: "mail.dmarc", cat: "mail", status: "fail", sev: "H",
      title: T("Aucune politique DMARC", "No DMARC policy"),
      detail: T("Sans DMARC, les destinataires ne savent pas quoi faire d'un e-mail qui usurpe votre domaine, et vous n'en êtes jamais informé.", "Without DMARC, receivers do not know what to do with email spoofing your domain, and you are never told."),
      fix: hasMail ? dmarcFix : T(`${dmarcName}. TXT "v=DMARC1; p=reject"`, `${dmarcName}. TXT "v=DMARC1; p=reject"`),
    });
  } else if (dmarcRecs.length > 1) {
    f.push({
      id: "mail.dmarc", cat: "mail", status: "fail", sev: "H",
      title: T("Plusieurs enregistrements DMARC", "Several DMARC records"),
      detail: T("Avec plusieurs enregistrements, DMARC est ignoré.", "With several records, DMARC is ignored."),
      fix: T("N'en garder qu'un.", "Keep only one."),
      evidence: dmarcRecs,
    });
  } else {
    const tags = parseTags(dmarcRecs[0]);
    inv.push({ label: T(inherited ? "DMARC (hérité)" : "DMARC", inherited ? "DMARC (inherited)" : "DMARC"), values: [`${dmarcName}: ${dmarcRecs[0]}`] });
    const p = (inherited ? tags.get("sp") ?? tags.get("p") : tags.get("p"))?.toLowerCase() ?? "";
    dmarcPolicy = p;
    if (p === "reject" || p === "quarantine") {
      f.push({ id: "mail.dmarc", cat: "mail", status: "pass", sev: "H", title: T(`DMARC appliqué (p=${p})`, `DMARC enforced (p=${p})`), evidence: dmarcRecs });
    } else if (p === "none") {
      f.push({
        id: "mail.dmarc", cat: "mail", status: "fail", sev: "M",
        title: T("DMARC en observation seulement (p=none)", "DMARC in monitoring mode only (p=none)"),
        detail: T("p=none collecte des rapports mais laisse passer les e-mails usurpés. Utile quelques semaines, pas comme état final.", "p=none collects reports but lets spoofed email through. Useful for a few weeks, not as an end state."),
        fix: T("Analyser les rapports, corriger SPF/DKIM des expéditeurs légitimes, puis passer à p=quarantine puis p=reject.", "Review the reports, fix SPF/DKIM for legitimate senders, then move to p=quarantine and then p=reject."),
        evidence: dmarcRecs,
      });
    } else {
      f.push({
        id: "mail.dmarc", cat: "mail", status: "fail", sev: "H",
        title: T("DMARC invalide (politique p= absente ou inconnue)", "Invalid DMARC (p= policy missing or unknown)"),
        detail: T("Sans p= valide, l'enregistrement est ignoré.", "Without a valid p=, the record is ignored."),
        fix: dmarcFix,
        evidence: dmarcRecs,
      });
    }
    const sp = tags.get("sp")?.toLowerCase();
    if (!inherited && sp === "none" && (p === "reject" || p === "quarantine")) {
      f.push({
        id: "mail.dmarc.sp", cat: "mail", status: "warn", sev: "M",
        title: T("Sous-domaines non protégés (sp=none)", "Subdomains not protected (sp=none)"),
        detail: T("Le domaine principal est protégé, mais n'importe quel sous-domaine (factures.votre-domaine…) peut être usurpé.", "The main domain is protected, but any subdomain (invoices.your-domain…) can be spoofed."),
        fix: T("Retirer sp=none ou le passer à sp=reject.", "Remove sp=none or set sp=reject."),
      });
    }
    const pct = tags.get("pct");
    if (pct && +pct < 100) {
      f.push({
        id: "mail.dmarc.pct", cat: "mail", status: "warn", sev: "L",
        title: T(`DMARC appliqué à ${pct} % des e-mails seulement`, `DMARC applied to only ${pct}% of email`),
        detail: T("Le reste des e-mails usurpés est traité comme avec p=none.", "The rest of the spoofed email is handled as with p=none."),
        fix: T("Monter pct à 100 (ou retirer pct).", "Raise pct to 100 (or remove pct)."),
      });
    }
    if (!tags.get("rua")) {
      f.push({
        id: "mail.dmarc.rua", cat: "mail", status: "warn", sev: "L",
        title: T("DMARC sans rapports (rua)", "DMARC without reports (rua)"),
        detail: T("Sans rapports agrégés, impossible de voir qui envoie au nom du domaine, ni de détecter une campagne d'usurpation.", "Without aggregate reports, you cannot see who sends on behalf of the domain or detect a spoofing campaign."),
        fix: T(`Ajouter rua=mailto:dmarc@${org} (ou l'adresse d'un service d'analyse).`, `Add rua=mailto:dmarc@${org} (or a reporting service's address).`),
      });
    }
    // Rapports envoyés à un autre domaine : celui-ci doit l'accepter (RFC 7489 §7.1).
    const ext = dmarcReportDomains(tags).filter((d) => orgDomain(d) !== org);
    const unauth: string[] = [];
    for (const d of ext) {
      const res = await r.query(`${org}._report._dmarc.${d}`, "TXT");
      if (!res.answers.map((x) => txtData(x.data)).some(isDmarc)) unauth.push(d);
    }
    if (unauth.length) {
      f.push({
        id: "mail.dmarc.ext", cat: "mail", status: "warn", sev: "L",
        title: T("Destinataire de rapports DMARC non autorisé", "DMARC report destination not authorised"),
        detail: T("Les rapports partent vers un autre domaine qui n'a pas publié d'autorisation : la plupart des destinataires ne les enverront pas.", "Reports go to another domain that has not published an authorisation: most receivers will not send them."),
        fix: T(`Le domaine destinataire doit publier :\n${org}._report._dmarc.<domaine>. TXT "v=DMARC1"`, `The destination domain must publish:\n${org}._report._dmarc.<domain>. TXT "v=DMARC1"`),
        evidence: unauth,
      });
    }
  }

  // ~all reste acceptable quand DMARC est appliqué ; sinon on recommande -all.
  if (spfAllQ === "~" && dmarcPolicy !== "reject" && dmarcPolicy !== "quarantine") {
    f.push({
      id: "mail.spf.soft", cat: "mail", status: "warn", sev: "L",
      title: T("SPF « ~all » sans DMARC appliqué", "SPF \"~all\" without enforced DMARC"),
      detail: T("Un échec souple ne fait que marquer l'e-mail : sans DMARC en quarantine/reject, l'usurpation passe souvent.", "A soft fail only marks the email: without DMARC at quarantine/reject, spoofing often gets through."),
      fix: T("Appliquer DMARC, ou passer le SPF en -all.", "Enforce DMARC, or switch SPF to -all."),
    });
  }

  if (!hasMail) return { findings: f, inventory: inv, mtaSts: false };

  /* --- DKIM : sonde de sélecteurs courants --- */
  const dk = await Promise.all(
    DKIM_SELECTORS.map(async (s) => {
      const res = await r.query(`${s}._domainkey.${domain}`, "TXT");
      const rec = res.answers.map((x) => txtData(x.data)).find((t) => /(^|;)\s*(v=DKIM1|p=|k=)/i.test(t));
      return rec ? { s, rec } : null;
    }),
  );
  const found = dk.filter((x): x is { s: string; rec: string } => !!x);
  if (!found.length) {
    f.push({
      id: "mail.dkim", cat: "mail", status: "info", sev: "I",
      title: T("Aucune clé DKIM trouvée parmi les sélecteurs courants", "No DKIM key found among common selectors"),
      detail: T(`Les sélecteurs DKIM ne sont pas listables : ${DKIM_SELECTORS.length} noms courants ont été essayés. Une absence ne prouve pas que DKIM manque ; le vérifier dans l'en-tête d'un e-mail envoyé (DKIM-Signature: s=…).`, `DKIM selectors cannot be listed: ${DKIM_SELECTORS.length} common names were tried. Absence does not prove DKIM is missing; check a sent email's header (DKIM-Signature: s=…).`),
    });
  } else {
    inv.push({ label: T("Sélecteurs DKIM trouvés", "DKIM selectors found"), values: found.map((x) => x.s) });
    const weak: string[] = [];
    const mid: string[] = [];
    const test: string[] = [];
    for (const { s, rec } of found) {
      const tags = parseTags(rec);
      const p = tags.get("p") ?? "";
      if (tags.get("t")?.split(":").includes("y")) test.push(s);
      if (!p || (tags.get("k") ?? "rsa").toLowerCase() !== "rsa") continue;
      const bits = rsaBits(p);
      if (bits !== null && bits < 1024) weak.push(`${s} (${bits} bits)`);
      else if (bits === 1024) mid.push(`${s} (1024 bits)`);
    }
    if (weak.length) {
      f.push({
        id: "mail.dkim", cat: "mail", status: "fail", sev: "H",
        title: T("Clé DKIM trop courte", "DKIM key too short"),
        detail: T("Une clé RSA de moins de 1024 bits peut être cassée : un attaquant signerait des e-mails à votre nom.", "An RSA key under 1024 bits can be broken: an attacker could sign email in your name."),
        fix: T("Générer une clé de 2048 bits chez le fournisseur de messagerie et retirer l'ancienne.", "Generate a 2048-bit key at the email provider and remove the old one."),
        evidence: weak,
      });
    } else if (mid.length) {
      f.push({
        id: "mail.dkim", cat: "mail", status: "warn", sev: "M",
        title: T("Clé DKIM de 1024 bits", "1024-bit DKIM key"),
        detail: T("Encore acceptée, mais en dessous des recommandations actuelles (2048 bits).", "Still accepted, but below current recommendations (2048 bits)."),
        fix: T("Passer à une clé de 2048 bits lors de la prochaine rotation.", "Move to a 2048-bit key at the next rotation."),
        evidence: mid,
      });
    } else {
      f.push({ id: "mail.dkim", cat: "mail", status: "pass", sev: "H", title: T("Clé(s) DKIM publiée(s), taille correcte", "DKIM key(s) published, adequate size"), evidence: found.map((x) => x.s) });
    }
    if (test.length) {
      f.push({
        id: "mail.dkim.test", cat: "mail", status: "warn", sev: "L",
        title: T("DKIM en mode test (t=y)", "DKIM in test mode (t=y)"),
        detail: T("Les destinataires sont invités à ignorer les échecs de signature.", "Receivers are asked to ignore signature failures."),
        fix: T("Retirer t=y une fois la signature vérifiée.", "Remove t=y once signing is verified."),
        evidence: test,
      });
    }
  }

  /* --- MTA-STS, TLS-RPT, BIMI --- */
  const [sts, rpt, bimi] = await Promise.all([
    r.query(`_mta-sts.${domain}`, "TXT"),
    r.query(`_smtp._tls.${domain}`, "TXT"),
    r.query(`default._bimi.${domain}`, "TXT"),
  ]);
  const stsRec = sts.answers.map((x) => txtData(x.data)).find((t) => /^v=STSv1/i.test(t));
  f.push(stsRec
    ? { id: "mail.mtasts", cat: "mail", status: "pass", sev: "M", title: T("MTA-STS déclaré", "MTA-STS declared"), detail: T("Le fichier de politique (mode enforce) sera vérifié par l'analyse web.", "The policy file (enforce mode) will be checked by the web analysis."), evidence: [stsRec] }
    : {
      id: "mail.mtasts", cat: "mail", status: "fail", sev: "L",
      title: T("Pas de MTA-STS", "No MTA-STS"),
      detail: T("Sans MTA-STS, le chiffrement des e-mails entrants est optionnel : un attaquant placé sur le réseau peut le désactiver et lire les messages.", "Without MTA-STS, encryption of inbound email is optional: an on-path attacker can strip it and read messages."),
      fix: T(`1. Publier https://mta-sts.${domain}/.well-known/mta-sts.txt (version: STSv1, mode: testing puis enforce, mx: …, max_age: 604800)\n2. _mta-sts.${domain}. TXT "v=STSv1; id=20260101"`, `1. Publish https://mta-sts.${domain}/.well-known/mta-sts.txt (version: STSv1, mode: testing then enforce, mx: …, max_age: 604800)\n2. _mta-sts.${domain}. TXT "v=STSv1; id=20260101"`),
    });
  const rptRec = rpt.answers.map((x) => txtData(x.data)).find((t) => /^v=TLSRPTv1/i.test(t));
  f.push(rptRec
    ? { id: "mail.tlsrpt", cat: "mail", status: "pass", sev: "L", title: T("Rapports TLS (TLS-RPT) activés", "TLS reporting (TLS-RPT) enabled"), evidence: [rptRec] }
    : {
      id: "mail.tlsrpt", cat: "mail", status: "warn", sev: "L",
      title: T("Pas de rapports TLS (TLS-RPT)", "No TLS reporting (TLS-RPT)"),
      detail: T("Vous n'êtes pas prévenu quand des serveurs n'arrivent pas à vous joindre en TLS.", "You are not told when servers fail to reach you over TLS."),
      fix: T(`_smtp._tls.${domain}. TXT "v=TLSRPTv1; rua=mailto:tls-rapports@${org}"`, `_smtp._tls.${domain}. TXT "v=TLSRPTv1; rua=mailto:tls-reports@${org}"`),
    });
  const bimiRec = bimi.answers.map((x) => txtData(x.data)).find((t) => /^v=BIMI1/i.test(t));
  if (bimiRec) inv.push({ label: T("BIMI", "BIMI"), values: [bimiRec] });

  return { findings: f, inventory: inv, mtaSts: !!stsRec };
}
