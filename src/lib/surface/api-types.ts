/** Format des réponses de l'API de surface (workers/surface-api), partagé entre le Worker et le site. */

export interface CtResult {
  source: "crt.sh" | "certspotter";
  /** Nombre de certificats (préaccréditations dédoublonnées) vus pour le domaine et ses sous-domaines. */
  certs: number;
  /** Noms DNS distincts couverts par ces certificats (jokers inclus, tels quels), au plus 1000. */
  names: string[];
  truncated: boolean;
  /** Émetteurs (nom d'organisation), avec le nombre et la date de la dernière émission. */
  issuers: { name: string; count: number; last: string }[];
  /** Certificat le plus récent couvrant le domaine ou www. */
  latest: { notBefore: string; notAfter: string; issuer: string; names: string[] } | null;
}

export interface Hop {
  url: string;
  status: number;
  location?: string;
}

export interface Fetched {
  chain: Hop[];
  /** URL finale et statut (dernier saut). */
  finalUrl?: string;
  status?: number;
  /** Erreur réseau ou TLS (message court), ou refus du garde-fou (« not_public »). */
  error?: string;
}

export interface PageFacts extends Fetched {
  /** En-têtes de sécurité et de divulgation de la réponse finale (noms en minuscules). */
  headers: Record<string, string>;
  /** Cookies posés : nom et attributs uniquement, jamais la valeur. */
  cookies: { name: string; secure: boolean; httpOnly: boolean; sameSite: string | null; domain: string | null }[];
  html: {
    generator: string | null;
    /** Scripts externes : hôte et présence d'un attribut integrity (SRI). */
    scripts: { host: string; sri: boolean }[];
    /** Ressources chargées en http:// depuis une page https (contenu mixte). */
    mixed: string[];
    /** Formulaires dont l'action part en http://. */
    insecureForms: number;
  } | null;
}

export interface FileFacts extends Fetched {
  body: string | null;
  contentType: string | null;
}

export interface WebResult {
  http: Fetched;
  https: PageFacts;
  www: Fetched;
  securityTxt: FileFacts;
  robots: FileFacts;
  mtaSts: FileFacts;
}

export interface RdapResult {
  found: boolean;
  registrar: string | null;
  created: string | null;
  expires: string | null;
  updated: string | null;
  status: string[];
  dnssec: boolean | null;
}
