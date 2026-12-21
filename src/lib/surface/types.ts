export type Lang = "fr" | "en";
/** Texte bilingue. */
export type Txt = { fr: string; en: string };
export const T = (fr: string, en: string): Txt => ({ fr, en });

export type Category = "dns" | "mail" | "web" | "exposure";
/** C critique, H élevée, M moyenne, L faible, I information (sans points). */
export type Severity = "C" | "H" | "M" | "L" | "I";
export type Status = "pass" | "warn" | "fail" | "info";

export interface Finding {
  id: string;
  cat: Category;
  status: Status;
  sev: Severity;
  title: Txt;
  /** Pourquoi c'est un problème (ou ce qui a été constaté). */
  detail?: Txt;
  /** Correction recommandée, prête à appliquer quand c'est possible. */
  fix?: Txt;
  /** Données brutes observées (enregistrement DNS…), affichées telles quelles. */
  evidence?: string[];
}

/** Éléments d'inventaire (sans note) : ce qu'on apprend du domaine. */
export interface InventoryItem {
  label: Txt;
  /** Valeurs brutes (enregistrements, noms) ou textes traduits. */
  values: (string | Txt)[];
}

export interface Report {
  domain: string;
  findings: Finding[];
  inventory: InventoryItem[];
  queries: number;
  /** Requêtes en échec (réseau), qui rendent certains contrôles incomplets. */
  errors: number;
  /** Catégories que l'API n'a pas pu fournir (non notées). */
  unavailable: Category[];
}
