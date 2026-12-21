/** Analyseurs purs (sans réseau) : domaine saisi, SPF, DMARC, CAA, clés DKIM, adresses IP. */

/**
 * Nom de domaine saisi (URL, adresse e-mail ou nom nu) → nom ASCII en minuscules, sans « www. ».
 * Retourne null si ce n'est pas un nom de domaine public plausible.
 */
export function normalizeDomain(input: string): { domain: string; strippedWww: boolean } | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (s.includes("@") && !s.includes("/")) s = s.slice(s.lastIndexOf("@") + 1);
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  let host: string;
  try {
    host = new URL(`http://${s}`).hostname;
  } catch {
    return null;
  }
  if (host.length > 253 || !host.includes(".")) return null;
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  const labels = host.split(".");
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels[labels.length - 1])) return null;
  const strippedWww = labels[0] === "www" && labels.length > 2;
  return { domain: strippedWww ? labels.slice(1).join(".") : host, strippedWww };
}

// Suffixes à deux niveaux les plus courants (liste volontairement courte, pas la Public Suffix List entière).
const TWO_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "co.nz", "co.jp", "ne.jp", "or.jp", "co.za", "com.br", "com.mx", "com.ar",
  "com.cn", "com.tw", "com.hk", "co.in", "co.kr", "com.sg", "com.tr", "co.il",
  "gouv.fr", "asso.fr", "nom.fr", "com.fr", "tm.fr", "gouv.qc.ca", "gc.ca",
]);

/** Domaine organisationnel approché (sert à DMARC et à l'attribution des fournisseurs). */
export function orgDomain(host: string): string {
  const l = host.split(".");
  if (l.length <= 2) return host;
  const last2 = l.slice(-2).join(".");
  if (TWO_LEVEL.has(last2) || TWO_LEVEL.has(l.slice(-3).join("."))) {
    const n = TWO_LEVEL.has(l.slice(-3).join(".")) ? 4 : 3;
    return l.slice(-n).join(".");
  }
  return last2;
}

/** Adresse non routable sur Internet (RFC 1918, boucle locale, lien local, CGNAT, ULA). */
export function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) return false;
  const [a, b] = p;
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/* ---------- SPF (RFC 7208) ---------- */

export type SpfQualifier = "+" | "-" | "~" | "?";
export interface SpfTerm {
  qualifier: SpfQualifier;
  /** Mécanisme (include, a, mx, ip4…) ou modificateur (redirect, exp). */
  name: string;
  value: string;
  modifier: boolean;
}
export interface Spf {
  terms: SpfTerm[];
  /** Termes non reconnus (erreur de syntaxe). */
  invalid: string[];
}

const SPF_MECHS = new Set(["all", "include", "a", "mx", "ptr", "ip4", "ip6", "exists"]);

export function isSpf(txt: string): boolean {
  return /^v=spf1(\s|$)/i.test(txt.trim());
}

export function parseSpf(txt: string): Spf {
  const terms: SpfTerm[] = [];
  const invalid: string[] = [];
  for (const raw of txt.trim().split(/\s+/).slice(1)) {
    if (!raw) continue;
    const mod = raw.match(/^([a-z][a-z0-9._-]*)=(.*)$/i);
    if (mod) {
      terms.push({ qualifier: "+", name: mod[1].toLowerCase(), value: mod[2], modifier: true });
      continue;
    }
    const m = raw.match(/^([+\-~?]?)([a-z0-9]+)(?:[:/](.*))?$/i);
    const name = m?.[2].toLowerCase();
    if (!m || !name || !SPF_MECHS.has(name)) {
      invalid.push(raw);
      continue;
    }
    const value = raw.slice(m[1].length + m[2].length).replace(/^:/, "");
    terms.push({ qualifier: (m[1] || "+") as SpfQualifier, name, value, modifier: false });
  }
  return { terms, invalid };
}

/** Mécanismes et modificateurs qui coûtent une requête DNS (limite de 10, RFC 7208 §4.6.4). */
export const SPF_LOOKUP = new Set(["include", "a", "mx", "ptr", "exists", "redirect"]);

/** Préfixe d'un ip4/ip6 (32 ou 128 par défaut). */
export function spfPrefix(term: SpfTerm): number {
  const m = term.value.match(/\/(\d+)$/);
  return m ? +m[1] : term.name === "ip6" ? 128 : 32;
}

/* ---------- DMARC (RFC 7489) ---------- */

export function parseTags(txt: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const part of txt.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    if (k && !tags.has(k)) tags.set(k, part.slice(i + 1).trim());
  }
  return tags;
}

export function isDmarc(txt: string): boolean {
  return /^v\s*=\s*DMARC1\s*(;|$)/i.test(txt.trim());
}

/** Domaines destinataires des rapports DMARC (rua/ruf), en minuscules. */
export function dmarcReportDomains(tags: Map<string, string>): string[] {
  const out = new Set<string>();
  for (const k of ["rua", "ruf"]) {
    for (const uri of (tags.get(k) ?? "").split(",")) {
      const m = uri.trim().match(/^mailto:[^@]+@([^!\s]+)/i);
      if (m) out.add(m[1].toLowerCase().replace(/\.$/, ""));
    }
  }
  return [...out];
}

/* ---------- CAA (RFC 8659) ---------- */

export interface Caa {
  flags: number;
  tag: string;
  value: string;
}

/** Accepte la forme présentée (0 issue "letsencrypt.org") et la forme générique RFC 3597 (\# 19 00 05 …). */
export function parseCaa(data: string): Caa | null {
  const d = data.trim();
  const generic = d.match(/^\\#\s+\d+\s+([0-9a-f\s]+)$/i);
  if (generic) {
    const bytes = generic[1].replace(/\s+/g, "").match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
    if (bytes.length < 2) return null;
    const len = bytes[1];
    const tag = String.fromCharCode(...bytes.slice(2, 2 + len));
    const value = String.fromCharCode(...bytes.slice(2 + len));
    return { flags: bytes[0], tag: tag.toLowerCase(), value };
  }
  const m = d.match(/^(\d+)\s+([a-z0-9]+)\s+"?(.*?)"?$/i);
  return m ? { flags: +m[1], tag: m[2].toLowerCase(), value: m[3] } : null;
}

/* ---------- DKIM (RFC 6376) ---------- */

/**
 * Taille en bits d'une clé RSA publiée dans p= (SubjectPublicKeyInfo ou RSAPublicKey en DER) :
 * le plus grand INTEGER de la structure est le module. null si illisible.
 */
export function rsaBits(b64: string): number | null {
  let bytes: Uint8Array;
  try {
    const bin = atob(b64.replace(/\s+/g, ""));
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  let best = 0;
  const walk = (start: number, end: number, depth: number) => {
    let i = start;
    while (i < end && depth < 6) {
      const tag = bytes[i];
      let len = bytes[i + 1];
      let hdr = 2;
      if (len === undefined) return;
      if (len & 0x80) {
        const n = len & 0x7f;
        if (n < 1 || n > 3) return;
        len = 0;
        for (let k = 0; k < n; k++) len = (len << 8) | bytes[i + 2 + k];
        hdr += n;
      }
      const body = i + hdr;
      if (body + len > end) return;
      if (tag === 0x02) {
        let j = body;
        while (j < body + len && bytes[j] === 0) j++;
        best = Math.max(best, (body + len - j) * 8);
      } else if (tag === 0x30) {
        walk(body, body + len, depth + 1);
      } else if (tag === 0x03) {
        walk(body + 1, body + len, depth + 1); // BIT STRING : octet de bits inutilisés
      }
      i = body + len;
    }
  };
  walk(0, bytes.length, 0);
  // Arrondi à la taille de clé usuelle (un module de 2048 bits peut commencer par des bits à 0).
  if (!best) return null;
  return Math.ceil(best / 256) * 256;
}
