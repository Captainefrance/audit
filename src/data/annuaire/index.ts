/**
 * Annuaire : agrégation des fiches et contrôles de cohérence, exécutés au build
 * (une incohérence fait échouer `astro build`).
 */
import type { DirTool } from "./types";
import { CATEGORIES } from "./taxonomy";
import recon from "./outils/recon";
import scan from "./outils/scan";
import web from "./outils/web";
import passwords from "./outils/passwords";
import ad from "./outils/ad";
import exploit from "./outils/exploit";
import network from "./outils/network";
import wireless from "./outils/wireless";
import reverse from "./outils/reverse";
import mobile from "./outils/mobile";
import cloud from "./outils/cloud";
import code from "./outils/code";
import detect from "./outils/detect";
import forensics from "./outils/forensics";
import harden from "./outils/harden";
import access from "./outils/access";
import cti from "./outils/cti";
import social from "./outils/social";

const all: DirTool[] = [
  ...recon, ...scan, ...web, ...passwords, ...ad, ...exploit, ...network, ...wireless, ...reverse,
  ...mobile, ...cloud, ...code, ...detect, ...forensics, ...harden, ...access, ...cti, ...social,
];

function check(tools: DirTool[]): void {
  const ids = new Set<string>();
  const errors: string[] = [];
  for (const t of tools) {
    if (ids.has(t.id)) errors.push(`identifiant en double : ${t.id}`);
    ids.add(t.id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t.id)) errors.push(`identifiant non kebab-case : ${t.id}`);
    if (!/^https:\/\//.test(t.url)) errors.push(`${t.id} : url non https`);
    if (t.also?.includes(t.cat)) errors.push(`${t.id} : « also » répète la rubrique principale`);
    if (!t.fr.trim() || !t.en.trim()) errors.push(`${t.id} : description FR ou EN vide`);
  }
  for (const t of tools) {
    for (const a of t.alt ?? []) {
      if (!ids.has(a)) errors.push(`${t.id} : alternative inconnue « ${a} »`);
      if (a === t.id) errors.push(`${t.id} : se cite comme alternative`);
    }
  }
  const cats = new Set(CATEGORIES.map((c) => c.id));
  for (const c of cats) if (!tools.some((t) => t.cat === c)) errors.push(`rubrique vide : ${c}`);
  if (errors.length) throw new Error(`Annuaire incohérent :\n- ${errors.join("\n- ")}`);
}

/**
 * Sélection éditoriale : les incontournables de chaque besoin, affichés en tête de leur rubrique
 * avec un badge, et légèrement favorisés dans la recherche à pertinence égale.
 */
export const ESSENTIALS: ReadonlySet<string> = new Set([
  "nmap", "amass", "shodan", "theharvester",
  "openvas", "nessus", "nuclei",
  "burp", "zap", "sqlmap", "ffuf",
  "hashcat", "john", "hydra",
  "bloodhound", "impacket", "netexec", "mimikatz", "pingcastle",
  "metasploit", "sliver", "peass-ng",
  "wireshark", "tcpdump", "bettercap",
  "aircrack-ng", "kismet", "flipper-zero",
  "ghidra", "ida", "x64dbg", "virustotal",
  "mobsf", "frida", "jadx",
  "prowler", "trivy", "scoutsuite",
  "semgrep", "gitleaks", "trufflehog",
  "wazuh", "suricata", "zeek", "sysmon", "sigma",
  "volatility", "autopsy", "velociraptor", "cyberchef",
  "lynis", "openscap", "fail2ban",
  "keepassxc", "bitwarden", "keycloak", "wireguard",
  "misp", "opencti", "attack-navigator",
  "gophish", "evilginx",
]);

check(all);
for (const id of ESSENTIALS) if (!all.some((t) => t.id === id)) throw new Error(`Annuaire : incontournable inconnu « ${id} »`);

/** Toutes les fiches : incontournables d'abord, puis par nom. */
export const TOOLS: readonly DirTool[] = [...all].sort(
  (a, b) => Number(ESSENTIALS.has(b.id)) - Number(ESSENTIALS.has(a.id)) || a.name.localeCompare(b.name, "fr", { sensitivity: "base" }),
);
