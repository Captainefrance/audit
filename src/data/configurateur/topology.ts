/**
 * Vue réseau du configurateur : nœuds, zones et flux.
 *
 * Les positions ne sont pas fixes : src/lib/configurateur/layout.ts les calcule à chaque
 * changement à partir de ce qui est en place. Une brique absente n'est pas dessinée, une bande
 * vide se replie, les zones se recalent sur leur contenu. Chaque nœud déclare donc seulement
 * où il se range (`slot`), pas où il est.
 */
import type { LinkType } from "../architecture";
import type { Txt } from "../../lib/configurateur/types";

export const NODE = { w: 132, h: 42 } as const;

/** Bandes horizontales du haut du schéma, de l'extérieur vers le cœur du réseau. */
export type BandId = "top" | "edge" | "perim" | "core";
export type ZoneId = "users" | "servers" | "dmz" | "admin" | "data" | "ot";

export type Slot =
  | { band: BandId; x: number }
  | { zone: ZoneId }
  | { side: true };

export interface TopoNode {
  id: string;
  /** Brique représentée par ce nœud. Absent = nœud fixe. */
  brick?: string;
  /** Libellé d'un nœud fixe (une brique utilise son nom court). */
  label?: Txt;
  slot: Slot;
  w?: number;
  kind?: "cloud" | "host" | "attacker";
  /** Visible uniquement pendant une simulation. */
  simOnly?: boolean;
  /** Briques affichées en pastilles sur ce nœud. */
  badges?: readonly string[];
}

/** Ordre de déclaration = ordre d'empilement dans une zone ou dans la colonne de droite. */
export const NODES: readonly TopoNode[] = [
  { id: "internet", label: { fr: "Internet" }, slot: { band: "top", x: 500 }, w: 150, kind: "cloud" },
  { id: "cloudApps", label: { fr: "Cloud et SaaS" }, slot: { band: "top", x: 690 }, w: 140, kind: "cloud", badges: ["saas", "saasBackup"] },
  { id: "iaas", label: { fr: "Hébergement cloud" }, slot: { band: "top", x: 870 }, w: 150, kind: "cloud", badges: ["cloudSec"] },
  { id: "attacker", label: { fr: "Attaquant" }, slot: { band: "top", x: 1040 }, w: 120, kind: "attacker", simOnly: true },
  { id: "remoteUsers", label: { fr: "Télétravailleurs" }, slot: { band: "top", x: 130 }, kind: "host" },
  { id: "branches", label: { fr: "Autres sites" }, slot: { band: "top", x: 306 }, w: 120, kind: "host" },
  { id: "mailsec", brick: "mailsec", slot: { band: "edge", x: 320 } },
  { id: "wan", brick: "wan", slot: { band: "edge", x: 500 } },
  { id: "ddos", brick: "ddos", slot: { band: "edge", x: 680 } },
  { id: "remote", brick: "remote", slot: { band: "perim", x: 130 } },
  { id: "webfilter", brick: "webfilter", slot: { band: "perim", x: 320 } },
  { id: "firewall", brick: "firewall", slot: { band: "perim", x: 500 } },
  { id: "waf", brick: "waf", slot: { band: "perim", x: 680 } },
  { id: "ndr", brick: "ndr", slot: { band: "core", x: 320 } },
  { id: "switch", brick: "switch", slot: { band: "core", x: 500 }, badges: ["nac"] },
  { id: "postes", label: { fr: "Postes de travail" }, slot: { zone: "users" }, kind: "host", badges: ["edr", "patch", "mdm"] },
  { id: "wifi", brick: "wifi", slot: { zone: "users" } },
  { id: "compute", brick: "compute", slot: { zone: "servers" }, badges: ["hardening"] },
  { id: "idp", brick: "idp", slot: { zone: "servers" }, badges: ["mfa"] },
  { id: "dmz", label: { fr: "Services exposés" }, slot: { zone: "dmz" }, w: 128, kind: "host" },
  { id: "bastion", brick: "bastion", slot: { zone: "admin" }, w: 120 },
  { id: "backup", brick: "backup", slot: { zone: "data" }, badges: ["encryption", "dlp"] },
  { id: "otgw", brick: "otSeg", slot: { zone: "ot" } },
  { id: "plc", label: { fr: "Automates" }, slot: { zone: "ot" }, w: 132, kind: "host", badges: ["otMon"] },
  { id: "logs", brick: "logs", slot: { side: true }, w: 120 },
  { id: "siem", brick: "siem", slot: { side: true }, w: 120 },
  { id: "soc", brick: "soc", slot: { side: true }, w: 120 },
  { id: "drsite", brick: "drsite", slot: { side: true }, w: 120, badges: ["pra"] },
];

export interface ZoneDef {
  id: ZoneId;
  name: Txt;
  /** Rangée de zones (0 : utilisateurs, serveurs, DMZ ; 1 : administration, sauvegardes). */
  row: 0 | 1;
  x: number;
  w: number;
}

/** Zones du réseau segmenté. Non segmenté : elles se fondent en un seul réseau à plat. */
export const ZONES: readonly ZoneDef[] = [
  { id: "users", name: { fr: "Utilisateurs" }, row: 0, x: 70, w: 300 },
  { id: "servers", name: { fr: "Serveurs" }, row: 0, x: 410, w: 300 },
  { id: "dmz", name: { fr: "DMZ" }, row: 0, x: 735, w: 160 },
  { id: "admin", name: { fr: "Administration" }, row: 1, x: 410, w: 148 },
  { id: "data", name: { fr: "Sauvegardes" }, row: 1, x: 590, w: 200 },
  { id: "ot", name: { fr: "Atelier (OT)" }, row: 1, x: 70, w: 300 },
];
export const FLAT_ZONE_NAME: Txt = { fr: "Réseau interne, non cloisonné" };
export const SIDE_ZONE_NAME: Txt = { fr: "Supervision et reprise" };
export const SIDE_W = 150;

export interface FlowDef {
  id: string;
  type: LinkType;
  /** Nœuds traversés, dans l'ordre. Les extrémités doivent être présentes ; un nœud intermédiaire absent est contourné. */
  path: readonly string[];
  /** Flux affiché seulement si ces nœuds sont présents (en plus des extrémités). */
  requires?: readonly string[];
  /** Flux affiché seulement si ces nœuds sont absents (chemin de repli dangereux). */
  unless?: readonly string[];
  /** Flux à risque (mis en évidence). */
  risky?: boolean;
  label: Txt;
}

export const FLOWS: readonly FlowDef[] = [
  { id: "web", type: "flux", path: ["postes", "switch", "firewall", "webfilter", "wan", "internet"], label: { fr: "Navigation web" } },
  { id: "mail", type: "flux", path: ["internet", "wan", "mailsec", "firewall", "switch", "compute"], label: { fr: "Messagerie entrante" } },
  { id: "exposed", type: "flux", path: ["internet", "ddos", "waf", "dmz"], label: { fr: "Accès aux services exposés" } },
  { id: "sites", type: "flux", path: ["branches", "wan", "firewall"], label: { fr: "Liaison entre les sites" } },
  { id: "remote", type: "flux", path: ["remoteUsers", "remote", "firewall", "switch", "compute"], requires: ["remote"], label: { fr: "Télétravail" } },
  { id: "wifi", type: "flux", path: ["wifi", "switch"], label: { fr: "Wi-Fi" } },
  { id: "saas", type: "flux", path: ["internet", "cloudApps"], label: { fr: "Accès aux applications en ligne" } },
  { id: "saas-remote", type: "flux", path: ["remoteUsers", "cloudApps"], label: { fr: "Applications en ligne depuis le domicile" } },
  { id: "iaas", type: "flux", path: ["internet", "iaas"], label: { fr: "Services hébergés dans le cloud" } },
  { id: "ot-gw", type: "flux", path: ["switch", "otgw", "plc"], requires: ["otgw"], label: { fr: "Flux bureau ↔ atelier, filtrés" } },
  { id: "ot-direct", type: "flux", path: ["switch", "plc"], unless: ["otgw"], risky: true, label: { fr: "Atelier joignable directement depuis le bureau" } },
  { id: "auth-saas", type: "authentification", path: ["cloudApps", "idp"], label: { fr: "Fédération des identités" } },
  { id: "auth-users", type: "authentification", path: ["postes", "idp"], label: { fr: "Connexion des utilisateurs" } },
  { id: "auth-remote", type: "authentification", path: ["remote", "idp"], label: { fr: "Connexion à distance" } },
  { id: "admin", type: "administration", path: ["bastion", "compute"], label: { fr: "Administration via le bastion" } },
  { id: "admin-direct", type: "administration", path: ["postes", "compute"], unless: ["bastion"], risky: true, label: { fr: "Administration directe depuis les postes" } },
  { id: "logs-fw", type: "supervision", path: ["firewall", "logs"], label: { fr: "Journaux du pare-feu" } },
  { id: "logs-srv", type: "supervision", path: ["compute", "logs"], label: { fr: "Journaux des serveurs" } },
  { id: "logs-siem", type: "supervision", path: ["logs", "siem"], label: { fr: "Collecte vers le SIEM" } },
  { id: "siem-soc", type: "supervision", path: ["siem", "soc"], label: { fr: "Alertes vers le SOC" } },
  { id: "ndr-siem", type: "supervision", path: ["ndr", "siem"], label: { fr: "Détections réseau" } },
  { id: "logs-saas", type: "supervision", path: ["cloudApps", "logs"], label: { fr: "Journaux d'audit du SaaS" } },
  { id: "logs-iaas", type: "supervision", path: ["iaas", "logs"], label: { fr: "Journaux du cloud" } },
  { id: "backup", type: "sauvegarde", path: ["compute", "backup"], label: { fr: "Sauvegarde des serveurs" } },
  { id: "replica", type: "sauvegarde", path: ["backup", "drsite"], label: { fr: "Copie vers le site de secours" } },
];
