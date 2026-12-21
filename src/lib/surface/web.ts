/** Étape 3 : contrôles web (en-têtes, cookies, contenu, fichiers .well-known) et certificat (via CT). */
import type { CtResult, WebResult } from "./api-types";
import { T, type Finding, type InventoryItem } from "./types";

const SESSION_COOKIE = /sess|sid$|^sid|token|auth|jwt|login|remember|connect\.sid|jsessionid|phpsessid|aspsessionid|laravel_session|csrftoken|xsrf/i;
const SENSITIVE_PATH = /^\/?(admin|administrator|backup|backups|bak|old|private|secret|config|conf|sql|dump|db|database|\.git|\.env|\.svn|tmp|temp|logs?|staging|test|dev|api\/private|internal)\b/i;

const daysUntil = (iso: string) => Math.floor((Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`) - Date.now()) / 86_400_000);

/** Directive d'une CSP (null si absente). */
function cspDirective(csp: string, name: string): string | null {
  for (const part of csp.split(";")) {
    const [k, ...v] = part.trim().split(/\s+/);
    if (k?.toLowerCase() === name) return v.join(" ");
  }
  return null;
}

export function webChecks(domain: string, w: WebResult, ct: CtResult | null): { findings: Finding[]; inventory: InventoryItem[] } {
  const f: Finding[] = [];
  const inv: InventoryItem[] = [];
  const https = w.https;
  const httpFinal = w.http.chain[w.http.chain.length - 1];
  const httpsOk = !!https.status && !https.error;

  /* --- Certificat (dernier émis, via CT) : indépendant de la disponibilité du site --- */
  if (ct?.latest) {
    const d = daysUntil(ct.latest.notAfter);
    inv.push({ label: T("Dernier certificat émis (CT)", "Latest issued certificate (CT)"), values: [ct.latest.issuer, T(`expire le ${ct.latest.notAfter.slice(0, 10)}`, `expires ${ct.latest.notAfter.slice(0, 10)}`)] });
    if (d < 0) {
      f.push({
        id: "tls.expired", cat: "web", status: httpsOk ? "warn" : "fail", sev: "H",
        title: T("Aucun certificat récent valide dans les journaux CT", "No recent valid certificate in CT logs"),
        detail: T("Le certificat le plus récent émis pour le domaine a expiré. Si le site sert encore ce certificat, les navigateurs affichent une alerte de sécurité.", "The latest certificate issued for the domain has expired. If the site still serves it, browsers show a security warning."),
        fix: T("Renouveler le certificat et automatiser le renouvellement (ACME).", "Renew the certificate and automate renewal (ACME)."),
        evidence: [`${ct.latest.issuer} — notAfter ${ct.latest.notAfter}`],
      });
    } else if (d < 14) {
      f.push({
        id: "tls.expiry", cat: "web", status: "warn", sev: "H",
        title: T(`Certificat expirant dans ${d} jour(s)`, `Certificate expiring in ${d} day(s)`),
        detail: T("Un certificat renouvelé automatiquement l'est en général 30 jours avant l'échéance : le renouvellement semble bloqué.", "An automatically renewed certificate is usually renewed 30 days before expiry: renewal seems stuck."),
        fix: T("Vérifier le renouvellement (ACME, CAA, validation DNS/HTTP).", "Check renewal (ACME, CAA, DNS/HTTP validation)."),
        evidence: [`${ct.latest.issuer} — notAfter ${ct.latest.notAfter}`],
      });
    } else {
      f.push({ id: "tls.expiry", cat: "web", status: "pass", sev: "H", title: T(`Certificat valide encore ${d} jours`, `Certificate valid for another ${d} days`) });
    }
  }

  /* --- Pas de site web du tout --- */
  if (!httpsOk && (!httpFinal || w.http.error)) {
    if (https.error === "tls") {
      f.push({
        id: "web.https", cat: "web", status: "fail", sev: "H",
        title: T("HTTPS en erreur (certificat ou TLS invalide)", "HTTPS failing (invalid certificate or TLS)"),
        detail: T("La connexion chiffrée échoue : les visiteurs voient une alerte de sécurité ou ne peuvent pas se connecter.", "The encrypted connection fails: visitors see a security warning or cannot connect."),
        fix: T("Installer un certificat valide couvrant le domaine et www.", "Install a valid certificate covering the domain and www."),
      });
    } else {
      f.push({ id: "web.none", cat: "web", status: "info", sev: "I", title: T("Aucun site web joignable sur ce domaine", "No website reachable on this domain"), evidence: [https.error ?? w.http.error ?? "?"] });
    }
    return { findings: f, inventory: inv };
  }

  /* --- HTTPS et redirection --- */
  if (!httpsOk) {
    f.push({
      id: "web.https", cat: "web", status: "fail", sev: "H",
      title: T("Site accessible en HTTP seulement", "Site available over HTTP only"),
      detail: T("Sans HTTPS, tout ce qui transite (identifiants, formulaires, cookies) peut être lu ou modifié sur le réseau.", "Without HTTPS, everything in transit (credentials, forms, cookies) can be read or altered on the network."),
      fix: T("Activer HTTPS (certificat gratuit ACME) puis rediriger tout le HTTP.", "Enable HTTPS (free ACME certificate) then redirect all HTTP."),
      evidence: [https.error ?? `HTTPS ${https.status}`],
    });
  } else {
    inv.push({ label: T("Page d'accueil", "Home page"), values: [`${https.finalUrl} (${https.status})`] });
    const redirected = w.http.chain.some((h) => h.location?.startsWith("https://"));
    f.push(redirected || w.http.error
      ? { id: "web.redirect", cat: "web", status: "pass", sev: "H", title: T("HTTP redirigé vers HTTPS", "HTTP redirected to HTTPS"), evidence: w.http.chain.map((h) => `${h.status} ${h.url}${h.location ? ` → ${h.location}` : ""}`) }
      : {
        id: "web.redirect", cat: "web", status: "fail", sev: "H",
        title: T("Le HTTP n'est pas redirigé vers HTTPS", "HTTP is not redirected to HTTPS"),
        detail: T("Un visiteur qui tape l'adresse sans https:// reste sur une connexion en clair, interceptable.", "A visitor typing the address without https:// stays on a cleartext, interceptable connection."),
        fix: T("Rediriger tout le trafic HTTP vers HTTPS (301), puis activer HSTS.", "Redirect all HTTP traffic to HTTPS (301), then enable HSTS."),
        evidence: w.http.chain.map((h) => `${h.status} ${h.url}`),
      });
  }

  const hd = https.headers;
  if (httpsOk) {
    /* --- HSTS --- */
    const hsts = hd["strict-transport-security"];
    if (!hsts) {
      f.push({
        id: "web.hsts", cat: "web", status: "fail", sev: "M",
        title: T("Pas de HSTS", "No HSTS"),
        detail: T("Sans HSTS, la première visite peut être rabaissée en HTTP par un attaquant sur le réseau (SSL stripping).", "Without HSTS, the first visit can be downgraded to HTTP by an on-path attacker (SSL stripping)."),
        fix: T("Strict-Transport-Security: max-age=31536000; includeSubDomains", "Strict-Transport-Security: max-age=31536000; includeSubDomains"),
      });
    } else {
      const age = +(hsts.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? 0);
      if (age < 15552000) {
        f.push({ id: "web.hsts", cat: "web", status: "warn", sev: "L", title: T("HSTS trop court (moins de 6 mois)", "HSTS too short (under 6 months)"), fix: T("max-age=31536000 (1 an).", "max-age=31536000 (1 year)."), evidence: [hsts] });
      } else {
        f.push({ id: "web.hsts", cat: "web", status: "pass", sev: "M", title: T("HSTS actif", "HSTS enabled"), evidence: [hsts] });
      }
      if (!/includesubdomains/i.test(hsts)) {
        f.push({ id: "web.hsts.sub", cat: "web", status: "warn", sev: "L", title: T("HSTS sans includeSubDomains", "HSTS without includeSubDomains"), detail: T("Les sous-domaines restent exposés au rabaissement en HTTP.", "Subdomains remain exposed to HTTP downgrade."), fix: T("Ajouter includeSubDomains une fois tous les sous-domaines en HTTPS.", "Add includeSubDomains once all subdomains serve HTTPS."), evidence: [hsts] });
      }
    }

    /* --- CSP et cadrage --- */
    const csp = hd["content-security-policy"];
    if (!csp) {
      f.push(hd["content-security-policy-report-only"]
        ? { id: "web.csp", cat: "web", status: "warn", sev: "L", title: T("CSP en mode rapport seulement", "CSP in report-only mode"), detail: T("La politique est observée mais pas appliquée.", "The policy is monitored but not enforced."), fix: T("Passer en Content-Security-Policy une fois les rapports propres.", "Switch to Content-Security-Policy once reports are clean."), evidence: [hd["content-security-policy-report-only"]] }
        : {
          id: "web.csp", cat: "web", status: "fail", sev: "M",
          title: T("Pas de politique de sécurité du contenu (CSP)", "No Content Security Policy (CSP)"),
          detail: T("La CSP est la principale protection contre l'injection de scripts (XSS) et le vol de données par des scripts tiers compromis.", "CSP is the main protection against script injection (XSS) and data theft through compromised third-party scripts."),
          fix: T("Commencer par Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' <tiers>; object-src 'none'; base-uri 'none'; frame-ancestors 'none', puis l'appliquer.", "Start with Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' <third parties>; object-src 'none'; base-uri 'none'; frame-ancestors 'none', then enforce it."),
        });
    } else {
      const script = cspDirective(csp, "script-src") ?? cspDirective(csp, "default-src") ?? "";
      const weak = [/'unsafe-inline'/.test(script) && !/'nonce-|'sha(256|384|512)-|'strict-dynamic'/.test(script) ? "'unsafe-inline'" : "", /'unsafe-eval'/.test(script) ? "'unsafe-eval'" : "", /(^|\s)(\*|https?:|data:)(\s|$)/.test(script) ? "*, https:, data:" : ""].filter(Boolean);
      f.push(weak.length
        ? { id: "web.csp", cat: "web", status: "warn", sev: "L", title: T("CSP présente mais permissive pour les scripts", "CSP present but permissive for scripts"), detail: T("Ces valeurs laissent passer la plupart des injections de script.", "These values let most script injections through."), fix: T("Remplacer 'unsafe-inline' par des nonces ou des empreintes, retirer 'unsafe-eval' et les sources génériques.", "Replace 'unsafe-inline' with nonces or hashes, remove 'unsafe-eval' and generic sources."), evidence: [...weak, csp.slice(0, 400)] }
        : { id: "web.csp", cat: "web", status: "pass", sev: "M", title: T("CSP appliquée", "CSP enforced"), evidence: [csp.slice(0, 400)] });
    }
    const framing = hd["x-frame-options"] || (csp && cspDirective(csp, "frame-ancestors"));
    f.push(framing
      ? { id: "web.frame", cat: "web", status: "pass", sev: "M", title: T("Protection contre l'intégration en iframe (clickjacking)", "Protection against framing (clickjacking)") }
      : { id: "web.frame", cat: "web", status: "fail", sev: "M", title: T("Site intégrable dans une iframe (clickjacking)", "Site can be framed (clickjacking)"), detail: T("Une page piégée peut afficher votre site en transparence et faire cliquer l'utilisateur à son insu.", "A trap page can overlay your site invisibly and make users click without knowing."), fix: T("Content-Security-Policy: frame-ancestors 'self' (ou X-Frame-Options: DENY).", "Content-Security-Policy: frame-ancestors 'self' (or X-Frame-Options: DENY).") });

    /* --- Autres en-têtes --- */
    if (!/nosniff/i.test(hd["x-content-type-options"] ?? "")) f.push({ id: "web.xcto", cat: "web", status: "fail", sev: "L", title: T("X-Content-Type-Options absent", "X-Content-Type-Options missing"), fix: T("X-Content-Type-Options: nosniff", "X-Content-Type-Options: nosniff") });
    else f.push({ id: "web.xcto", cat: "web", status: "pass", sev: "L", title: T("X-Content-Type-Options: nosniff", "X-Content-Type-Options: nosniff") });
    if (!hd["referrer-policy"]) f.push({ id: "web.referrer", cat: "web", status: "warn", sev: "L", title: T("Referrer-Policy absente", "Referrer-Policy missing"), detail: T("Les adresses complètes des pages (avec paramètres) peuvent fuiter vers les sites tiers.", "Full page URLs (with parameters) can leak to third-party sites."), fix: T("Referrer-Policy: strict-origin-when-cross-origin", "Referrer-Policy: strict-origin-when-cross-origin") });
    else f.push({ id: "web.referrer", cat: "web", status: "pass", sev: "L", title: T("Referrer-Policy définie", "Referrer-Policy set"), evidence: [hd["referrer-policy"]] });
    if (!hd["permissions-policy"]) f.push({ id: "web.permissions", cat: "web", status: "warn", sev: "L", title: T("Permissions-Policy absente", "Permissions-Policy missing"), fix: T("Permissions-Policy: camera=(), microphone=(), geolocation=()", "Permissions-Policy: camera=(), microphone=(), geolocation=()") });
    if (!hd["cross-origin-opener-policy"]) f.push({ id: "web.coop", cat: "web", status: "warn", sev: "L", title: T("Cross-Origin-Opener-Policy absente", "Cross-Origin-Opener-Policy missing"), detail: T("Isole la fenêtre des pages ouvertes depuis un autre site (attaques par fenêtre ouvrante, fuites inter-sites).", "Isolates the window from pages opened by another site (opener attacks, cross-site leaks)."), fix: T("Cross-Origin-Opener-Policy: same-origin", "Cross-Origin-Opener-Policy: same-origin") });

    /* --- Divulgation de versions --- */
    const leaks = [
      hd["server"] && /\d/.test(hd["server"]) ? `Server: ${hd["server"]}` : "",
      hd["x-powered-by"] ? `X-Powered-By: ${hd["x-powered-by"]}` : "",
      hd["x-aspnet-version"] ? `X-AspNet-Version: ${hd["x-aspnet-version"]}` : "",
      hd["x-aspnetmvc-version"] ? `X-AspNetMvc-Version: ${hd["x-aspnetmvc-version"]}` : "",
      https.html?.generator && /\d/.test(https.html.generator) ? `<meta name="generator" content="${https.html.generator}">` : "",
    ].filter(Boolean);
    f.push(leaks.length
      ? { id: "web.versions", cat: "web", status: "fail", sev: "L", title: T("Versions logicielles affichées publiquement", "Software versions disclosed publicly"), detail: T("Un attaquant retrouve en une requête les failles connues de ces versions. Les masquer ne corrige rien, mais retarde le ciblage automatique : vérifier surtout qu'elles sont à jour.", "An attacker can look up known flaws for these versions in one request. Hiding them fixes nothing but slows automated targeting: above all, check they are up to date."), fix: T("Masquer les numéros de version (ServerTokens Prod, expose_php Off, suppression du meta generator) et mettre à jour.", "Hide version numbers (ServerTokens Prod, expose_php Off, remove the generator meta) and update."), evidence: leaks }
      : { id: "web.versions", cat: "web", status: "pass", sev: "L", title: T("Pas de version logicielle affichée", "No software version disclosed") });
    const tech = [hd["server"], hd["x-powered-by"], https.html?.generator].filter((x): x is string => !!x);
    if (tech.length) inv.push({ label: T("Technologies visibles", "Visible technologies"), values: tech });

    /* --- Cookies --- */
    const cookies = https.cookies;
    if (cookies.length) {
      inv.push({ label: T("Cookies posés à la première visite", "Cookies set on first visit"), values: cookies.map((c) => c.name) });
      const insecure = cookies.filter((c) => !c.secure);
      const noHttpOnly = cookies.filter((c) => SESSION_COOKIE.test(c.name) && !c.httpOnly);
      const noSameSite = cookies.filter((c) => !c.sameSite);
      if (insecure.length || noHttpOnly.length) {
        f.push({
          id: "web.cookies", cat: "web", status: "fail", sev: "M",
          title: T("Cookies sans attributs de sécurité", "Cookies without security attributes"),
          detail: T("Sans Secure, le cookie peut partir en clair ; sans HttpOnly, un script injecté peut voler la session.", "Without Secure, the cookie can be sent in cleartext; without HttpOnly, an injected script can steal the session."),
          fix: T("Set-Cookie: <nom>=…; Secure; HttpOnly; SameSite=Lax (préfixe __Host- pour les cookies de session).", "Set-Cookie: <name>=…; Secure; HttpOnly; SameSite=Lax (__Host- prefix for session cookies)."),
          evidence: [...insecure.map((c) => `${c.name} : Secure ✗`), ...noHttpOnly.map((c) => `${c.name} : HttpOnly ✗`)],
        });
      } else if (noSameSite.length) {
        f.push({ id: "web.cookies", cat: "web", status: "warn", sev: "L", title: T("Cookies sans SameSite explicite", "Cookies without explicit SameSite"), fix: T("Ajouter SameSite=Lax (ou Strict).", "Add SameSite=Lax (or Strict)."), evidence: noSameSite.map((c) => c.name) });
      } else {
        f.push({ id: "web.cookies", cat: "web", status: "pass", sev: "M", title: T("Cookies correctement protégés", "Cookies properly protected") });
      }
    }

    /* --- CORS --- */
    if (hd["access-control-allow-origin"] === "*" && /true/i.test(hd["access-control-allow-credentials"] ?? "")) {
      f.push({ id: "web.cors", cat: "web", status: "fail", sev: "H", title: T("CORS ouvert à tous avec identifiants", "CORS open to everyone with credentials"), fix: T("Limiter Access-Control-Allow-Origin aux origines de confiance.", "Restrict Access-Control-Allow-Origin to trusted origins."), evidence: [`ACAO: *`, `ACAC: ${hd["access-control-allow-credentials"]}`] });
    }

    /* --- Contenu de la page d'accueil --- */
    const html = https.html;
    if (html) {
      if (html.insecureForms) f.push({ id: "web.forms", cat: "web", status: "fail", sev: "H", title: T("Formulaire envoyé en HTTP", "Form submitted over HTTP"), detail: T("Les données saisies (identifiants, coordonnées) partent en clair.", "Entered data (credentials, contact details) is sent in cleartext."), fix: T("Faire pointer l'action des formulaires vers une URL https://.", "Point form actions to an https:// URL."), evidence: [`${html.insecureForms}`] });
      if (html.mixed.length) f.push({ id: "web.mixed", cat: "web", status: "fail", sev: "M", title: T("Contenu mixte (ressources chargées en HTTP)", "Mixed content (resources loaded over HTTP)"), detail: T("Une ressource en clair dans une page HTTPS peut être remplacée sur le réseau ; les navigateurs bloquent ou dégradent la page.", "A cleartext resource in an HTTPS page can be swapped on the network; browsers block it or degrade the page."), fix: T("Charger toutes les ressources en https://.", "Load every resource over https://."), evidence: html.mixed });
      const third = [...new Set(html.scripts.map((s) => s.host))];
      const noSri = [...new Set(html.scripts.filter((s) => !s.sri).map((s) => s.host))];
      if (third.length) inv.push({ label: T("Scripts tiers chargés", "Third-party scripts loaded"), values: third });
      if (noSri.length) {
        f.push({
          id: "web.sri", cat: "web", status: "warn", sev: "L",
          title: T(`${noSri.length} domaine(s) tiers chargent des scripts sans contrôle d'intégrité`, `${noSri.length} third-party domain(s) load scripts without integrity checks`),
          detail: T("Si l'un de ces fournisseurs est compromis, son script s'exécute sur votre site avec les mêmes droits que le vôtre (cas Polyfill.io, 2024).", "If one of these providers is compromised, its script runs on your site with the same rights as yours (Polyfill.io case, 2024)."),
          fix: T("Héberger les scripts vous-même ou ajouter integrity=\"sha384-…\" crossorigin=\"anonymous\" pour les fichiers versionnés.", "Self-host the scripts or add integrity=\"sha384-…\" crossorigin=\"anonymous\" for versioned files."),
          evidence: noSri,
        });
      }
    }
  }

  /* --- www --- */
  if (w.www.error && w.www.error !== "not_public") {
    f.push({ id: "web.www", cat: "web", status: "info", sev: "I", title: T(`www.${domain} ne répond pas`, `www.${domain} does not respond`), detail: T("Les visiteurs qui tapent www. tombent sur une erreur.", "Visitors typing www. get an error."), evidence: [w.www.error] });
  }

  /* --- security.txt --- */
  const st = w.securityTxt;
  if (st.status === 200 && st.body && /^contact:/im.test(st.body)) {
    const exp = st.body.match(/^expires:\s*(.+)$/im)?.[1]?.trim();
    if (exp && daysUntil(exp) < 0) f.push({ id: "web.securitytxt", cat: "web", status: "warn", sev: "L", title: T("security.txt expiré", "security.txt expired"), detail: T("Le champ Expires est dépassé : les chercheurs peuvent considérer le contact comme obsolète.", "The Expires field has passed: researchers may treat the contact as stale."), fix: T("Mettre à jour Expires (moins d'un an).", "Update Expires (less than a year ahead)."), evidence: [exp] });
    else f.push({ id: "web.securitytxt", cat: "web", status: "pass", sev: "L", title: T("security.txt publié", "security.txt published"), evidence: st.body.split("\n").filter((l) => /^(contact|expires|policy|encryption):/i.test(l)).slice(0, 6) });
  } else {
    f.push({
      id: "web.securitytxt", cat: "web", status: "fail", sev: "L",
      title: T("Pas de security.txt", "No security.txt"),
      detail: T("Une personne qui découvre une faille n'a aucun moyen officiel de vous prévenir (RFC 9116).", "Someone who finds a flaw has no official way to tell you (RFC 9116)."),
      fix: T(`Publier https://${domain}/.well-known/security.txt :\nContact: mailto:securite@${domain}\nExpires: ${new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z\nPreferred-Languages: fr, en`, `Publish https://${domain}/.well-known/security.txt:\nContact: mailto:security@${domain}\nExpires: ${new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z\nPreferred-Languages: en`),
    });
  }

  /* --- robots.txt : chemins révélateurs --- */
  if (w.robots.status === 200 && w.robots.body) {
    const paths = w.robots.body.split("\n").map((l) => l.match(/^\s*disallow:\s*(\S+)/i)?.[1]).filter((p): p is string => !!p && SENSITIVE_PATH.test(p));
    if (paths.length) f.push({ id: "web.robots", cat: "web", status: "info", sev: "I", title: T("robots.txt signale des chemins sensibles", "robots.txt points at sensitive paths"), detail: T("robots.txt est public : il indique aux attaquants où chercher. Ces chemins doivent être protégés par authentification, pas seulement masqués aux moteurs.", "robots.txt is public: it tells attackers where to look. These paths must be protected by authentication, not just hidden from search engines."), evidence: [...new Set(paths)].slice(0, 15) });
  }

  return { findings: f, inventory: inv };
}

/** Politique MTA-STS (catégorie messagerie) : seulement si l'enregistrement _mta-sts existe. */
export function mtaStsPolicy(domain: string, w: WebResult): Finding | null {
  const p = w.mtaSts;
  const body = p.status === 200 ? p.body ?? "" : "";
  if (!/^version:\s*STSv1/im.test(body)) {
    return {
      id: "mail.mtasts.policy", cat: "mail", status: "fail", sev: "M",
      title: T("Politique MTA-STS inaccessible ou invalide", "MTA-STS policy unreachable or invalid"),
      detail: T("L'enregistrement _mta-sts annonce une politique, mais le fichier n'est pas servi correctement : MTA-STS est inopérant.", "The _mta-sts record announces a policy, but the file is not served correctly: MTA-STS is ineffective."),
      fix: T(`Servir https://mta-sts.${domain}/.well-known/mta-sts.txt en text/plain avec un certificat valide.`, `Serve https://mta-sts.${domain}/.well-known/mta-sts.txt as text/plain with a valid certificate.`),
      evidence: [p.error ?? `HTTP ${p.status ?? "?"}`],
    };
  }
  const mode = body.match(/^mode:\s*(\w+)/im)?.[1]?.toLowerCase();
  if (mode === "enforce") return { id: "mail.mtasts.policy", cat: "mail", status: "pass", sev: "M", title: T("MTA-STS en mode enforce", "MTA-STS in enforce mode"), evidence: body.trim().split("\n").slice(0, 6) };
  return {
    id: "mail.mtasts.policy", cat: "mail", status: "warn", sev: "L",
    title: T(`MTA-STS en mode « ${mode ?? "?"} »`, `MTA-STS in "${mode ?? "?"}" mode`),
    detail: T("En mode testing, les échecs sont seulement signalés : le chiffrement n'est pas encore imposé.", "In testing mode, failures are only reported: encryption is not enforced yet."),
    fix: T("Passer à mode: enforce après quelques semaines de rapports TLS-RPT sans erreur.", "Switch to mode: enforce after a few weeks of error-free TLS-RPT reports."),
    evidence: body.trim().split("\n").slice(0, 6),
  };
}
