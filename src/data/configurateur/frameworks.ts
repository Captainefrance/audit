/**
 * Référentiels (mode Analyser) : lecture simplifiée, mesures techniques uniquement.
 * Chaque exigence est traduite en niveaux minimaux de briques. Les exigences organisationnelles
 * (politiques, formation, contrôle) sont listées sans critère : le configurateur ne les mesure pas.
 * Ce n'est pas un audit de conformité ; voir docs/CONFIGURATEUR.md.
 */
import type { Level, Txt } from "../../lib/configurateur/types";

export interface Requirement {
  id: string;
  /** Repère dans le texte d'origine (article, chapitre). */
  ref: string;
  title: Txt;
  /** Briques et niveaux minimaux ; absent = exigence organisationnelle, hors du configurateur. */
  needs?: readonly { brick: string; min: Level }[];
}

export interface Framework {
  id: string;
  name: Txt;
  source: Txt;
  url: string;
  items: readonly Requirement[];
}

const N = (...l: [string, Level][]) => l.map(([brick, min]) => ({ brick, min }));

export const FRAMEWORKS: readonly Framework[] = [
  {
    id: "nis2",
    name: { fr: "NIS2" },
    source: { fr: "Directive (UE) 2022/2555, article 21, paragraphe 2 : mesures de gestion des risques." },
    url: "https://eur-lex.europa.eu/eli/dir/2022/2555/oj",
    items: [
      { id: "a", ref: "a", title: { fr: "Analyse des risques et politiques de sécurité" } },
      { id: "b", ref: "b", title: { fr: "Gestion des incidents" }, needs: N(["logs", 2], ["siem", 2], ["soc", 1]) },
      { id: "c", ref: "c", title: { fr: "Continuité d'activité, sauvegardes, reprise" }, needs: N(["backup", 2], ["pra", 2]) },
      { id: "d", ref: "d", title: { fr: "Sécurité de la chaîne d'approvisionnement" }, needs: N(["bastion", 2], ["remote", 2]) },
      { id: "e", ref: "e", title: { fr: "Gestion des vulnérabilités" }, needs: N(["patch", 2], ["hardening", 1]) },
      { id: "f", ref: "f", title: { fr: "Évaluation de l'efficacité des mesures" } },
      { id: "g", ref: "g", title: { fr: "Cyberhygiène et formation" } },
      { id: "h", ref: "h", title: { fr: "Cryptographie et chiffrement" }, needs: N(["encryption", 2]) },
      { id: "i", ref: "i", title: { fr: "Contrôle d'accès et gestion des actifs" }, needs: N(["idp", 2], ["nac", 1], ["mdm", 2]) },
      { id: "j", ref: "j", title: { fr: "Authentification multifacteur, communications sécurisées" }, needs: N(["mfa", 2], ["remote", 2]) },
    ],
  },
  {
    id: "hygiene",
    name: { fr: "Hygiène ANSSI" },
    source: { fr: "Guide d'hygiène informatique de l'ANSSI : chapitres du guide, mesures techniques." },
    url: "https://cyber.gouv.fr/publications/guide-dhygiene-informatique",
    items: [
      { id: "train", ref: "I", title: { fr: "Sensibiliser et former" } },
      { id: "know", ref: "II", title: { fr: "Connaître le système d'information" }, needs: N(["nac", 1], ["mdm", 2]) },
      { id: "auth", ref: "III", title: { fr: "Authentifier et contrôler les accès" }, needs: N(["idp", 2], ["mfa", 1]) },
      { id: "endpoint", ref: "IV", title: { fr: "Sécuriser les postes" }, needs: N(["edr", 1], ["mdm", 2], ["encryption", 1]) },
      { id: "network", ref: "V", title: { fr: "Sécuriser le réseau" }, needs: N(["firewall", 2], ["segmentation", 2], ["wifi", 2]) },
      { id: "admin", ref: "VI", title: { fr: "Sécuriser l'administration" }, needs: N(["bastion", 2]) },
      { id: "mobile", ref: "VII", title: { fr: "Gérer le nomadisme" }, needs: N(["remote", 2], ["encryption", 1]) },
      { id: "update", ref: "VIII", title: { fr: "Maintenir le système d'information à jour" }, needs: N(["patch", 2]) },
      { id: "monitor", ref: "IX", title: { fr: "Superviser, auditer, réagir" }, needs: N(["logs", 2], ["backup", 2]) },
    ],
  },
];
