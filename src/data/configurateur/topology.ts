/**
 * Vue réseau du configurateur : position des nœuds, zones et flux.
 * Coordonnées en unités du viewBox (VIEW). Un nœud lié à une brique (`brick`) apparaît en
 * fantôme quand la brique est absente ; les flux qui le traversent se raccordent alors en ligne droite.
 */
import type { LinkType } from "../architecture";
import type { Txt } from "../../lib/configurateur/types";

export const VIEW = { w: 1140, h: 640 } as const;
export const NODE = { w: 132, h: 42 } as const;

export interface TopoNode {
  id: string;
  /** Brique représentée par ce nœud. Absent = nœud fixe (toujours présent). */
  brick?: string;
  /** Libellé d'un nœud fixe (une brique utilise son nom court). */
  label?: Txt;
  x: number;
  y: number;
  w?: number;
  kind?: "cloud" | "host" | "attacker";
  /** Visible uniquement pendant une simulation. */
  simOnly?: boolean;
  /** Briques affichées en pastilles sur ce nœud. */
  badges?: readonly string[];
  /** Zone d'appartenance quand le réseau est segmenté. */
  zone?: ZoneId;
}

export const NODES: readonly TopoNode[] = [
  { id: "internet", label: { fr: "Internet" }, x: 500, y: 40, w: 150, kind: "cloud" },
  { id: "attacker", label: { fr: "Attaquant" }, x: 830, y: 40, w: 120, kind: "attacker", simOnly: true },
  { id: "remoteUsers", label: { fr: "Télétravailleurs" }, x: 130, y: 40, kind: "host" },
  { id: "wan", brick: "wan", x: 500, y: 110 },
  { id: "mailsec", brick: "mailsec", x: 320, y: 110 },
  { id: "ddos", brick: "ddos", x: 680, y: 110 },
  { id: "firewall", brick: "firewall", x: 500, y: 180 },
  { id: "webfilter", brick: "webfilter", x: 320, y: 180 },
  { id: "waf", brick: "waf", x: 680, y: 180 },
  { id: "remote", brick: "remote", x: 130, y: 180 },
  { id: "switch", brick: "switch", x: 500, y: 250, badges: ["nac"] },
  { id: "ndr", brick: "ndr", x: 320, y: 250 },
  { id: "postes", label: { fr: "Postes de travail" }, x: 220, y: 375, kind: "host", badges: ["edr", "patch", "mdm"], zone: "users" },
  { id: "wifi", brick: "wifi", x: 220, y: 460, zone: "users" },
  { id: "compute", brick: "compute", x: 560, y: 375, badges: ["hardening"], zone: "servers" },
  { id: "idp", brick: "idp", x: 560, y: 460, badges: ["mfa"], zone: "servers" },
  { id: "dmz", label: { fr: "Services exposés" }, x: 815, y: 375, w: 128, kind: "host", zone: "dmz" },
  { id: "bastion", brick: "bastion", x: 482, y: 568, w: 120, zone: "admin" },
  { id: "backup", brick: "backup", x: 690, y: 568, badges: ["encryption", "dlp"], zone: "data" },
  { id: "logs", brick: "logs", x: 1050, y: 300, w: 120 },
  { id: "siem", brick: "siem", x: 1050, y: 390, w: 120 },
  { id: "soc", brick: "soc", x: 1050, y: 480, w: 120 },
  { id: "drsite", brick: "drsite", x: 1050, y: 590, w: 120, badges: ["pra"] },
];

export type ZoneId = "users" | "servers" | "dmz" | "admin" | "data";
export interface ZoneDef { id: ZoneId; name: Txt; x: number; y: number; w: number; h: number }

/** Zones du réseau segmenté. Non segmenté : toutes se confondent avec FLAT_ZONE. */
export const ZONES: readonly ZoneDef[] = [
  { id: "users", name: { fr: "Utilisateurs" }, x: 70, y: 318, w: 300, h: 190 },
  { id: "servers", name: { fr: "Serveurs" }, x: 410, y: 318, w: 300, h: 190 },
  { id: "dmz", name: { fr: "DMZ" }, x: 735, y: 318, w: 160, h: 112 },
  { id: "admin", name: { fr: "Administration" }, x: 410, y: 528, w: 148, h: 84 },
  { id: "data", name: { fr: "Sauvegardes" }, x: 590, y: 528, w: 200, h: 84 },
];
export const FLAT_ZONE = { name: { fr: "Réseau interne, non cloisonné" } as Txt, x: 70, y: 318, w: 825, h: 294 };
export const SUPERVISION_ZONE = { name: { fr: "Supervision et reprise" } as Txt, x: 975, y: 238, w: 150, h: 388 };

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
  { id: "remote", type: "flux", path: ["remoteUsers", "remote", "firewall", "switch", "compute"], requires: ["remote"], label: { fr: "Télétravail" } },
  { id: "wifi", type: "flux", path: ["wifi", "switch"], label: { fr: "Wi-Fi" } },
  { id: "auth-users", type: "authentification", path: ["postes", "idp"], label: { fr: "Connexion des utilisateurs" } },
  { id: "auth-remote", type: "authentification", path: ["remote", "idp"], label: { fr: "Connexion à distance" } },
  { id: "admin", type: "administration", path: ["bastion", "compute"], label: { fr: "Administration via le bastion" } },
  { id: "admin-direct", type: "administration", path: ["postes", "compute"], unless: ["bastion"], risky: true, label: { fr: "Administration directe depuis les postes" } },
  { id: "logs-fw", type: "supervision", path: ["firewall", "logs"], label: { fr: "Journaux du pare-feu" } },
  { id: "logs-srv", type: "supervision", path: ["compute", "logs"], label: { fr: "Journaux des serveurs" } },
  { id: "logs-siem", type: "supervision", path: ["logs", "siem"], label: { fr: "Collecte vers le SIEM" } },
  { id: "siem-soc", type: "supervision", path: ["siem", "soc"], label: { fr: "Alertes vers le SOC" } },
  { id: "ndr-siem", type: "supervision", path: ["ndr", "siem"], label: { fr: "Détections réseau" } },
  { id: "backup", type: "sauvegarde", path: ["compute", "backup"], label: { fr: "Sauvegarde des serveurs" } },
  { id: "replica", type: "sauvegarde", path: ["backup", "drsite"], label: { fr: "Copie vers le site de secours" } },
];
