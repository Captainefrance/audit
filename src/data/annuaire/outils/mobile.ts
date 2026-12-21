import type { DirTool } from "../types";

export default [
  {
    id: "mobsf", name: "MobSF", cat: "mobile", posture: "both",
    level: 1, ui: ["web"], license: "oss", os: ["linux", "windows", "macos"], url: "https://mobsf.github.io/docs/", repo: "MobSF/Mobile-Security-Framework-MobSF",
    keywords: "android ios apk ipa analyse statique dynamique",
    fr: "Analyse automatique d'applications Android et iOS, statique et dynamique, avec un rapport clair.",
    en: "Automated static and dynamic analysis of Android and iOS apps, with a clear report.",
  },
  {
    id: "frida", name: "Frida", cat: "mobile", also: ["reverse"], posture: "both",
    level: 3, ui: ["cli", "lib"], license: "oss", os: ["linux", "windows", "macos", "android", "ios"], url: "https://frida.re", repo: "frida/frida",
    keywords: "instrumentation dynamique hook javascript ssl pinning", alt: ["objection"],
    fr: "Instrumentation dynamique : injecte du JavaScript dans un processus pour observer ou modifier son comportement.",
    en: "Dynamic instrumentation: injects JavaScript into a process to watch or change its behaviour.",
  },
  {
    id: "objection", name: "objection", cat: "mobile", posture: "offense", tactics: ["defense-evasion", "collection"],
    level: 2, ui: ["cli"], license: "oss", os: ["linux", "windows", "macos"], url: "https://github.com/sensepost/objection", repo: "sensepost/objection",
    keywords: "frida ssl pinning root detection contournement", alt: ["frida"],
    fr: "Boîte à outils bâtie sur Frida : désactiver l'épinglage de certificat, explorer le stockage, sans jailbreak.",
    en: "Frida-based toolkit: disable certificate pinning, explore storage, no jailbreak needed.",
  },
  {
    id: "jadx", name: "jadx", cat: "mobile", also: ["reverse"], posture: "both",
    level: 2, ui: ["gui", "cli"], license: "oss", os: ["linux", "windows", "macos"], url: "https://github.com/skylot/jadx", repo: "skylot/jadx",
    keywords: "decompilateur android dex apk java", alt: ["apktool"],
    fr: "Décompile une application Android en code Java lisible.",
    en: "Decompiles an Android app into readable Java code.",
  },
  {
    id: "apktool", name: "Apktool", cat: "mobile", also: ["reverse"], posture: "both",
    level: 2, ui: ["cli"], license: "oss", os: ["linux", "windows", "macos"], url: "https://apktool.org", repo: "iBotPeaches/Apktool",
    keywords: "apk smali reconstruction android", alt: ["jadx"],
    fr: "Désassemble et reconstruit une APK Android pour l'étudier ou la modifier.",
    en: "Disassembles and rebuilds an Android APK to study or modify it.",
  },
  {
    id: "drozer", name: "drozer", cat: "mobile", posture: "offense", tactics: ["discovery"],
    level: 2, ui: ["cli"], license: "oss", os: ["linux", "windows", "macos"], url: "https://github.com/WithSecureLabs/drozer", repo: "WithSecureLabs/drozer",
    keywords: "android ipc composants exportes intents",
    fr: "Teste la surface d'attaque Android d'une application : composants exportés, intents, fournisseurs.",
    en: "Tests an app's Android attack surface: exported components, intents, providers.",
  },
  {
    id: "reflutter", name: "reFlutter", cat: "mobile", posture: "offense",
    level: 3, ui: ["cli"], license: "oss", os: ["linux", "macos"], url: "https://github.com/Impact-I/reFlutter", repo: "Impact-I/reFlutter",
    keywords: "flutter dart interception",
    fr: "Aide à intercepter et analyser les applications Flutter, réputées difficiles à auditer.",
    en: "Helps intercept and analyse Flutter apps, known to be hard to audit.",
  },
  {
    id: "grapefruit", name: "Grapefruit", cat: "mobile", posture: "both",
    level: 2, ui: ["web"], license: "oss", os: ["linux", "macos"], url: "https://github.com/ChiChou/grapefruit", repo: "ChiChou/grapefruit",
    keywords: "ios frida runtime", alt: ["objection"],
    fr: "Interface web d'analyse dynamique d'applications iOS, basée sur Frida.",
    en: "Web UI for dynamic analysis of iOS apps, built on Frida.",
  },
  {
    id: "corellium", name: "Corellium", cat: "mobile", posture: "both",
    level: 3, ui: ["saas"], license: "commercial", os: ["web"], url: "https://www.corellium.com",
    keywords: "virtualisation ios android appareils virtuels",
    fr: "Appareils iOS et Android virtualisés en ligne, avec accès root pour la recherche.",
    en: "Virtualised iOS and Android devices online, with root access for research.",
  },
] satisfies DirTool[];
