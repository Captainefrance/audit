import type { DirTool } from "../types";

export default [
  {
    id: "gophish", name: "Gophish", cat: "social", posture: "both", tactics: ["initial-access"],
    level: 1, ui: ["web"], license: "oss", os: ["linux", "windows", "macos"], url: "https://getgophish.com", repo: "gophish/gophish",
    keywords: "simulation hameconnage campagne phishing sensibilisation", alt: ["knowbe4", "set"],
    fr: "Monte des campagnes de simulation d'hameçonnage et mesure qui clique, qui saisit, qui signale.",
    en: "Runs phishing simulation campaigns and measures who clicks, who submits, who reports.",
  },
  {
    id: "evilginx", name: "Evilginx", cat: "social", posture: "offense", tactics: ["initial-access", "credential-access"],
    level: 3, ui: ["cli"], license: "oss", os: ["linux", "windows", "macos"], url: "https://github.com/kgretzky/evilginx2", repo: "kgretzky/evilginx2",
    keywords: "aitm adversary in the middle proxy inverse mfa cookies session",
    fr: "Proxy inverse d'hameçonnage qui vole les cookies de session et contourne ainsi la MFA classique. Montre pourquoi il faut FIDO2.",
    en: "Phishing reverse proxy that steals session cookies, bypassing classic MFA. Shows why FIDO2 matters.",
  },
  {
    id: "set", name: "Social-Engineer Toolkit", cat: "social", posture: "offense", tactics: ["initial-access"],
    level: 2, ui: ["cli"], license: "oss", os: ["linux", "macos"], url: "https://github.com/trustedsec/social-engineer-toolkit", repo: "trustedsec/social-engineer-toolkit",
    keywords: "set ingenierie sociale hameconnage clonage site", alt: ["gophish"],
    fr: "Boîte à outils d'ingénierie sociale : clonage de sites, campagnes, charges piégées.",
    en: "Social engineering toolkit: site cloning, campaigns, booby-trapped payloads.",
  },
  {
    id: "swaks", name: "Swaks", cat: "social", also: ["harden"], posture: "both",
    level: 1, ui: ["cli"], license: "oss", os: ["linux", "macos"], url: "https://github.com/jetmore/swaks", repo: "jetmore/swaks",
    keywords: "smtp test messagerie usurpation spf dkim dmarc",
    fr: "Couteau suisse SMTP pour tester un serveur de messagerie et ses protections contre l'usurpation.",
    en: "SMTP Swiss Army knife to test a mail server and its anti-spoofing defences.",
  },
  {
    id: "knowbe4", name: "KnowBe4", cat: "social", posture: "defense",
    level: 1, ui: ["saas"], license: "commercial", os: ["web"], url: "https://www.knowbe4.com",
    keywords: "sensibilisation formation simulation hameconnage", alt: ["gophish", "hoxhunt"],
    fr: "Plateforme de sensibilisation : modules de formation et simulations d'hameçonnage.",
    en: "Awareness platform: training modules and phishing simulations.",
  },
  {
    id: "hoxhunt", name: "Hoxhunt", cat: "social", posture: "defense",
    level: 1, ui: ["saas"], license: "commercial", os: ["web"], url: "https://hoxhunt.com",
    keywords: "sensibilisation gamification signalement", alt: ["knowbe4"],
    fr: "Sensibilisation par simulations adaptées à chaque employé, centrée sur le réflexe de signalement.",
    en: "Awareness through simulations tailored to each employee, focused on the reporting reflex.",
  },
] satisfies DirTool[];
