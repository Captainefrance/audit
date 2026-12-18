/**
 * Profils prêts à l'emploi, options du profil de risque et prérequis entre briques.
 * Un profil fixe la taille, le risque et le niveau de chaque brique (absente = 0).
 */
import type { Grade, Nis2, Preset, Prereq, Sector, Txt } from "../../lib/configurateur/types";

export const SECTORS: readonly { id: Sector; name: Txt }[] = [
  { id: "services", name: { fr: "Services" } },
  { id: "commerce", name: { fr: "Commerce" } },
  { id: "industry", name: { fr: "Industrie" } },
  { id: "health", name: { fr: "Santé" } },
  { id: "finance", name: { fr: "Finance" } },
  { id: "public", name: { fr: "Secteur public" } },
];

export const GRADES: readonly { id: Grade; name: Txt }[] = [
  { id: "low", name: { fr: "Faible" } },
  { id: "medium", name: { fr: "Moyenne" } },
  { id: "high", name: { fr: "Forte" } },
];

export const NIS2: readonly { id: Nis2; name: Txt }[] = [
  { id: "none", name: { fr: "Non concernée" } },
  { id: "important", name: { fr: "Entité importante" } },
  { id: "essential", name: { fr: "Entité essentielle" } },
];

export const PRESETS: readonly Preset[] = [
  {
    id: "tpe",
    name: { fr: "TPE" },
    desc: { fr: "Cabinet de 10 personnes, un local, tout repose sur un prestataire." },
    users: 10,
    sites: 1,
    risk: { sector: "services", sensitivity: "medium", exposure: "low", nis2: "none" },
    levels: {
      firewall: 1, mailsec: 1, wan: 1, switch: 1, wifi: 1, segmentation: 1,
      idp: 1, mfa: 1, remote: 1, edr: 1, patch: 1, mdm: 1,
      compute: 1, backup: 1, encryption: 1, logs: 1, soc: 1, pra: 1,
    },
    host: { compute: "cloud", backup: "cloud" },
  },
  {
    id: "pme",
    name: { fr: "PME" },
    desc: { fr: "80 personnes sur deux sites, un informaticien en interne." },
    users: 80,
    sites: 2,
    risk: { sector: "services", sensitivity: "medium", exposure: "medium", nis2: "none" },
    levels: {
      firewall: 2, mailsec: 2, webfilter: 1, waf: 1, ddos: 1,
      wan: 2, switch: 2, segmentation: 1, wifi: 2, nac: 1,
      idp: 1, mfa: 2, remote: 2, bastion: 1,
      edr: 2, patch: 2, mdm: 2,
      compute: 2, hardening: 1,
      backup: 2, encryption: 1, dlp: 1,
      logs: 1, siem: 1, soc: 1, ndr: 1,
      pra: 1, drsite: 1,
    },
  },
  {
    id: "eti",
    name: { fr: "ETI" },
    desc: { fr: "800 personnes, six sites, une équipe informatique et un RSSI." },
    users: 800,
    sites: 6,
    risk: { sector: "industry", sensitivity: "medium", exposure: "medium", nis2: "important" },
    levels: {
      firewall: 2, mailsec: 2, webfilter: 2, waf: 2, ddos: 2,
      wan: 2, switch: 2, segmentation: 2, wifi: 2, nac: 2,
      idp: 2, mfa: 2, remote: 2, bastion: 2,
      edr: 2, patch: 2, mdm: 2,
      compute: 2, hardening: 2,
      backup: 2, encryption: 2, dlp: 1,
      logs: 2, siem: 2, soc: 2, ndr: 1,
      pra: 2, drsite: 2,
    },
    red: { firewall: "ha", wan: "ha", compute: "ha" },
  },
  {
    id: "group",
    name: { fr: "Grand groupe" },
    desc: { fr: "10 000 personnes, 40 sites, une direction cybersécurité." },
    users: 10000,
    sites: 40,
    risk: { sector: "finance", sensitivity: "high", exposure: "high", nis2: "essential" },
    levels: {
      firewall: 3, mailsec: 3, webfilter: 3, waf: 3, ddos: 3,
      wan: 3, switch: 3, segmentation: 3, wifi: 3, nac: 3,
      idp: 3, mfa: 3, remote: 3, bastion: 3,
      edr: 3, patch: 3, mdm: 3,
      compute: 3, hardening: 3,
      backup: 3, encryption: 3, dlp: 3,
      logs: 3, siem: 3, soc: 3, ndr: 3,
      pra: 3, drsite: 3,
    },
    red: { firewall: "multi", wan: "multi", switch: "ha", compute: "multi" },
  },
  {
    id: "hospital",
    name: { fr: "Hôpital" },
    desc: { fr: "2 500 personnes, trois sites, données de santé et continuité vitale." },
    users: 2500,
    sites: 3,
    risk: { sector: "health", sensitivity: "high", exposure: "medium", nis2: "essential" },
    levels: {
      firewall: 2, mailsec: 2, webfilter: 2, waf: 1, ddos: 1,
      wan: 2, switch: 2, segmentation: 2, wifi: 2, nac: 1,
      idp: 2, mfa: 2, remote: 2, bastion: 2,
      edr: 2, patch: 1, mdm: 1,
      compute: 2, hardening: 1,
      backup: 2, encryption: 1, dlp: 1,
      logs: 2, siem: 2, soc: 2, ndr: 1,
      pra: 2, drsite: 2,
    },
    red: { firewall: "ha", compute: "ha" },
  },
  {
    id: "public",
    name: { fr: "Collectivité" },
    desc: { fr: "400 agents, huit sites, services en ligne aux usagers." },
    users: 400,
    sites: 8,
    risk: { sector: "public", sensitivity: "medium", exposure: "high", nis2: "important" },
    levels: {
      firewall: 2, mailsec: 2, webfilter: 1, waf: 1, ddos: 1,
      wan: 2, switch: 1, segmentation: 1, wifi: 1,
      idp: 1, mfa: 1, remote: 1, bastion: 1,
      edr: 2, patch: 1, mdm: 1,
      compute: 2, hardening: 1,
      backup: 2, encryption: 1,
      logs: 1, siem: 1, soc: 1,
      pra: 1, drsite: 1,
    },
  },
  {
    id: "factory",
    name: { fr: "Industriel" },
    desc: { fr: "350 personnes, trois usines avec ateliers connectés : l'arrêt de production coûte plus cher que la fuite." },
    users: 350,
    sites: 3,
    risk: { sector: "industry", sensitivity: "medium", exposure: "low", nis2: "important" },
    levels: {
      firewall: 2, mailsec: 2, webfilter: 1, ddos: 1,
      wan: 2, switch: 2, segmentation: 2, wifi: 1, nac: 1,
      idp: 1, mfa: 1, remote: 2, bastion: 2,
      edr: 2, patch: 1, mdm: 1,
      compute: 2, hardening: 1,
      backup: 2, encryption: 1,
      logs: 1, siem: 1, soc: 1, ndr: 2,
      pra: 2, drsite: 1,
    },
    red: { firewall: "ha", compute: "ha" },
  },
  {
    id: "practice",
    name: { fr: "Cabinet libéral" },
    desc: { fr: "Six personnes, un cabinet médical : peu de moyens, des données de santé." },
    users: 6,
    sites: 1,
    risk: { sector: "health", sensitivity: "high", exposure: "low", nis2: "none" },
    levels: {
      firewall: 1, mailsec: 1, wan: 1, switch: 1, wifi: 1,
      mfa: 1, idp: 1, edr: 1, patch: 1,
      compute: 1, backup: 2, encryption: 1,
    },
    host: { compute: "cloud", backup: "cloud" },
  },
  {
    id: "startup",
    name: { fr: "Start-up 100 % cloud" },
    desc: { fr: "60 personnes en télétravail, aucun serveur dans les locaux : tout est en SaaS et dans le cloud." },
    users: 60,
    sites: 1,
    risk: { sector: "services", sensitivity: "medium", exposure: "high", nis2: "none" },
    levels: {
      mailsec: 2, webfilter: 2, waf: 2, ddos: 1,
      wan: 1, wifi: 1,
      idp: 2, mfa: 3, remote: 3,
      edr: 2, patch: 2, mdm: 3,
      compute: 2, hardening: 2,
      backup: 2, encryption: 2, dlp: 1,
      logs: 2, siem: 1, soc: 1,
      pra: 1,
    },
    host: { compute: "cloud", backup: "cloud", logs: "cloud" },
  },
];

export const DEFAULT_PRESET = "pme";

const P = (brick: string, from: 1 | 2 | 3, needs: string, min: 1 | 2 | 3, why: string): Prereq => ({
  brick, from, needs, min, why: { fr: why },
});

export const PREREQS: readonly Prereq[] = [
  P("mfa", 1, "idp", 1, "Le MFA protège des comptes : il faut un annuaire pour les gérer."),
  P("remote", 3, "idp", 2, "Le ZTNA décide selon l'identité : un annuaire non durci le rend inutile."),
  P("remote", 2, "mfa", 1, "Un VPN « avec MFA » suppose un MFA en place."),
  P("bastion", 2, "mfa", 1, "Un bastion accessible par simple mot de passe reste une porte ouverte."),
  P("segmentation", 2, "switch", 2, "Créer des zones (VLAN) exige des switchs administrables."),
  P("nac", 2, "switch", 2, "Le 802.1X se configure sur des switchs administrables."),
  P("nac", 2, "idp", 1, "Le NAC authentifie les équipements auprès de l'annuaire."),
  P("edr", 2, "soc", 1, "Un EDR lève des alertes : sans personne pour les lire, il ne sert qu'à moitié."),
  P("edr", 3, "soc", 2, "Une réponse automatisée doit être surveillée par des analystes dédiés."),
  P("siem", 2, "logs", 2, "Un SIEM se nourrit de journaux centralisés."),
  P("siem", 2, "soc", 1, "Un SIEM sans personne pour traiter ses alertes est un coût sans effet."),
  P("siem", 3, "soc", 2, "Un SOAR automatise le travail d'un SOC : il en faut un."),
  P("ndr", 2, "soc", 1, "Une sonde de détection n'a d'effet que si ses alertes sont suivies."),
  P("pra", 2, "backup", 2, "Tester une reprise suppose des sauvegardes hors site."),
  P("drsite", 2, "pra", 2, "Un site de secours sans plan de reprise testé ne redémarre pas."),
];
