/** Étape 2 : sous-domaines (journaux CT + résolution DoH), AC émettrices, et domaine enregistré (RDAP). */
import type { CtResult, RdapResult } from "./api-types";
import { Resolver } from "./doh";
import { isPrivateIp } from "./parse";
import { T, type Finding, type InventoryItem } from "./types";

/** Services dont un CNAME orphelin permet de reprendre le sous-domaine (liste inspirée de can-i-take-over-xyz). */
const TAKEOVER: [RegExp, string][] = [
  [/\.azurewebsites\.net$/, "Azure App Service"],
  [/\.cloudapp\.(net|azure\.com)$/, "Azure Cloud Services"],
  [/\.trafficmanager\.net$/, "Azure Traffic Manager"],
  [/\.blob\.core\.windows\.net$/, "Azure Blob Storage"],
  [/\.azureedge\.net$/, "Azure CDN"],
  [/\.azure-api\.net$/, "Azure API Management"],
  [/\.s3[.-]([a-z0-9-]+\.)?amazonaws\.com$|\.s3-website[.-]/, "Amazon S3"],
  [/\.elasticbeanstalk\.com$/, "AWS Elastic Beanstalk"],
  [/\.cloudfront\.net$/, "Amazon CloudFront"],
  [/\.herokuapp\.com$|\.herokudns\.com$/, "Heroku"],
  [/\.github\.io$/, "GitHub Pages"],
  [/\.gitlab\.io$/, "GitLab Pages"],
  [/\.netlify\.(app|com)$/, "Netlify"],
  [/\.vercel\.app$|\.now\.sh$/, "Vercel"],
  [/\.pantheonsite\.io$/, "Pantheon"],
  [/\.ghost\.io$/, "Ghost"],
  [/\.myshopify\.com$/, "Shopify"],
  [/\.zendesk\.com$/, "Zendesk"],
  [/\.readthedocs\.io$/, "Read the Docs"],
  [/\.surge\.sh$/, "Surge"],
  [/\.bitbucket\.io$/, "Bitbucket"],
  [/\.wordpress\.com$/, "WordPress.com"],
  [/\.webflow\.io$/, "Webflow"],
  [/\.wpengine\.com$/, "WP Engine"],
  [/\.fly\.dev$/, "Fly.io"],
  [/\.onrender\.com$/, "Render"],
  [/\.firebaseapp\.com$|\.web\.app$/, "Firebase Hosting"],
  [/\.appspot\.com$/, "Google App Engine"],
  [/\.helpscoutdocs\.com$/, "Help Scout"],
  [/\.helpjuice\.com$/, "Helpjuice"],
  [/\.uservoice\.com$/, "UserVoice"],
  [/\.freshdesk\.com$/, "Freshdesk"],
  [/\.statuspage\.io$/, "Statuspage"],
  [/\.unbouncepages\.com$/, "Unbounce"],
  [/\.cargocollective\.com$/, "Cargo"],
  [/\.ngrok\.io$/, "ngrok"],
];

const SENSITIVE = /^(vpn|sslvpn|rdp|rdweb|remote|citrix|ctx|owa|webmail|exchange|admin|administrateur|administrator|panel|cpanel|whm|plesk|webmin|phpmyadmin|pma|jenkins|ci|gitlab|git|svn|jira|confluence|grafana|kibana|elastic|prometheus|sonar|nexus|artifactory|portainer|rancher|k8s|kube|vault|staging|stage|preprod|pre-prod|recette|uat|dev|develop|test|testing|qa|demo|sandbox|old|legacy|backup|bak|beta|intranet|extranet|ftp|sftp|db|sql|mysql|mongo|redis)\d*$/;

/** Domaine CAA correspondant au nom d'organisation d'une AC (pour comparer aux CAA publiés). */
const CA_DOMAIN: [RegExp, string[]][] = [
  [/let'?s encrypt|isrg/i, ["letsencrypt.org"]],
  [/digicert|thawte|geotrust|rapidssl|symantec/i, ["digicert.com", "symantec.com", "thawte.com", "geotrust.com"]],
  [/sectigo|comodo|zerossl|usertrust/i, ["sectigo.com", "comodoca.com", "comodo.com", "usertrust.com", "zerossl.com"]],
  [/globalsign/i, ["globalsign.com"]],
  [/google trust/i, ["pki.goog"]],
  [/amazon/i, ["amazon.com", "amazontrust.com", "awstrust.com", "amazonaws.com"]],
  [/microsoft/i, ["microsoft.com"]],
  [/godaddy|starfield/i, ["godaddy.com", "starfieldtech.com"]],
  [/entrust/i, ["entrust.net"]],
  [/certigna|dhimyotis/i, ["certigna.fr", "certigna.com"]],
  [/harica/i, ["harica.gr"]],
  [/ssl\.com/i, ["ssl.com"]],
  [/buypass/i, ["buypass.com", "buypass.no"]],
  [/cloudflare/i, ["digicert.com", "letsencrypt.org", "pki.goog", "sectigo.com", "ssl.com"]],
];

const daysUntil = (iso: string) => Math.floor((Date.parse(iso.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`) - Date.now()) / 86_400_000);

export async function subdomainChecks(r: Resolver, domain: string, ct: CtResult, caaIssuers: string[] | null): Promise<{ findings: Finding[]; inventory: InventoryItem[] }> {
  const f: Finding[] = [];
  const inv: InventoryItem[] = [];
  const all = ct.names.filter((n) => !n.startsWith("*.") && n !== domain);
  const wildcards = ct.names.filter((n) => n.startsWith("*."));
  // Noms sensibles d'abord, puis les autres ; au plus 200 résolutions.
  const label = (n: string) => n.slice(0, -(domain.length + 1));
  const ordered = [...all.filter((n) => SENSITIVE.test(label(n).split(".")[0])), ...all.filter((n) => !SENSITIVE.test(label(n).split(".")[0]))].slice(0, 200);
  const res = await Promise.all(ordered.map(async (n) => ({ n, a: await r.query(n, "A") })));

  const live = res.filter((x) => x.a.answers.length);
  inv.push({
    label: T("Sous-domaines (journaux CT)", "Subdomains (CT logs)"),
    values: [
      T(`${all.length} nom(s) dans les certificats`, `${all.length} name(s) in certificates`),
      T(`${live.length} actif(s) aujourd'hui`, `${live.length} live today`),
      ...(ordered.length < all.length ? [T(`${ordered.length} vérifiés sur ${all.length}`, `${ordered.length} checked out of ${all.length}`)] : []),
      ...(ct.truncated ? [T("liste tronquée à 1000", "list truncated at 1000")] : []),
    ],
  });
  if (live.length) inv.push({ label: T("Sous-domaines actifs", "Live subdomains"), values: live.map((x) => x.n).slice(0, 60) });

  // CNAME orphelins.
  const dangling = res.filter((x) => x.a.cnames.length && x.a.status === 3);
  const takeover = dangling.map((x) => ({ ...x, svc: TAKEOVER.find(([re]) => re.test(x.a.cnames[x.a.cnames.length - 1]))?.[1] })).filter((x) => x.svc);
  const broken = dangling.filter((x) => !takeover.some((t) => t.n === x.n));
  if (takeover.length) {
    f.push({
      id: "sub.takeover", cat: "exposure", status: "fail", sev: "C",
      title: T("Sous-domaine exposé à une prise de contrôle", "Subdomain exposed to takeover"),
      detail: T("Ces sous-domaines pointent (CNAME) vers un service cloud qui n'existe plus. N'importe qui peut recréer ce service sous le même nom et publier son propre contenu sur votre sous-domaine : hameçonnage, vol de cookies, réputation.", "These subdomains point (CNAME) to a cloud service that no longer exists. Anyone can recreate that service under the same name and serve their own content on your subdomain: phishing, cookie theft, reputation damage."),
      fix: T("Supprimer immédiatement ces CNAME, ou recréer la ressource cloud correspondante.", "Remove these CNAME records immediately, or recreate the matching cloud resource."),
      evidence: takeover.map((x) => `${x.n} → ${x.a.cnames.join(" → ")}  (${x.svc}, NXDOMAIN)`),
    });
  } else if (ordered.length) {
    f.push({ id: "sub.takeover", cat: "exposure", status: "pass", sev: "C", title: T(`Aucun CNAME orphelin vers un service cloud (${ordered.length} noms vérifiés)`, `No dangling CNAME to a cloud service (${ordered.length} names checked)`) });
  }
  if (broken.length) {
    f.push({
      id: "sub.broken", cat: "exposure", status: "warn", sev: "M",
      title: T("CNAME pointant vers un nom inexistant", "CNAME pointing to a non-existent name"),
      detail: T("Enregistrements abandonnés : si le domaine cible est libre à l'achat, la prise de contrôle devient possible.", "Abandoned records: if the target domain can be registered, a takeover becomes possible."),
      fix: T("Supprimer ces enregistrements ou vérifier à qui appartient le domaine cible.", "Remove these records or check who owns the target domain."),
      evidence: broken.slice(0, 20).map((x) => `${x.n} → ${x.a.cnames.join(" → ")}`),
    });
  }

  // Noms sensibles exposés publiquement.
  const sensitive = live.filter((x) => SENSITIVE.test(label(x.n).split(".")[0]));
  if (sensitive.length) {
    f.push({
      id: "sub.sensitive", cat: "exposure", status: "warn", sev: "M",
      title: T(`${sensitive.length} service(s) sensible(s) exposé(s) sur Internet`, `${sensitive.length} sensitive service(s) exposed to the Internet`),
      detail: T("Accès distants, consoles d'administration et environnements de test sont les premières cibles des attaquants (identifiants volés, failles non corrigées). Indice tiré du nom seulement : à confirmer.", "Remote access, admin consoles and test environments are attackers' first targets (stolen credentials, unpatched flaws). A hint from the name only: to be confirmed."),
      fix: T("Placer ces services derrière un VPN ou un accès zero trust, imposer le MFA, et retirer du DNS public ce qui n'a pas à être joignable.", "Put these services behind a VPN or zero-trust access, enforce MFA, and remove from public DNS what need not be reachable."),
      evidence: sensitive.map((x) => `${x.n}  ${x.a.answers.map((a) => a.data).join(", ")}`).slice(0, 30),
    });
  }

  // Adresses internes.
  const priv = live.filter((x) => x.n !== `www.${domain}` && x.a.answers.some((a) => isPrivateIp(a.data))); // www : déjà couvert par dns.private
  if (priv.length) {
    f.push({
      id: "sub.private", cat: "exposure", status: "fail", sev: "M",
      title: T("Sous-domaines publiés avec des adresses internes", "Subdomains published with internal addresses"),
      detail: T("Le DNS public dévoile une partie du plan d'adressage interne.", "Public DNS reveals part of the internal addressing plan."),
      fix: T("Déplacer ces noms vers le DNS interne.", "Move these names to internal DNS."),
      evidence: priv.map((x) => `${x.n}  ${x.a.answers.map((a) => a.data).join(", ")}`).slice(0, 20),
    });
  }

  if (wildcards.length) inv.push({ label: T("Certificats joker", "Wildcard certificates"), values: wildcards.slice(0, 10) });

  // AC émettrices des 90 derniers jours vs CAA.
  const recent = ct.issuers.filter((i) => daysUntil(i.last) > -90);
  inv.push({ label: T("Autorités de certification observées", "Observed certificate authorities"), values: ct.issuers.map((i) => `${i.name} (${i.count})`).slice(0, 10) });
  if (caaIssuers && caaIssuers.length) {
    const unauthorised = recent.filter((i) => {
      const doms = CA_DOMAIN.find(([re]) => re.test(i.name))?.[1];
      return doms ? !doms.some((d) => caaIssuers.includes(d)) : false;
    });
    if (unauthorised.length) {
      f.push({
        id: "sub.caa", cat: "exposure", status: "warn", sev: "M",
        title: T("Certificats récents émis par une AC absente de la CAA", "Recent certificates issued by a CA missing from CAA"),
        detail: T("Soit la CAA a été ajoutée depuis, soit un service émet des certificats hors de la liste : un renouvellement échouera, ou une émission non prévue a eu lieu.", "Either CAA was added since, or a service issues certificates outside the list: a renewal will fail, or an unexpected issuance happened."),
        fix: T("Ajouter l'AC légitime à la CAA, ou enquêter sur ces certificats (crt.sh).", "Add the legitimate CA to CAA, or investigate these certificates (crt.sh)."),
        evidence: unauthorised.map((i) => `${i.name} — ${i.count} cert. — ${i.last.slice(0, 10)}`),
      });
    }
  }
  return { findings: f, inventory: inv };
}

export function rdapChecks(rdap: RdapResult): { findings: Finding[]; inventory: InventoryItem[] } {
  const f: Finding[] = [];
  const inv: InventoryItem[] = [];
  if (!rdap.found) {
    f.push({ id: "rdap", cat: "exposure", status: "info", sev: "I", title: T("Données d'enregistrement (RDAP) indisponibles pour cette extension", "Registration data (RDAP) unavailable for this TLD") });
    return { findings: f, inventory: inv };
  }
  inv.push({
    label: T("Enregistrement du domaine", "Domain registration"),
    values: [
      ...(rdap.registrar ? [rdap.registrar] : []),
      ...(rdap.created ? [T(`créé le ${rdap.created.slice(0, 10)}`, `created ${rdap.created.slice(0, 10)}`)] : []),
      ...(rdap.expires ? [T(`expire le ${rdap.expires.slice(0, 10)}`, `expires ${rdap.expires.slice(0, 10)}`)] : []),
    ],
  });
  if (rdap.expires) {
    const d = daysUntil(rdap.expires);
    if (d < 30) {
      f.push({
        id: "rdap.expiry", cat: "exposure", status: "fail", sev: "H",
        title: T(`Le domaine expire dans ${Math.max(d, 0)} jour(s)`, `The domain expires in ${Math.max(d, 0)} day(s)`),
        detail: T("Un domaine expiré coupe le site et la messagerie, et peut être racheté par un tiers qui recevra vos e-mails.", "An expired domain takes down the website and email, and can be bought by a third party who will receive your email."),
        fix: T("Renouveler maintenant et activer le renouvellement automatique.", "Renew now and enable auto-renewal."),
        evidence: [rdap.expires],
      });
    } else if (d < 60) {
      f.push({ id: "rdap.expiry", cat: "exposure", status: "warn", sev: "L", title: T(`Le domaine expire dans ${d} jours`, `The domain expires in ${d} days`), fix: T("Vérifier que le renouvellement automatique est actif.", "Check that auto-renewal is enabled."), evidence: [rdap.expires] });
    } else {
      f.push({ id: "rdap.expiry", cat: "exposure", status: "pass", sev: "H", title: T(`Domaine valide encore ${d} jours`, `Domain valid for another ${d} days`) });
    }
  }
  const locked = rdap.status.some((s) => /transfer ?prohibited/.test(s));
  f.push(locked
    ? { id: "rdap.lock", cat: "exposure", status: "pass", sev: "M", title: T("Domaine verrouillé contre le transfert", "Domain locked against transfer"), evidence: rdap.status }
    : {
      id: "rdap.lock", cat: "exposure", status: "warn", sev: "M",
      title: T("Pas de verrou de transfert sur le domaine", "No transfer lock on the domain"),
      detail: T("Sans verrou, un accès volé au compte du registrar suffit à transférer le domaine ailleurs.", "Without a lock, a stolen registrar account is enough to transfer the domain away."),
      fix: T("Activer le verrou de transfert (clientTransferProhibited) chez le registrar, et le MFA sur ce compte.", "Enable the transfer lock (clientTransferProhibited) at the registrar, and MFA on that account."),
      evidence: rdap.status.length ? rdap.status : undefined,
    });
  return { findings: f, inventory: inv };
}
