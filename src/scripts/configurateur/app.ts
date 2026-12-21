/**
 * Configurateur d'infrastructure — interface (lot 1 : mode Configurer).
 *
 * Principe : le schéma est construit une fois, puis seulement « repeint » (attributs data-*),
 * pour que les transitions CSS animent chaque changement. Le panneau n'affiche qu'un niveau à la
 * fois (aperçu → couche → brique). Calculs : src/lib/configurateur/model.ts.
 */
import { onPageLoad, reducedMotion } from "../../lib/page-lifecycle";
import { createTopology, type Tip } from "./topology";
import { startTour } from "./tour";
import { attachPanZoom } from "./pan";
import { NODES } from "../../data/configurateur/topology";
import { BRICKS, BRICK_BY_ID, CATEGORIES, CATEGORY_BY_ID, bricksOf } from "../../data/configurateur/bricks";
import { GRADES, NIS2, PRESETS, SECTORS } from "../../data/configurateur/presets";
import { fill, ui, type UiDict } from "../../lib/configurateur/i18n";
import {
  DEFAULT_ASSUMPTIONS,
  brickCost,
  catOn,
  configFromPreset,
  defaultConfig,
  issues as computeIssues,
  issuesOf,
  matchingPreset,
  normalize,
  score as computeScore,
  targetParts,
  totals as computeTotals,
  type Issue,
} from "../../lib/configurateur/model";
import { SCENARIOS, scenariosFor, TECHNIQUES, TECHNIQUE_NAMES, techniqueUrl, type Defense, type Scenario } from "../../data/configurateur/attacks";
import { ATTACKERS, adjust, evaluate, isMet, type Attacker, type Run, type StepResult } from "../../lib/configurateur/attack";
import { encodeConfig, decodeConfig } from "../../lib/configurateur/share";
import { FNS, FRAMEWORKS, RECOVERY_CRISIS, RECOVERY_PRA, coverage, optimize, reqStatus, roadmap, satisfy, type RoadStep, formatDays, functions, recovery, resistance, weakness, type Weakness } from "../../lib/configurateur/indicators";
import type { AttackMark } from "./topology";
import { tx, type BrickDef, type CategoryId, type Config, type Hosting, type Lang, type Level, type Range, type Redundancy } from "../../lib/configurateur/types";

// ------------------------------------------------------------------ utilitaires DOM

type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;
type Kid = Node | string | null | undefined | false | Kid[];
const el = (tag: string, attrs: Attrs = {}, ...kids: Kid[]): HTMLElement => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") n.className = String(v);
    else if (k === "text") n.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v as EventListener);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  const add = (kid: Kid) => {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(add);
    else n.append(kid);
  };
  kids.forEach(add);
  return n;
};
const svgIcon = (d: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 20 20");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d);
  s.append(p);
  return s;
};
const ICON_BACK = "M12 4 6 10l6 6";
const ICON_NEXT = "m8 4 6 6-6 6";
const ICON_WARN = "M10 3 18 17H2zM10 8v4M10 14.5v.5";
const ICON_PIN = "M7 3h6l-1 5 3 3H5l3-3zM10 11v6";

const clone = (c: Config): Config => structuredClone(c);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ formats

const nf = (lang: Lang, d = 0) => new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: d, minimumFractionDigits: 0 });
function money(lang: Lang, v: number): string {
  const a = Math.abs(v);
  const [n, u] = a >= 1e6 ? [nf(lang, a >= 1e7 ? 0 : 1).format(v / 1e6), "M"] : a >= 1e3 ? [nf(lang).format(v / 1e3), "k"] : [nf(lang).format(v), ""];
  // Français : « 145 k€ » ; anglais : « €145k ».
  return lang === "fr" ? `${n} ${u}€` : `€${n}${u}`;
}
const mid = (r: Range) => (r[0] + r[1]) / 2;
const moneyRange = (lang: Lang, r: Range) => (Math.round(r[0]) === Math.round(r[1]) ? money(lang, r[0]) : `${money(lang, r[0])} – ${money(lang, r[1])}`);
const fteFmt = (lang: Lang, v: number) => nf(lang, v < 10 ? 1 : 0).format(v);

// ------------------------------------------------------------------ stockage local

const KEY_CURRENT = "cfg:current:v1";
const KEY_SAVED = "cfg:saved:v1";
interface Saved { name: string; date: string; cfg: Config }
const store = {
  get<T>(k: string): T | null {
    try { const s = localStorage.getItem(k); return s ? (JSON.parse(s) as T) : null; } catch { return null; }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage plein ou interdit : sans effet */ }
  },
};

// ------------------------------------------------------------------ application

type View =
  | { kind: "home" }
  | { kind: "profile" }
  | { kind: "cat"; id: CategoryId }
  | { kind: "brick"; id: string }
  | { kind: "how"; focus?: "protection" | "resistance" | "recovery" | "cost" }
  | { kind: "issues" }
  | { kind: "saved" }
  | { kind: "analyze" }
  | { kind: "frameworks" }
  | { kind: "budget" }
  | { kind: "roadmap" }
  | { kind: "compare"; idx: number }
  | { kind: "sim" }
  | { kind: "run"; id: string };

/** Scénario demandé par lien (?sim=…) en attente du montage définitif. */
let pendingDeep: string | null = null;
/** Configuration reçue par lien, à annoncer une fois le montage terminé. */
let sharedPending = false;
const KEY_TOUR = "cfg:tour:v1";

function mount(root: HTMLElement, signal: AbortSignal) {
  const lang = (root.dataset.lang as Lang) ?? "fr";
  const T: UiDict = ui(lang);
  const motion = !reducedMotion();
  const q = <E extends Element = HTMLElement>(s: string) => root.querySelector<E>(s)!;

  const canvas = q("[data-canvas]");
  const hud = q("[data-hud]");
  const panel = q("[data-panel]");
  const presetSel = q<HTMLSelectElement>("[data-preset]");
  const undoBtn = q<HTMLButtonElement>("[data-undo]");
  const redoBtn = q<HTMLButtonElement>("[data-redo]");
  const announce = q("[data-announce]");
  const sheetSpacer = q("[data-sheet-spacer]");
  const sheetBackdrop = q("[data-sheet-backdrop]");
  /** Sous 1 200 px, le panneau est sous le schéma : le détail d'une couche ou d'une brique s'ouvre en tiroir. */
  const narrow = matchMedia("(max-width: 1199px)");
  const phone = matchMedia("(max-width: 699px)");
  let panZoom: ReturnType<typeof attachPanZoom> | null = null;

  // Lien de partage (#cfg=…) : il remplace la configuration en cours, puis disparaît de l'URL.
  const shared = decodeConfig(location.hash);
  if (shared) {
    store.set(KEY_CURRENT, shared);
    history.replaceState(history.state, "", location.pathname + location.search);
    sharedPending = true;
  }
  let cfg: Config = normalize(store.get(KEY_CURRENT)) ?? defaultConfig();
  const past: Config[] = [];
  const future: Config[] = [];
  let view: View = { kind: "home" };
  const viewStack: View[] = [];
  /** Base de l'historique pendant un glissement de curseur (une seule entrée à la fin). */
  let dragBase: Config | null = null;

  // ---------------------------------------------------------------- dérivés

  const KEY_ATTACKER = "cfg:attacker:v1";
  let attacker: Attacker = ((a) => (ATTACKERS.includes(a as Attacker) ? (a as Attacker) : "opportunist"))(store.get<string>(KEY_ATTACKER));

  type Derived = ReturnType<typeof derive>;
  let derived = derive(cfg);
  /** Tout ce que les indicateurs affichent. `light` : sans le point faible (aperçu au survol). */
  function derive(c: Config, light = false) {
    const iss = computeIssues(c);
    const sc = computeScore(c, iss);
    return {
      issues: iss,
      score: sc,
      totals: computeTotals(c),
      fns: functions(c, iss),
      res: resistance(c, attacker, sc.target),
      rec: recovery(c),
      weak: light ? ({ fn: "protect", value: 100 } as Weakness) : weakness(c, iss),
    };
  }

  const levelName = (b: BrickDef, l: Level) => (l === 0 ? T.levelAbsent : tx(b.levels[l - 1].name, lang));

  // ---------------------------------------------------------------- schéma

  const nodes = new Map<string, HTMLButtonElement>();
  let topology!: ReturnType<typeof createTopology>;
  const layerEls = new Map<CategoryId, HTMLElement>();

  function buildCanvas() {
    // La vue Couches est rendue au build ; le script la reprend telle quelle (sinon il la construit).
    const ssr = canvas.querySelector<HTMLElement>('[data-pane="layers"]');
    const nodeFor = (b: BrickDef) => {
      const n = (ssr?.querySelector<HTMLButtonElement>(`.cfg-node[data-brick="${b.id}"]`) ?? el("button", { type: "button", class: "cfg-node", "data-brick": b.id },
        el("span", { class: "cfg-node-name", text: tx(b.short, lang) }),
        el("span", { class: "cfg-pips", "aria-hidden": "true" }, el("i"), el("i"), el("i")),
        el("span", { class: "cfg-node-warn", "aria-hidden": "true" }, svgIcon(ICON_WARN)),
      )) as HTMLButtonElement;
      n.addEventListener("click", () => go({ kind: "brick", id: b.id }), { signal });
      n.addEventListener("pointerenter", () => hoverCat(b.category), { signal });
      nodes.set(b.id, n);
      return n;
    };
    const layer = (cid: CategoryId) => {
      const c = CATEGORY_BY_ID.get(cid)!;
      const pre = ssr?.querySelector<HTMLElement>(`.cfg-layer[data-cat="${cid}"]`);
      if (pre) {
        bricksOf(cid).forEach(nodeFor);
        pre.querySelector("button")!.addEventListener("click", () => go({ kind: "cat", id: cid }), { signal });
        layerEls.set(cid, pre);
        return pre;
      }
      const s = el("section", { class: "cfg-layer", "data-cat": cid },
        el("button", { type: "button", class: "cfg-layer-label", "data-open-cat": cid },
          el("span", { text: tx(c.name, lang) }),
          el("span", { class: "cfg-layer-meter", "aria-hidden": "true" }, el("i")),
        ),
        el("div", { class: "cfg-nodes" }, bricksOf(cid).map(nodeFor)),
      );
      s.querySelector("button")!.addEventListener("click", () => go({ kind: "cat", id: cid }), { signal });
      layerEls.set(cid, s);
      return s;
    };
    const stack = CATEGORIES.filter((c) => !c.transverse).map((c) => layer(c.id));
    const rail = CATEGORIES.filter((c) => c.transverse).map((c) => layer(c.id));
    const layersPane = ssr ?? el("div", { class: "cfg-pane", "data-pane": "layers" },
      el("div", { class: "cfg-map" },
        el("div", { class: "cfg-main" },
          el("div", { class: "cfg-internet" }, el("span", { text: T.internet })),
          el("div", { class: "cfg-stack" }, stack),
        ),
        el("div", { class: "cfg-rail" }, el("p", { class: "cfg-rail-label", text: T.transverse }), rail),
      ),
    );
    const networkPane = el("div", { class: "cfg-pane cfg-pane--network", "data-pane": "network" });
    canvas.querySelectorAll('[data-pane="network"]').forEach((e) => e.remove());
    if (ssr) canvas.append(networkPane);
    else canvas.replaceChildren(layersPane, networkPane);
    canvas.addEventListener("pointerleave", () => hoverCat(null), { signal });
    // Fondu en bas tant qu'il reste du contenu sous le pli.
    const moreHint = () => { canvas.toggleAttribute("data-more", canvas.scrollHeight - canvas.scrollTop - canvas.clientHeight > 24); };
    canvas.addEventListener("scroll", moreHint, { passive: true, signal });
    const moreObs = new ResizeObserver(moreHint);
    moreObs.observe(canvas);
    canvas.querySelectorAll<HTMLElement>("[data-pane]").forEach((p) => moreObs.observe(p));
    signal.addEventListener("abort", () => moreObs.disconnect());
    topology = createTopology(networkPane, {
      lang,
      signal,
      motion,
      onBrick: (id) => mode === "configure" && go({ kind: "brick", id }),
      onCat: (id) => mode === "configure" && go({ kind: "cat", id: id as CategoryId }),
      levelLabel: (id) => levelName(BRICK_BY_ID.get(id)!, cfg.bricks[id].level),
      tip: nodeTip,
      sub: (id, c) => (id === "postes" ? fill(T.nodePostes, { n: nf(lang).format(c.users) }) : id === "branches" ? `× ${c.sites - 1}` : ""),
      warnLabel: T.prereqTitle,
      legend: { title: T.legendTitle, flows: T.flows, nodes: T.legendNodes, levels: [T.levels[1], T.levels[2], T.levels[3]], redundant: T.red_ha, warn: T.prereqTitle, hidden: T.legendHidden },
    });
    networkPane.dataset.zoomHint = T.zoomHint;
    panZoom = attachPanZoom(networkPane, topology.element, { signal, resetLabel: T.zoomReset, motion, initialZoom: () => (phone.matches ? 1.8 : 1) });
  }

  /** Infobulle d'un nœud de la vue réseau : l'essentiel sans ouvrir le panneau. */
  function nodeTip(id: string, isBadge: boolean): Tip | null {
    const brickId = isBadge ? id : NODES.find((n) => n.id === id)?.brick;
    if (brickId) {
      const b = BRICK_BY_ID.get(brickId)!;
      const st = cfg.bricks[brickId];
      const lines = [levelName(b, st.level) + (st.level && st.red === "ha" ? ` · ${T.red_ha}` : st.level && st.red === "multi" ? ` · ${T.red_multi}` : "")];
      if (st.level) lines.push(fill(T.perYear, { v: `≈ ${money(lang, mid(brickCost(b, st, cfg).annual))}` }));
      const iss = issuesOf(derived.issues, brickId)[0];
      return { title: tx(b.name, lang), lines, warn: iss ? tx(iss.rule.why, lang) : undefined };
    }
    const lvl = (b: string) => `${tx(BRICK_BY_ID.get(b)!.short, lang)} ${T.levels[cfg.bricks[b].level].toLowerCase()}`;
    switch (id) {
      case "postes": return { title: fill(T.nodePostes, { n: nf(lang).format(cfg.users) }), lines: [["edr", "patch", "mdm"].map(lvl).join(" · ")] };
      case "branches": return { title: fill(T.nodeBranches, { n: cfg.sites - 1 }), lines: [lvl("wan")] };
      case "remoteUsers": return { title: T.nodeRemote, lines: [lvl("remote"), lvl("mfa")] };
      case "dmz": return { title: T.nodeDmz, lines: [lvl("waf"), lvl("ddos")] };
      case "cloudApps": return { title: T.nodeSaas, lines: [lvl("saas"), lvl("saasBackup")] };
      case "iaas": return { title: T.nodeIaas, lines: [lvl("cloudSec")] };
      case "plc": return { title: T.nodePlc, lines: [lvl("otSeg"), lvl("otMon")] };
      default: return null;
    }
  }

  // ---------------------------------------------------------------- vue couches / réseau

  const KEY_PANE = "cfg:pane:v1";
  let pane: "layers" | "network" = store.get<string>(KEY_PANE) === "network" ? "network" : "layers";
  const paneBtns = root.querySelectorAll<HTMLButtonElement>("[data-pane-btn]");
  function setPane(next: typeof pane, animate = true, persist = true) {
    const before = animate && motion && next !== pane ? snapshot() : null;
    pane = next;
    if (persist) store.set(KEY_PANE, pane);
    paneBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.paneBtn === pane)));
    canvas.querySelectorAll<HTMLElement>("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== pane; });
    canvas.scrollTop = 0;
    if (before) morph(before);
    else if (animate && motion) canvas.querySelector<HTMLElement>(`[data-pane="${pane}"]`)!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
  }

  const topologyBadge = (id: string) => !NODES.some((n) => n.brick === id);
  /** Élément qui représente une brique dans la vue affichée (null si elle n'y est pas dessinée). */
  const brickElIn = (id: string): Element | null => (pane === "layers" ? nodes.get(id) ?? null : topology.brickEl(id));
  const rectOf = (e: Element) => (e.querySelector(":scope > .topo-box") ?? e).getBoundingClientRect();
  function snapshot() {
    const m = new Map<string, DOMRect>();
    for (const b of BRICKS) {
      const e = brickElIn(b.id);
      if (!e) continue;
      const r = rectOf(e);
      if (r.width) m.set(b.id, r);
    }
    return m;
  }
  /**
   * Bascule couches ↔ réseau : chaque brique glisse de sa place dans l'ancienne vue vers sa place
   * dans la nouvelle ; le décor (zones, flux, cadres des couches) apparaît ensuite.
   */
  function morph(before: Map<string, DOMRect>) {
    const target = canvas.querySelector<HTMLElement>(`[data-pane="${pane}"]`)!;
    const ctm = pane === "network" ? topology.element.getScreenCTM() : null;
    const k = ctm ? ctm.a : 1;
    let i = 0;
    for (const [id, from] of before) {
      const e = brickElIn(id) as HTMLElement | SVGElement | null;
      if (!e) continue;
      const to = rectOf(e);
      if (!to.width) continue;
      const dx = (from.left + from.width / 2 - (to.left + to.width / 2)) / k;
      const dy = (from.top + from.height / 2 - (to.top + to.height / 2)) / k;
      // Les pastilles (EDR, MFA…) sortent de leur brique sans être étirées à sa taille.
      const badge = e.classList.contains("topo-badge") || (pane === "layers" && !!topologyBadge(id));
      const sx = badge ? 1 : Math.min(1.4, Math.max(0.6, from.width / to.width));
      const sy = badge ? 1 : Math.min(1.4, Math.max(0.6, from.height / to.height));
      e.animate([{ translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}`, opacity: badge ? 0 : 1 }, { translate: "0 0", scale: "1 1", opacity: 1 }],
        { duration: 560, delay: Math.min(i++, 20) * 8, easing: "cubic-bezier(.3,.7,.2,1)", fill: "backwards" });
    }
    const decor = pane === "network"
      ? target.querySelectorAll(".topo-zones, .topo-flows, .topo-node:not([data-node-brick]), .topo-help")
      : target.querySelectorAll(".cfg-layer-label, .cfg-internet, .cfg-rail-label");
    decor.forEach((d) => d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 260, easing: "ease-out", fill: "backwards" }));
    if (pane === "layers") {
      target.querySelectorAll(".cfg-layer").forEach((l) => l.animate([{ borderColor: "transparent", backgroundColor: "transparent", boxShadow: "none" }, {}], { duration: 380, delay: 200, easing: "ease-out", fill: "backwards" }));
    }
  }
  // Plein écran : schéma et panneau ensemble.
  const fsBtn = q<HTMLButtonElement>("[data-fullscreen]");
  const body = q(".cfg-body");
  if (document.fullscreenEnabled) {
    fsBtn.hidden = false;
    fsBtn.addEventListener("click", () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void body.requestFullscreen().catch(() => {});
    }, { signal });
    document.addEventListener("fullscreenchange", () => {
      const on = document.fullscreenElement === body;
      fsBtn.setAttribute("aria-pressed", String(on));
      const label = on ? T.fullscreenExit : T.fullscreen;
      fsBtn.setAttribute("aria-label", label);
      fsBtn.title = label;
    }, { signal });
    signal.addEventListener("abort", () => { if (document.fullscreenElement === body) void document.exitFullscreen(); });
  }

  paneBtns.forEach((b) => b.addEventListener("click", () => setPane(b.dataset.paneBtn as typeof pane), { signal }));

  function hoverCat(id: CategoryId | null) {
    for (const [cid, s] of layerEls) s.classList.toggle("is-hover", cid === id);
  }

  /** Repeint le schéma depuis une configuration (réelle ou en aperçu). */
  /** Flux animés (colonne des couches, liens réseau) : quelques secondes après chaque changement, puis à l'arrêt. */
  let flowTimer = 0;
  function kickFlow() {
    root.setAttribute("data-flow", "");
    clearTimeout(flowTimer);
    flowTimer = window.setTimeout(() => root.removeAttribute("data-flow"), 4000);
  }
  signal.addEventListener("abort", () => clearTimeout(flowTimer));

  function paintCanvas(c: Config, d = derived, previewId?: string) {
    const warned = new Set(d.issues.map((i) => i.rule.brick));
    const focusCat = view.kind === "cat" ? view.id : view.kind === "brick" ? BRICK_BY_ID.get(view.id)!.category : null;
    const selected = view.kind === "brick" ? view.id : null;
    topology.paint({ cfg: c, warned, selected, preview: previewId, focusCat });
    canvas.querySelector<HTMLElement>(".cfg-map")!.dataset.focus = focusCat ?? "";
    for (const [cid, s] of layerEls) {
      s.hidden = !catOn(c, cid);
      s.classList.toggle("is-focus", cid === focusCat);
      const v = d.score.byCategory[cid];
      s.style.setProperty("--meter", String(v / 100));
      s.dataset.grade = v >= 70 ? "good" : v >= 40 ? "mid" : "low";
      const lbl = s.querySelector<HTMLElement>(".cfg-layer-label");
      if (lbl) lbl.title = fill(T.layerScore, { c: tx(CATEGORY_BY_ID.get(cid)!.name, lang), s: v });
    }
    kickFlow();
    for (const b of BRICKS) {
      const n = nodes.get(b.id)!;
      const s = c.bricks[b.id];
      n.dataset.level = String(s.level);
      n.dataset.red = s.level > 0 ? (s.red ?? "single") : "single";
      n.toggleAttribute("data-warn", warned.has(b.id));
      n.toggleAttribute("data-selected", b.id === selected);
      n.toggleAttribute("data-preview", b.id === previewId);
      const extra = [levelName(b, s.level)];
      if (s.red === "ha" && s.level) extra.push(T.red_ha);
      if (s.red === "multi" && s.level) extra.push(T.red_multi);
      if (warned.has(b.id)) extra.push(T.prereqTitle);
      n.setAttribute("aria-label", `${tx(b.name, lang)} : ${extra.join(", ")}`);
      if (b.id === selected) n.setAttribute("aria-current", "true");
      else n.removeAttribute("aria-current");
    }
  }

  /** Signale visuellement les briques modifiées, en cascade. */
  function pulse(ids: string[]) {
    if (!motion) return;
    ids.forEach((id, i) => {
      nodes.get(id)?.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.06)", offset: 0.35 }, { transform: "scale(1)" }],
        { duration: 420, delay: Math.min(i, 24) * 28, easing: "cubic-bezier(.3,.7,.4,1)" },
      );
    });
  }

  // ---------------------------------------------------------------- indicateurs

  type Ind = "protection" | "resistance" | "recovery" | "cost";
  const INDS: readonly Ind[] = ["protection", "resistance", "recovery", "cost"];
  interface Tile { box: HTMLElement; v: HTMLElement; delta: HTMLElement; sub: HTMLElement; ref: HTMLElement; viz: HTMLElement }
  const tiles = {} as Record<Ind, Tile>;
  let weakBtn!: HTMLButtonElement;
  let issuesBtn!: HTMLButtonElement;
  let refChip!: HTMLElement;
  let pinBtn!: HTMLButtonElement;
  const gauge = { fill: el("i", { class: "cfg-gauge-fill" }), target: el("i", { class: "cfg-gauge-target" }) };
  const resDots = el("span", { class: "cfg-res-dots", "aria-hidden": "true" });
  const recBar = { range: el("i", { class: "cfg-rec-range" }), goal: el("i", { class: "cfg-rec-goal" }) };
  const costBar = { tools: el("i", { class: "cfg-split-a" }), staff: el("i", { class: "cfg-split-b" }) };

  /** Repères de taille sur la jauge de protection (59) : score des profils de référence. */
  const MARKS = ["tpe", "pme", "eti", "group"].map((id) => {
    const p = PRESETS.find((x) => x.id === id)!;
    return { id, name: id === "group" ? T.markGroup : tx(p.name, lang), v: computeScore(configFromPreset(p)).global };
  });

  /** Échelle logarithmique du délai de reprise : de 2 h à 2 mois. */
  const REC_MIN = 2 / 24;
  const REC_MAX = 60;
  const recPos = (d: number) => Math.min(1, Math.max(0, Math.log(Math.max(d, REC_MIN) / REC_MIN) / Math.log(REC_MAX / REC_MIN)));

  function buildHud() {
    const tile = (key: Ind, label: string, viz: HTMLElement, unit?: string) => {
      const v = el("b");
      const delta = el("span", { class: "cfg-delta", "aria-hidden": "true" });
      const sub = el("span", { class: "cfg-ind-sub" });
      const ref = el("span", { class: "cfg-ind-ref" });
      const box = el("button", { type: "button", class: "cfg-ind", "data-ind": key },
        el("span", { class: "cfg-ind-k", text: label }),
        el("span", { class: "cfg-ind-v" }, v, unit ? el("span", { class: "cfg-ind-unit", text: unit }) : null, delta),
        viz,
        sub,
        ref,
      );
      box.addEventListener("click", () => go({ kind: "how", focus: key }), { signal });
      tiles[key] = { box, v, delta, sub, ref, viz };
      return box;
    };
    const gaugeEl = el("span", { class: "cfg-gauge", "aria-hidden": "true" },
      el("span", { class: "cfg-gauge-track" }, gauge.fill, gauge.target,
        MARKS.map((m) => el("i", { class: "cfg-gauge-mark", style: `--v:${m.v / 100}` }))),
      el("span", { class: "cfg-gauge-labels" }, MARKS.map((m) => el("span", { style: `--v:${m.v / 100}`, text: m.name }))),
    );
    const recEl = el("span", { class: "cfg-rec", "aria-hidden": "true" },
      el("span", { class: "cfg-rec-track" }, recBar.range, recBar.goal,
        [1, 7].map((dd) => el("i", { class: "cfg-gauge-mark", style: `--v:${recPos(dd)}` }))),
      el("span", { class: "cfg-gauge-labels" }, ([[1, T.recMarkDay], [7, T.recMarkWeek], [60, T.recMarkMonth]] as const).map(([dd, t]) => el("span", { style: `--v:${recPos(dd)}`, text: t }))),
    );
    const costEl = el("span", { class: "cfg-split", "aria-hidden": "true" }, costBar.tools, costBar.staff);

    weakBtn = el("button", { type: "button", class: "cfg-weak" }) as HTMLButtonElement;
    weakBtn.addEventListener("pointerenter", () => { const f = derived.weak.fix; if (f) preview(f.next, f.brick); }, { signal });
    weakBtn.addEventListener("pointerleave", () => preview(null), { signal });
    weakBtn.addEventListener("focus", () => { const f = derived.weak.fix; if (f) preview(f.next, f.brick); }, { signal });
    weakBtn.addEventListener("blur", () => preview(null), { signal });
    weakBtn.addEventListener("click", () => { const f = derived.weak.fix; preview(null); if (f) go({ kind: "brick", id: f.brick }); }, { signal });
    issuesBtn = el("button", { type: "button", class: "cfg-issues-btn" }, svgIcon(ICON_WARN), el("span")) as HTMLButtonElement;
    issuesBtn.addEventListener("click", () => go({ kind: "issues" }), { signal });
    refChip = el("span", { class: "cfg-ref-chip" });
    pinBtn = el("button", { type: "button", class: "cfg-pin" }, svgIcon(ICON_PIN), el("span")) as HTMLButtonElement;
    pinBtn.addEventListener("click", togglePin, { signal });

    hud.replaceChildren(
      el("div", { class: "cfg-hud-tiles" },
        tile("protection", T.indProtection, gaugeEl, "/100"),
        tile("resistance", T.indResistance, resDots),
        tile("recovery", T.indRecovery, recEl),
        tile("cost", T.indCost, costEl, T.perYearUnit),
      ),
      el("div", { class: "cfg-hud-foot" }, weakBtn, el("span", { class: "cfg-hud-spacer" }), issuesBtn, refChip, pinBtn),
    );
  }

  // Référence épinglée (60) : les indicateurs affichent en permanence l'écart avec elle.
  const KEY_REF = "cfg:ref:v1";
  let ref: { name: string; cfg: Config; d: Derived } | null = (() => {
    const r = store.get<{ name: string; cfg: Config }>(KEY_REF);
    const c = r && normalize(r.cfg);
    return c ? { name: r!.name, cfg: c, d: derive(c) } : null;
  })();
  function togglePin() {
    if (ref) { ref = null; store.set(KEY_REF, null); say(T.refRemoved); }
    else {
      const m = matchingPreset(cfg);
      const name = m ? tx(m.name, lang) : T.refCurrent;
      ref = { name, cfg: clone(cfg), d: derived };
      store.set(KEY_REF, { name, cfg });
      say(fill(T.refPinned, { name }));
      if (motion) hud.querySelectorAll(".cfg-ind-ref").forEach((e) => e.animate([{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "ease-out" }));
    }
    paintHud(derived);
  }

  const shown = { protection: 0, cost: 0 };
  const counters = new Map<string, number>();
  function countTo(key: keyof typeof shown, to: number, render: (v: number) => string) {
    const target = tiles[key].v;
    const from = shown[key];
    shown[key] = to;
    cancelAnimationFrame(counters.get(key) ?? 0);
    if (!motion || from === to) { target.textContent = render(to); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 480);
      target.textContent = render(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) counters.set(key, requestAnimationFrame(step));
    };
    counters.set(key, requestAnimationFrame(step));
  }

  /** Coût par utilisateur, arrondi à 10 € (« 1 590 € »). */
  const perUser = (annual: number) => {
    const v = annual / Math.max(1, cfg.users);
    if (v >= 10000) return money(lang, v);
    const n = nf(lang).format(Math.round(v / 10) * 10);
    return lang === "fr" ? `${n} €` : `€${n}`;
  };
  const midDays = (d: Derived) => (d.rec.days[0] + d.rec.days[1]) / 2;
  const signed = (v: number, f: (a: number) => string) => `${v > 0 ? "+" : "−"}${f(Math.abs(v))}`;
  /** Écart entre deux états pour chaque indicateur : texte et sens (meilleur, moins bon, neutre). */
  function gap(a: Derived, b: Derived): Record<Ind, { text: string; dir: "up" | "down" | "cost" } | null> {
    const dp = b.score.global - a.score.global;
    const dr = b.res.value - a.res.value;
    const dd = midDays(b) - midDays(a);
    const dc = mid(b.totals.annual) - mid(a.totals.annual);
    return {
      protection: dp ? { text: signed(dp, String), dir: dp > 0 ? "up" : "down" } : null,
      resistance: dr ? { text: signed(dr, (v) => nf(lang).format(v)), dir: dr > 0 ? "up" : "down" } : null,
      recovery: Math.abs(dd) > 0.01 ? { text: `→ ${formatDays(b.rec.days, lang)}`, dir: dd < 0 ? "up" : "down" } : null,
      cost: Math.abs(dc) >= 500 ? { text: signed(dc, (v) => money(lang, v)), dir: "cost" } : null,
    };
  }

  function paintHud(d = derived, opts: { animate?: boolean; previewOf?: Derived } = {}) {
    const p = opts.previewOf;
    if (p) {
      // Aperçu : les valeurs restent celles de la configuration réelle, l'écart s'affiche à côté.
      const g = gap(d, p);
      for (const k of INDS) setDelta(k, g[k], "is-static");
      paintIssues(p);
      return;
    }
    const prev = prevDerived;
    prevDerived = d;
    const sc = d.score;

    // Protection
    countTo("protection", sc.global, (v) => String(Math.round(v)));
    gauge.fill.style.setProperty("--v", String(sc.global / 100));
    gauge.target.style.setProperty("--v", String(sc.target / 100));
    const pOk = sc.global >= sc.target;
    state("protection", pOk, pOk ? fill(T.indTargetMet, { v: sc.target }) : fill(T.indTargetGap, { v: sc.target, d: sc.target - sc.global }));
    tiles.protection.box.setAttribute("aria-label", `${T.indProtection} ${sc.global}/100. ${tiles.protection.sub.textContent}`);

    // Résistance
    const r = d.res;
    tiles.resistance.v.textContent = `${r.blocked}/${r.total}`;
    resDots.replaceChildren(...r.runs.map((x) => el("i", { "data-o": x.run.outcome })));
    const rOk = r.value >= r.goal;
    const plus = r.contained ? `${fill(T.indResContained, { n: r.contained, s: r.contained > 1 ? "s" : "" })} · ` : "";
    state("resistance", rOk, `${rOk ? "✓ " : ""}${plus}${fill(T.indResGoal, { g: r.goal, a: T[`attacker_${attacker}`] })}`);
    tiles.resistance.box.setAttribute("aria-label", `${T.indResistance} : ${fill(T.indResValue, { n: r.blocked, t: r.total })}. ${tiles.resistance.sub.textContent}`);

    // Reprise
    tiles.recovery.v.textContent = formatDays(d.rec.days, lang);
    recBar.range.style.setProperty("--a", String(recPos(d.rec.days[0])));
    recBar.range.style.setProperty("--b", String(recPos(d.rec.days[1])));
    recBar.goal.style.setProperty("--v", String(recPos(d.rec.goal)));
    state("recovery", d.rec.ok, `${d.rec.ok ? "✓ " : ""}${fill(T.indRecGoal, { v: formatDays([d.rec.goal, d.rec.goal], lang).replace("≈ ", "") })}`);
    tiles.recovery.box.setAttribute("aria-label", `${T.indRecovery} : ${tiles.recovery.v.textContent}. ${tiles.recovery.sub.textContent}`);

    // Coût
    const annual = mid(d.totals.annual);
    countTo("cost", annual, (v) => `≈ ${money(lang, v)}`);
    const staff = d.totals.fte * cfg.assumptions.fteCost;
    const tools = Math.max(0, annual - staff);
    costBar.tools.style.flexGrow = String(tools || 0.0001);
    costBar.staff.style.flexGrow = String(staff || 0.0001);
    costBar.tools.title = `${T.tools} ${money(lang, tools)}`;
    costBar.staff.title = `${T.staff} ${money(lang, staff)}`;
    if (budget === null) {
      tiles.cost.sub.textContent = fill(T.indCostSub, { u: perUser(annual), f: fteFmt(lang, d.totals.fte) });
      tiles.cost.box.dataset.state = "neutral";
    } else {
      const within = annual <= budget;
      state("cost", within, within ? `✓ ${fill(T.budgetShortOk, { b: money(lang, budget) })}` : fill(T.budgetShortOver, { m: money(lang, annual - budget) }));
    }
    tiles.cost.box.setAttribute("aria-label", `${T.indCost} : ${money(lang, annual)} ${T.perYearUnit}. ${tiles.cost.sub.textContent}`);

    // Écarts : flottants après un changement, permanents face à la référence.
    const g = prev && opts.animate ? gap(prev, d) : null;
    for (const k of INDS) setDelta(k, g?.[k] ?? null, "is-float");
    const rg = ref ? gap(ref.d, d) : null;
    for (const k of INDS) {
      const e = tiles[k].ref;
      const x = rg?.[k];
      e.hidden = !ref;
      e.textContent = ref ? (x ? `${T.refShort} ${x.text}` : `${T.refShort} =`) : "";
      e.dataset.dir = x?.dir ?? "";
    }
    refChip.hidden = !ref;
    refChip.textContent = ref ? fill(T.refChip, { name: ref.name }) : "";
    pinBtn.setAttribute("aria-pressed", String(!!ref));
    const pinLabel = ref ? T.refUnpin : T.refPin;
    pinBtn.setAttribute("aria-label", pinLabel);
    pinBtn.title = pinLabel;
    pinBtn.querySelector("span")!.textContent = ref ? "" : T.refPinShort;

    // Point faible (58)
    const w = d.weak;
    const fnName = T[`fn_${w.fn}`];
    if (!w.fix || w.value >= 85) {
      weakBtn.replaceChildren(el("span", { class: "cfg-weak-k", text: T.weakNone }));
      weakBtn.disabled = true;
    } else {
      weakBtn.disabled = false;
      const b = BRICK_BY_ID.get(w.fix.brick)!;
      weakBtn.replaceChildren(
        el("span", { class: "cfg-weak-k", text: T.weakTitle }),
        el("b", { text: `${T[`weak_${w.fn}`]} ${w.value}/100`, title: `NIST CSF : ${fnName}` }),
        el("span", { class: "cfg-weak-fix", text: fill(T.weakFix, { b: tx(b.short, lang), l: T.levels[w.fix.level], c: signed(w.fix.cost, (v) => money(lang, v)) }) }),
        svgIcon(ICON_NEXT),
      );
    }
    paintIssues(d);
  }
  let prevDerived: Derived | null = null;

  function paintIssues(d: Derived) {
    const n = d.issues.length;
    issuesBtn.hidden = n === 0;
    issuesBtn.querySelector("span")!.textContent = String(n);
    issuesBtn.setAttribute("aria-label", fill(T.issues, { n }));
    issuesBtn.title = fill(T.issues, { n });
  }

  function state(k: Ind, ok: boolean, text: string) {
    tiles[k].box.dataset.state = ok ? "ok" : "below";
    tiles[k].sub.textContent = text;
  }

  function setDelta(k: Ind, g: { text: string; dir: string } | null, kind: "is-static" | "is-float") {
    const e = tiles[k].delta;
    e.className = "cfg-delta";
    if (!g || (kind === "is-float" && !motion)) { e.textContent = ""; return; }
    e.textContent = g.text;
    void e.offsetWidth; // relance l'animation
    e.className = `cfg-delta ${kind} is-${g.dir}`;
  }

  // ---------------------------------------------------------------- historique

  function commit(next: Config, opts: { transient?: boolean; keepPanel?: boolean; pulseIds?: string[]; message?: string } = {}) {
    if (same(next, cfg)) return;
    const prev = cfg;
    if (!opts.transient) {
      past.push(dragBase ?? prev);
      if (past.length > 100) past.shift();
      future.length = 0;
      dragBase = null;
    } else if (!dragBase) dragBase = prev;
    apply(next, opts.pulseIds ?? changedIds(prev, next), opts.keepPanel);
    if (opts.message) say(opts.message);
  }

  /** Après un changement, le panneau est reconstruit sous le pointeur immobile : pas d'aperçu
   *  tant que la souris n'a pas bougé (sinon la carte qui glisse sous elle s'afficherait). */
  let previewArmed = true;
  window.addEventListener("pointermove", () => { previewArmed = true; }, { passive: true, signal });

  function apply(next: Config, pulseIds: string[], keepPanel = false) {
    previewArmed = false;
    cfg = next;
    derived = derive(cfg);
    store.set(KEY_CURRENT, cfg);
    paintCanvas(cfg);
    paintHud(derived, { animate: true });
    pulse(pulseIds);
    if (!keepPanel) renderPanel("none");
    syncBar();
  }

  const changedIds = (a: Config, b: Config) => BRICKS.filter((x) => !same(a.bricks[x.id], b.bricks[x.id])).map((x) => x.id);

  function undo() {
    const prev = past.pop();
    if (!prev) return;
    future.push(cfg);
    const ids = changedIds(cfg, prev);
    apply(prev, ids);
    say(T.undone);
  }
  function redo() {
    const next = future.pop();
    if (!next) return;
    past.push(cfg);
    apply(next, changedIds(cfg, next));
    say(T.redone);
  }

  function syncBar() {
    undoBtn.disabled = past.length === 0;
    redoBtn.disabled = future.length === 0;
    const m = matchingPreset(cfg);
    presetSel.value = m?.id ?? "custom";
  }

  function say(msg: string) {
    announce.textContent = "";
    requestAnimationFrame(() => (announce.textContent = msg));
  }

  // ---------------------------------------------------------------- modifications

  const setBrick = (id: string, patch: Partial<Config["bricks"][string]>) => {
    const next = clone(cfg);
    next.bricks[id] = { ...next.bricks[id], ...patch };
    return next;
  };

  function applyPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    const next = configFromPreset(p, cfg.assumptions);
    // Ordre de la cascade : de haut en bas du schéma.
    const order = [...CATEGORIES].sort((a, b) => Number(!!a.transverse) - Number(!!b.transverse)).flatMap((c) => bricksOf(c.id).map((b) => b.id));
    const changed = new Set(changedIds(cfg, next));
    commit(next, { pulseIds: order.filter((x) => changed.has(x)), message: fill(T.applied, { name: tx(p.name, lang) }) });
  }

  // ---------------------------------------------------------------- panneau

  function go(v: View) {
    if (same(v, view)) return;
    viewStack.push(view);
    view = v;
    renderPanel("forward");
    paintCanvas(cfg);
    syncRun();
  }
  function back() {
    const v = viewStack.pop();
    if (!v) return;
    const from = view;
    view = v;
    renderPanel("back", from);
    paintCanvas(cfg);
    syncRun();
  }
  /** Retour à un parent logique (couche d'une brique, aperçu), sans dépendre de l'historique. */
  function up() {
    const parent: View =
      view.kind === "brick" ? { kind: "cat", id: BRICK_BY_ID.get(view.id)!.category }
      : mode === "simulate" ? { kind: "sim" }
      : mode === "analyze" ? { kind: "analyze" }
      : { kind: "home" };
    if (same(parent, view)) return;
    const from = view;
    if (viewStack.length && same(viewStack[viewStack.length - 1], parent)) viewStack.pop();
    else viewStack.length = 0;
    view = parent;
    renderPanel("back", from);
    paintCanvas(cfg);
    syncRun();
  }

  // ---------------------------------------------------------------- tiroir (petits écrans)

  let sheetOpen = false;
  /** Élément qui a ouvert le tiroir : le focus y revient à la fermeture. */
  let sheetOrigin: HTMLElement | null = null;
  const wantsSheet = () => narrow.matches && (view.kind === "brick" || view.kind === "cat");

  function syncSheet() {
    const want = wantsSheet();
    if (want === sheetOpen) return;
    sheetOpen = want;
    if (want) {
      const a = document.activeElement as HTMLElement | null;
      sheetOrigin = a && root.contains(a) && !panel.contains(a) ? a : null;
      // Le panneau quitte le flux : une cale garde sa hauteur pour que la page ne saute pas.
      sheetSpacer.style.height = `${panel.offsetHeight}px`;
      sheetSpacer.hidden = false;
      sheetBackdrop.hidden = false;
      panel.setAttribute("data-sheet", "");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", T.sheetClose);
      if (motion) panel.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 280, easing: "cubic-bezier(.2,.7,.3,1)" });
      // La brique touchée reste visible au-dessus du tiroir, pour voir l'effet du choix.
      requestAnimationFrame(() => {
        const o = sheetOrigin?.getBoundingClientRect();
        if (!o) return;
        const limit = innerHeight - panel.offsetHeight - 16;
        if (o.bottom > limit) scrollBy({ top: Math.min(o.bottom - limit, o.top - 90), behavior: motion ? "smooth" : "auto" });
      });
    } else {
      panel.removeAttribute("data-sheet");
      panel.removeAttribute("role");
      panel.removeAttribute("aria-label");
      panel.style.transform = "";
      sheetSpacer.hidden = true;
      sheetBackdrop.hidden = true;
      if (sheetOrigin?.isConnected) sheetOrigin.focus({ preventScroll: true });
      sheetOrigin = null;
    }
  }
  /** Ferme le tiroir : retour à l'aperçu, quel que soit le chemin parcouru. */
  function closeSheet() {
    if (!sheetOpen) return;
    viewStack.length = 0;
    const from = view;
    view = { kind: "home" };
    renderPanel("none", from);
    paintCanvas(cfg);
    syncRun();
  }
  sheetBackdrop.addEventListener("click", closeSheet, { signal });
  narrow.addEventListener("change", () => renderPanel("none"), { signal });
  // Glisser la poignée vers le bas ferme le tiroir.
  panel.addEventListener("pointerdown", (e) => {
    if (!sheetOpen || !(e.target as HTMLElement).closest(".cfg-sheet-grip")) return;
    const y0 = e.clientY;
    let dy = 0;
    const id = e.pointerId;
    (e.target as HTMLElement).setPointerCapture(id);
    const moveH = (ev: PointerEvent) => { dy = Math.max(0, ev.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
    const upH = () => {
      panel.removeEventListener("pointermove", moveH);
      panel.removeEventListener("pointerup", upH);
      panel.removeEventListener("pointercancel", upH);
      if (dy > 80) closeSheet();
      else panel.style.transform = "";
    };
    panel.addEventListener("pointermove", moveH, { signal });
    panel.addEventListener("pointerup", upH, { signal });
    panel.addEventListener("pointercancel", upH, { signal });
  }, { signal });

  function renderPanel(dir: "forward" | "back" | "none", from?: View) {
    const active = document.activeElement as HTMLElement | null;
    const focusKey = panel.contains(active) ? active?.dataset.key : undefined;
    const scroll = panel.scrollTop;
    const content = el("div", { class: "cfg-view", "data-view": view.kind }, renderView());
    const wasOpen = sheetOpen;
    syncSheet();
    const justClosed = wasOpen && !sheetOpen;
    const grip = sheetOpen
      ? el("button", { type: "button", class: "cfg-sheet-grip", "aria-label": T.sheetClose, title: T.sheetClose, onclick: closeSheet }, el("span", { "aria-hidden": "true" }))
      : null;
    panel.replaceChildren(...(grip ? [grip, content] : [content]));
    // Tiroir refermé : le focus est déjà revenu sur la brique d'origine.
    if (justClosed) return;

    if (dir === "none") {
      panel.scrollTop = scroll;
      if (focusKey) panel.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
      return;
    }
    panel.scrollTop = 0;
    if (motion) {
      const x = dir === "forward" ? 18 : -18;
      content.animate([{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.7,.3,1)" });
    }
    // Focus : titre de la vue en avançant, élément d'origine en revenant.
    const originKey = from && (from.kind === "brick" ? `brick:${from.id}` : from.kind === "cat" ? `cat:${from.id}` : `view:${from.kind}`);
    const target = (dir === "back" && originKey && panel.querySelector<HTMLElement>(`[data-key="${CSS.escape(originKey)}"]`)) || panel.querySelector<HTMLElement>("h2");
    target?.focus({ preventScroll: true });
  }

  const header = (title: string, eyebrow?: string, withBack = true) =>
    el("header", { class: "cfg-view-head" },
      withBack ? el("button", { type: "button", class: "cfg-back", onclick: () => (viewStack.length ? back() : up()) }, svgIcon(ICON_BACK), el("span", { text: T.back })) : null,
      eyebrow ? el("p", { class: "cfg-eyebrow", text: eyebrow }) : null,
      el("h2", { tabindex: "-1", text: title }),
    );

  function renderView(): Kid[] {
    switch (view.kind) {
      case "home": return viewHome();
      case "profile": return viewProfile();
      case "cat": return viewCat(view.id);
      case "brick": return viewBrick(view.id);
      case "how": return viewHow(view.focus);
      case "issues": return viewIssues();
      case "saved": return viewSaved();
      case "sim": return viewSim();
      case "run": return viewRun(view.id);
      case "analyze": return viewAnalyze();
      case "frameworks": return viewFrameworks();
      case "budget": return viewBudget();
      case "roadmap": return viewRoadmap();
      case "compare": return viewCompare(view.idx);
    }
  }

  const meter = (v: number) => el("span", { class: "cfg-mini-meter", "data-grade": v >= 70 ? "good" : v >= 40 ? "mid" : "low", style: `--v:${v / 100}`, "aria-hidden": "true" }, el("i"));

  function viewHome(): Kid[] {
    const sector = SECTORS.find((s) => s.id === cfg.risk.sector)!;
    const company = el("button", { type: "button", class: "cfg-row cfg-row--card", "data-key": "view:profile", onclick: () => go({ kind: "profile" }) },
      el("span", { class: "cfg-row-main" },
        el("span", { class: "cfg-row-title", text: T.company }),
        el("span", { class: "cfg-row-sub", text: fill(T.companySummary, { u: nf(lang).format(cfg.users), s: cfg.sites, sector: tx(sector.name, lang) }) }),
      ),
      svgIcon(ICON_NEXT),
    );
    const rows = CATEGORIES.filter((c) => catOn(cfg, c.id)).map((c) => {
      const bs = bricksOf(c.id);
      const on = bs.filter((b) => cfg.bricks[b.id].level > 0).length;
      const warn = derived.issues.some((i) => BRICK_BY_ID.get(i.rule.brick)!.category === c.id);
      const row = el("button", { type: "button", class: "cfg-row", "data-key": `cat:${c.id}`, onclick: () => go({ kind: "cat", id: c.id }) },
        el("span", { class: "cfg-row-main" },
          el("span", { class: "cfg-row-title" }, tx(c.name, lang), warn ? el("span", { class: "cfg-dot", title: T.prereqTitle }) : null),
          el("span", { class: "cfg-row-sub", text: fill(T.catSummary, { s: derived.score.byCategory[c.id], n: on, t: bs.length }) }),
        ),
        el("span", { class: "cfg-levelbar", "aria-hidden": "true" }, bs.map((b) => el("i", { "data-level": cfg.bricks[b.id].level }))),
        svgIcon(ICON_NEXT),
      );
      row.addEventListener("pointerenter", () => hoverCat(c.id), { signal });
      row.addEventListener("pointerleave", () => hoverCat(null), { signal });
      return row;
    });
    return [header(T.overview, undefined, false), company, el("div", { class: "cfg-list" }, rows)];
  }

  function segmented<V extends string>(name: string, key: string, options: readonly { id: V; name: string }[], value: V, onPick: (v: V) => void, wrap = false) {
    return el("div", { class: `cfg-seg${wrap ? " cfg-seg--wrap" : ""}`, role: "radiogroup", "aria-label": name },
      options.map((o) => {
        const input = el("input", { type: "radio", name: `${key}`, value: o.id, "data-key": `${key}:${o.id}` }) as HTMLInputElement;
        input.checked = o.id === value;
        input.addEventListener("change", () => input.checked && onPick(o.id), { signal });
        return el("label", {}, input, el("span", { text: o.name }));
      }),
    );
  }
  const field = (label: string, control: Node, help?: string) =>
    el("div", { class: "cfg-field" }, el("p", { class: "cfg-field-label", text: label }), control, help ? el("p", { class: "cfg-help", text: help }) : null);

  function viewProfile(): Kid[] {
    const setRisk = <K extends keyof Config["risk"]>(k: K, v: Config["risk"][K]) => {
      const next = clone(cfg);
      next.risk[k] = v;
      // Plus d'ateliers : la couche industrielle disparaît, ses briques avec.
      if (k === "ot" && !v) for (const b of bricksOf("ot")) next.bricks[b.id] = { ...next.bricks[b.id], level: 0 };
      commit(next);
    };
    // Utilisateurs : curseur logarithmique (1 → 20 000) + saisie directe.
    const MAXU = 20000;
    const toSlider = (u: number) => Math.round((Math.log10(Math.max(1, u)) / Math.log10(MAXU)) * 1000);
    const fromSlider = (v: number) => {
      const u = Math.pow(10, (v / 1000) * Math.log10(MAXU));
      const step = u < 50 ? 1 : u < 500 ? 10 : u < 5000 ? 50 : 500;
      return Math.max(1, Math.round(u / step) * step);
    };
    const usersNum = el("input", { type: "number", min: 1, max: 200000, inputmode: "numeric", class: "cfg-num", "data-key": "users-num", "aria-label": T.users }) as HTMLInputElement;
    usersNum.value = String(cfg.users);
    const usersRange = el("input", { type: "range", min: 0, max: 1000, class: "cfg-range", "data-key": "users-range", "aria-label": T.users }) as HTMLInputElement;
    usersRange.value = String(toSlider(cfg.users));
    usersRange.setAttribute("aria-valuetext", String(cfg.users));
    const setUsers = (u: number, transient: boolean) => {
      const next = clone(cfg);
      next.users = u;
      // Pendant le glissement, le panneau n'est pas reconstruit (le curseur garderait mal la main).
      commit(next, { transient, keepPanel: transient, pulseIds: [] });
      usersNum.value = String(cfg.users);
      usersRange.setAttribute("aria-valuetext", String(cfg.users));
    };
    usersRange.addEventListener("input", () => setUsers(fromSlider(+usersRange.value), true), { signal });
    usersRange.addEventListener("change", () => {
      // Fin du glissement : une seule entrée d'historique depuis l'état d'avant.
      if (dragBase) { const base = dragBase; dragBase = null; if (!same(base, cfg)) { past.push(base); future.length = 0; syncBar(); } }
    }, { signal });
    usersNum.addEventListener("change", () => {
      const u = Math.round(+usersNum.value);
      if (Number.isFinite(u) && u >= 1) setUsers(Math.min(200000, u), false);
      else usersNum.value = String(cfg.users);
    }, { signal });

    const sitesNum = el("input", { type: "number", min: 1, max: 500, class: "cfg-num", "data-key": "sites-num", "aria-label": T.sites }) as HTMLInputElement;
    sitesNum.value = String(cfg.sites);
    const setSites = (s: number) => { const next = clone(cfg); next.sites = Math.min(500, Math.max(1, s)); commit(next, { pulseIds: [] }); };
    sitesNum.addEventListener("change", () => setSites(Math.round(+sitesNum.value) || 1), { signal });
    const step = (d: number, label: string) => el("button", { type: "button", class: "cfg-step", "data-key": `sites:${d}`, "aria-label": `${T.sites} ${label}`, onclick: () => setSites(cfg.sites + d), text: label });

    const opts = <V extends string>(list: readonly { id: V; name: { fr: string; en?: string } }[]) => list.map((o) => ({ id: o.id, name: tx(o.name, lang) }));
    return [
      header(T.company),
      el("div", { class: "cfg-form" },
        field(T.users, el("div", { class: "cfg-users" }, usersRange, usersNum)),
        field(T.sites, el("div", { class: "cfg-stepper" }, step(-1, "−"), sitesNum, step(1, "+"))),
        field(T.sector, segmented(T.sector, "sector", opts(SECTORS), cfg.risk.sector, (v) => setRisk("sector", v), true)),
        field(T.sensitivity, segmented(T.sensitivity, "sens", opts(GRADES), cfg.risk.sensitivity, (v) => setRisk("sensitivity", v)), T.sensitivityHelp),
        field(T.exposure, segmented(T.exposure, "expo", opts(GRADES), cfg.risk.exposure, (v) => setRisk("exposure", v)), T.exposureHelp),
        field(T.nis2, segmented(T.nis2, "nis2", opts(NIS2), cfg.risk.nis2, (v) => setRisk("nis2", v)), T.nis2Help),
        field(T.cloudShare, segmented(T.cloudShare, "cloud", opts(GRADES), cfg.risk.cloud, (v) => setRisk("cloud", v)), T.cloudShareHelp),
        field(T.otLabel, segmented(T.otLabel, "ot", [{ id: "no", name: T.no }, { id: "yes", name: T.yes }], cfg.risk.ot ? "yes" : "no", (v) => setRisk("ot", v === "yes")), T.otHelp),
        field(T.outsourcedLabel, segmented(T.outsourcedLabel, "outsourced", [{ id: "no", name: T.no }, { id: "yes", name: T.yes }], cfg.risk.outsourced ? "yes" : "no", (v) => setRisk("outsourced", v === "yes")), T.outsourcedHelp),
        el("p", { class: "cfg-note", text: T.riskNote }),
      ),
    ];
  }

  function viewCat(id: CategoryId): Kid[] {
    const c = CATEGORY_BY_ID.get(id)!;
    const rows = bricksOf(id).map((b) => {
      const s = cfg.bricks[b.id];
      const warn = issuesOf(derived.issues, b.id).length > 0;
      const row = el("button", { type: "button", class: "cfg-row", "data-key": `brick:${b.id}`, onclick: () => go({ kind: "brick", id: b.id }) },
        el("span", { class: "cfg-row-main" },
          el("span", { class: "cfg-row-title" }, tx(b.name, lang), warn ? el("span", { class: "cfg-dot", title: T.prereqTitle }) : null),
          el("span", { class: "cfg-row-sub", text: levelName(b, s.level) }),
        ),
        el("span", { class: "cfg-chip", "data-level": s.level, text: T.levels[s.level] }),
        svgIcon(ICON_NEXT),
      );
      row.addEventListener("pointerenter", () => nodes.get(b.id)?.classList.add("is-hint"), { signal });
      row.addEventListener("pointerleave", () => nodes.get(b.id)?.classList.remove("is-hint"), { signal });
      return row;
    });
    return [
      header(tx(c.name, lang)),
      el("p", { class: "cfg-lead" }, tx(c.summary, lang), " ", el("span", { class: "cfg-muted", text: fill(T.layerScore, { v: derived.score.byCategory[id] }) })),
      el("div", { class: "cfg-list" }, rows),
    ];
  }

  /** Aperçu au survol d'une option : schéma en fantôme, écarts dans les indicateurs. */
  function preview(next: Config | null, id?: string) {
    if (!next) { paintCanvas(cfg); paintHud(derived); return; }
    const d = derive(next, true);
    paintCanvas(next, d, id);
    paintHud(derived, { previewOf: d });
  }

  function viewBrick(id: string): Kid[] {
    const b = BRICK_BY_ID.get(id)!;
    const s = cfg.bricks[id];
    const cat = CATEGORY_BY_ID.get(b.category)!;

    const levelOpts = ([0, 1, 2, 3] as Level[]).map((l) => {
      const next = setBrick(id, { level: l });
      const cost = brickCost(b, next.bricks[id], cfg);
      const input = el("input", { type: "radio", name: "level", value: l, "data-key": `level:${l}` }) as HTMLInputElement;
      input.checked = s.level === l;
      input.addEventListener("change", () => input.checked && commit(next, { pulseIds: [id] }), { signal });
      const card = el("label", { class: "cfg-level", "data-level": l },
        input,
        el("span", { class: "cfg-level-body" },
          el("span", { class: "cfg-level-top" },
            el("span", { class: "cfg-level-tag", text: T.levels[l] }),
            l > 0 ? el("span", { class: "cfg-level-cost", text: fill(T.perYear, { v: `≈ ${money(lang, mid(cost.annual))}` }) }) : null,
          ),
          el("span", { class: "cfg-level-name", text: l === 0 ? T.levelAbsentDesc : tx(b.levels[l - 1].name, lang) }),
          l > 0 ? el("span", { class: "cfg-level-desc", text: tx(b.levels[l - 1].desc, lang) }) : null,
        ),
      );
      const on = () => previewArmed && l !== cfg.bricks[id].level && preview(next, id);
      const off = () => preview(null);
      card.addEventListener("pointerenter", on, { signal });
      card.addEventListener("pointerleave", off, { signal });
      return card;
    });

    const own = issuesOf(derived.issues, id);
    const issueBox = own.length
      ? el("div", { class: "cfg-callout", role: "note" },
          el("p", { class: "cfg-callout-title" }, svgIcon(ICON_WARN), el("span", { text: T.prereqTitle })),
          own.map((i) => issueLine(i)),
          el("p", { class: "cfg-help", text: T.prereqEffect }),
        )
      : null;

    const optionBlocks: Node[] = [];
    if (b.redundancy) {
      // Doubler sur deux sites n'a de sens qu'avec au moins deux sites.
      const list = (["single", "ha", "multi"] as Redundancy[]).filter((r) => r !== "multi" || cfg.sites > 1 || s.red === "multi").map((r) => ({ id: r, name: T[`red_${r}`] }));
      optionBlocks.push(field(T.redundancy, segmented(T.redundancy, "red", list, s.red ?? "single", (v) => commit(setBrick(id, { red: v }), { pulseIds: [id] }))));
    }
    if (b.hosting && b.hosting.length > 1) {
      const list = b.hosting.map((h) => ({ id: h, name: T[`host_${h}`] }));
      optionBlocks.push(field(T.hosting, segmented(T.hosting, "host", list, s.host ?? b.hosting[0], (v: Hosting) => commit(setBrick(id, { host: v }), { pulseIds: [id] }))));
    }
    const options = optionBlocks.length && s.level > 0
      ? el("details", { class: "cfg-details", "data-key": "opt", open: s.red !== "single" && s.red !== undefined ? true : undefined },
          el("summary", { text: T.options }), el("div", { class: "cfg-form" }, optionBlocks))
      : null;

    const k = brickCost(b, s, cfg);
    const costBox = s.level > 0
      ? el("details", { class: "cfg-details" },
          el("summary", { text: T.costDetail }),
          el("dl", { class: "cfg-dl" },
            el("dt", { text: T.capex }), el("dd", { text: fill(T.capexAmort, { v: moneyRange(lang, k.capex), y: cfg.assumptions.amortYears }) }),
            el("dt", { text: T.opex }), el("dd", { text: fill(T.perYear, { v: moneyRange(lang, k.opex) }) }),
            el("dt", { text: T.people }), el("dd", { text: `${fill(T.fteValue, { v: nf(lang, 2).format(k.fte) })} · ${fill(T.perYear, { v: money(lang, k.fte * cfg.assumptions.fteCost) })}` }),
            el("dt", { class: "is-total", text: T.annual }), el("dd", { class: "is-total", text: fill(T.perYear, { v: moneyRange(lang, k.annual) }) }),
          ),
        )
      : null;

    return [
      header(tx(b.name, lang), tx(cat.name, lang)),
      el("p", { class: "cfg-lead", text: tx(b.role, lang) }),
      issueBox,
      el("div", { class: "cfg-levels", role: "radiogroup", "aria-label": tx(b.name, lang) }, levelOpts),
      options,
      brickAttacks(id),
      costBox,
    ];
  }

  /** Où la brique pèse dans les attaques simulées (face à l'attaquant choisi). */
  function brickAttacks(id: string): Kid {
    type Row = { sc: Scenario; step: string; kind: "block" | "detect"; d: Defense };
    const rows: Row[] = [];
    for (const sc of scenariosFor(cfg)) {
      for (const st of sc.steps.flatMap((x) => (x.alt ? [x, x.alt] : [x]))) {
        for (const kind of ["block", "detect"] as const) {
          const list = (kind === "block" ? st.blockers : st.detectors) ?? [];
          const hits = list.map((d) => adjust(d, kind, attacker)).filter((d) => d.all.some((r) => r.brick === id));
          if (!hits.length) continue;
          // La défense la moins exigeante pour cette brique.
          const d = hits.reduce((a, x) => (x.all.find((r) => r.brick === id)!.min < a.all.find((r) => r.brick === id)!.min ? x : a));
          rows.push({ sc, step: tx(st.title, lang), kind, d });
        }
      }
    }
    if (!rows.length) return el("p", { class: "cfg-help cfg-brick-atk-none", text: T.brickNoAttack });
    const met = rows.filter((r) => isMet(cfg, r.d)).length;
    return el("details", { class: "cfg-details", "data-key": "atk" },
      el("summary", { text: fill(T.brickAttacks, { n: met, t: rows.length }) }),
      el("ul", { class: "cfg-brick-atk" }, rows.map((r) => {
        const mine = r.d.all.find((x) => x.brick === id)!;
        const others = r.d.all.filter((x) => x.brick !== id).map((x) => `${tx(BRICK_BY_ID.get(x.brick)!.short, lang)} ≥ ${T.levels[x.min]}`);
        const ok = isMet(cfg, r.d);
        return el("li", { "data-met": String(ok) },
          el("span", { class: "cfg-brick-atk-where", text: `${tx(r.sc.title, lang)} · ${r.step}` }),
          el("span", { class: "cfg-brick-atk-what", text: [fill(r.kind === "block" ? T.brickBlocks : T.brickDetects, { l: T.levels[mine.min] }), others.length ? fill(T.brickWith, { o: others.join(", ") }) : ""].filter(Boolean).join(" ") }),
        );
      })),
    );
  }

  function issueLine(i: Issue) {
    const needs = BRICK_BY_ID.get(i.rule.needs)!;
    const btn = el("button", {
      type: "button",
      class: "cfg-fix",
      "data-key": `fix:${i.rule.brick}:${i.rule.needs}`,
      text: fill(T.fix, { brick: tx(needs.short, lang), level: T.levels[i.rule.min] }),
    });
    btn.addEventListener("click", () => commit(setBrick(i.rule.needs, { level: i.rule.min }), { pulseIds: [i.rule.needs] }), { signal });
    btn.addEventListener("pointerenter", () => preview(setBrick(i.rule.needs, { level: i.rule.min }), i.rule.needs), { signal });
    btn.addEventListener("pointerleave", () => preview(null), { signal });
    return el("div", { class: "cfg-issue" }, el("p", { text: tx(i.rule.why, lang) }), btn);
  }

  function viewIssues(): Kid[] {
    const list = derived.issues;
    if (!list.length) return [header(T.issuesNone), el("p", { class: "cfg-lead", text: T.issuesNone })];
    return [
      header(fill(T.issues, { n: list.length })),
      el("div", { class: "cfg-issue-list" },
        list.map((i) => {
          const b = BRICK_BY_ID.get(i.rule.brick)!;
          return el("div", { class: "cfg-issue-card" },
            el("button", { type: "button", class: "cfg-link", "data-key": `brick:${b.id}`, onclick: () => go({ kind: "brick", id: b.id }) },
              el("b", { text: tx(b.name, lang) }), " · ", T.levels[cfg.bricks[b.id].level]),
            issueLine(i),
          );
        }),
      ),
      el("p", { class: "cfg-help", text: T.prereqEffect }),
    ];
  }

  function viewHow(focus?: Ind): Kid[] {
    const d = derived;
    const sc = d.score;
    const tot = d.totals;
    const open = (k: Ind) => ((focus ?? "protection") === k ? true : undefined);
    const wsum = Object.values(sc.weights).reduce((a, b) => a + b, 0);
    const bars = (rows: { label: string; v: number; text: string; title?: string }[], max = 100) =>
      el("ul", { class: "cfg-bars" }, rows.map((r) => el("li", { title: r.title },
        el("span", { class: "cfg-bars-k", text: r.label }),
        el("span", { class: "cfg-bars-bar", style: `--v:${max ? r.v / max : 0}`, "aria-hidden": "true" }, el("i")),
        el("span", { class: "cfg-bars-v", text: r.text }),
      )));

    // Protection
    const parts = targetParts(cfg).filter((p) => p.value > 0);
    const catRows = CATEGORIES.filter((c) => catOn(cfg, c.id)).map((c) =>
      el("tr", {},
        el("th", { scope: "row", text: tx(c.name, lang) }),
        el("td", {}, meter(sc.byCategory[c.id])),
        el("td", { class: "num", text: String(sc.byCategory[c.id]) }),
        el("td", { class: "num cfg-muted", text: `${nf(lang).format((sc.weights[c.id] / wsum) * 100)}${lang === "fr" ? " %" : "%"}` }),
      ));
    const protection = el("details", { class: "cfg-details", open: open("protection"), "data-key": "how:protection" },
      el("summary", { text: `${T.indProtection} · ${sc.global}/100` }),
      el("p", { class: "cfg-help", text: T.howScoreText }),
      el("p", { class: "cfg-sub", text: T.howFns }),
      bars(FNS.map((f) => ({ label: T[`fn_${f}`], v: d.fns[f], text: String(d.fns[f]) }))),
      el("p", { class: "cfg-help", text: T.howFnsText }),
      el("p", { class: "cfg-sub", text: T.howByLayer }),
      el("table", { class: "cfg-table" }, el("tbody", {}, catRows)),
      el("p", { class: "cfg-help", text: T.howResilience }),
      el("p", { class: "cfg-sub", text: `${T.howTarget} · ${sc.target}` }),
      el("p", { class: "cfg-help", text: T.howTargetText }),
      el("ul", { class: "cfg-parts" }, parts.map((p) => el("li", {}, el("span", { text: T[`target_${p.label}` as keyof UiDict] as string }), el("b", { text: `+${p.value}` })))),
    );

    // Résistance
    const outcomeText = (run: Run) =>
      run.outcome === "blocked" ? fill(T.simBlocked, { n: run.results.length })
      : run.outcome === "contained" ? fill(T.simContained, { n: run.results.length })
      : T.simCompromised;
    const resistanceBox = el("details", { class: "cfg-details", open: open("resistance"), "data-key": "how:resistance" },
      el("summary", { text: `${T.indResistance} · ${d.res.blocked}/${d.res.total}${d.res.contained ? ` · ${fill(T.indResContained, { n: d.res.contained, s: d.res.contained > 1 ? "s" : "" })}` : ""}` }),
      el("p", { class: "cfg-help", text: T.howResText }),
      field(T.attacker, segmented(T.attacker, "attacker", ATTACKERS.map((a) => ({ id: a, name: cap(T[`attacker_${a}`]) })), attacker, setAttacker), T[`attackerHelp_${attacker}`]),
      el("ul", { class: "cfg-res-list" }, d.res.runs.map(({ id, run }) => {
        const sc0 = SCENARIOS.find((x) => x.id === id)!;
        return el("li", { "data-o": run.outcome },
          el("span", { class: "cfg-res-dot", "aria-hidden": "true" }),
          el("span", { class: "cfg-row-main" },
            el("span", { class: "cfg-row-title", text: tx(sc0.title, lang) }),
            el("span", { class: "cfg-row-sub", text: outcomeText(run) }),
          ),
          el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": `play:${id}`, text: T.howResPlay, onclick: () => playScenario(id) }),
        );
      })),
      el("p", { class: "cfg-help", text: fill(T.howResGoal, { g: d.res.goal, t: d.res.total }) }),
    );

    // Reprise
    const traceText = (t: (typeof d.rec.trace)[number]) =>
      t.key === "base" ? fill(T.recBase, { l: levelName(BRICK_BY_ID.get("backup")!, t.level), d: formatDays(t.days, lang) })
      : t.key === "identity" ? fill(T.recIdentity, { l: levelName(BRICK_BY_ID.get("idp")!, t.level), d: formatDays(t.days, lang) })
      : t.key === "crisis" ? fill(T.recCrisis, { l: levelName(BRICK_BY_ID.get("crisis")!, t.level), k: nf(lang, 2).format(RECOVERY_CRISIS[t.level]), d: formatDays(t.days, lang) })
      : t.key === "pra" ? fill(T.recPra, { l: levelName(BRICK_BY_ID.get("pra")!, t.level), k: nf(lang, 2).format(RECOVERY_PRA[t.level]), d: formatDays(t.days, lang) })
      : fill(T.recDr, { l: levelName(BRICK_BY_ID.get("drsite")!, t.level), d: formatDays(t.days, lang) });
    const recoveryBox = el("details", { class: "cfg-details", open: open("recovery"), "data-key": "how:recovery" },
      el("summary", { text: `${T.indRecovery} · ${formatDays(d.rec.days, lang)}` }),
      el("p", { class: "cfg-help", text: T.howRecText }),
      el("ol", { class: "cfg-trace" }, d.rec.trace.map((t) => el("li", { text: traceText(t) }))),
      el("p", { class: "cfg-help" }, el("b", { text: T.recRpoTitle }), " ", d.rec.rpo ? fill(T.recRpo, { d: formatDays(d.rec.rpo, lang) }) : T.recRpoNone),
      el("p", { class: "cfg-help", text: fill(T.howRecGoal, { v: formatDays([d.rec.goal, d.rec.goal], lang).replace("≈ ", "") }) }),
      cfg.bricks.drsite.level >= 2 && cfg.bricks.backup.level < 2 ? el("p", { class: "cfg-help", text: T.howRecDrNeedsBackup }) : null,
    );

    // Coût : barres triées (une barre par couche, lisible d'un coup d'œil).
    const costRows = CATEGORIES.map((c) => {
      const k = tot.byCategory[c.id];
      return { label: tx(c.name, lang), v: mid(k.annual), text: money(lang, mid(k.annual)), title: `${T.tools} ${money(lang, mid(k.tools))} · ${T.staff} ${money(lang, k.fte * cfg.assumptions.fteCost)}` };
    }).filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
    const num = (key: "fteCost" | "amortYears", label: string, min: number, max: number, stepV: number) => {
      const input = el("input", { type: "number", class: "cfg-num cfg-num--wide", min, max, step: stepV, "data-key": `as:${key}`, "aria-label": label }) as HTMLInputElement;
      input.value = String(cfg.assumptions[key]);
      input.addEventListener("change", () => {
        const v = Math.round(+input.value);
        if (!Number.isFinite(v) || v < min || v > max) { input.value = String(cfg.assumptions[key]); return; }
        const next = clone(cfg);
        next.assumptions[key] = v;
        commit(next, { pulseIds: [] });
      }, { signal });
      return el("label", { class: "cfg-field cfg-field--inline" }, el("span", { class: "cfg-field-label", text: label }), input);
    };
    const staff = tot.fte * cfg.assumptions.fteCost;
    const costBox = el("details", { class: "cfg-details", open: open("cost"), "data-key": "how:cost" },
      el("summary", { text: `${T.indCost} · ${fill(T.perYear, { v: moneyRange(lang, tot.annual) })}` }),
      el("p", { class: "cfg-help", text: T.howCostText }),
      bars(costRows, costRows[0]?.v ?? 0),
      el("dl", { class: "cfg-dl" },
        el("dt", { text: T.tools }), el("dd", { text: fill(T.perYear, { v: money(lang, mid(tot.tools)) }) }),
        el("dt", { text: T.staff }), el("dd", { text: `${fill(T.fteValue, { v: fteFmt(lang, tot.fte) })} · ${fill(T.perYear, { v: money(lang, staff) })}` }),
        el("dt", { text: T.perUser }), el("dd", { text: fill(T.perYear, { v: perUser(mid(tot.annual)) }) }),
        el("dt", { class: "is-total", text: T.annual }), el("dd", { class: "is-total", text: fill(T.perYear, { v: moneyRange(lang, tot.annual) }) }),
      ),
      el("p", { class: "cfg-sub", text: T.assumptions }),
      el("div", { class: "cfg-form" },
        num("fteCost", T.fteCost, 20000, 300000, 1000),
        num("amortYears", T.amortYears, 1, 10, 1),
        same(cfg.assumptions, DEFAULT_ASSUMPTIONS) ? null : el("button", {
          type: "button", class: "cfg-link", "data-key": "as:reset", text: T.resetAssumptions,
          onclick: () => { const next = clone(cfg); next.assumptions = { ...DEFAULT_ASSUMPTIONS }; commit(next, { pulseIds: [] }); },
        }),
      ),
    );

    return [header(T.howTitle), protection, resistanceBox, recoveryBox, costBox];
  }
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

  function setAttacker(a: Attacker) {
    if (a === attacker) return;
    attacker = a;
    store.set(KEY_ATTACKER, a);
    derived = derive(cfg);
    if (ref) ref.d = derive(ref.cfg);
    paintHud(derived, { animate: true });
    renderPanel("none");
  }

  /** Lance un scénario dans le mode Simuler (depuis le détail de la résistance). */
  function playScenario(id: string) {
    setMode("simulate");
    go({ kind: "run", id });
    startRun(id);
  }

  function viewSaved(): Kid[] {
    const list = store.get<Saved[]>(KEY_SAVED) ?? [];
    const name = el("input", { type: "text", class: "cfg-text", placeholder: T.savePlaceholder, maxlength: 60, "data-key": "save-name", "aria-label": T.saveName }) as HTMLInputElement;
    const form = el("form", { class: "cfg-save" }, name, el("button", { type: "submit", class: "cfg-btn", text: T.save }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = name.value.trim() || `${T.presetCustom} ${list.length + 1}`;
      store.set(KEY_SAVED, [{ name: n, date: new Date().toISOString(), cfg }, ...list].slice(0, 30));
      renderPanel("none");
    }, { signal });
    const items = list.map((s, idx) =>
      el("li", { class: "cfg-saved-item" },
        el("span", { class: "cfg-row-main" },
          el("span", { class: "cfg-row-title", text: s.name }),
          el("span", { class: "cfg-row-sub", text: new Date(s.date).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { dateStyle: "medium" }) }),
        ),
        el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": `cmp:${idx}`, text: T.compare, onclick: () => go({ kind: "compare", idx }) }),
        el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": `load:${idx}`, text: T.load, onclick: () => {
          const c = normalize(s.cfg);
          if (c) commit(c, { message: T.restored });
        } }),
        el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": `del:${idx}`, text: T.remove, onclick: () => {
          store.set(KEY_SAVED, list.filter((_, i) => i !== idx));
          renderPanel("none");
        } }),
      ),
    );
    const shareOut = el("p", { class: "cfg-help", "aria-live": "polite" });
    const shareBtn = el("button", { type: "button", class: "cfg-btn", "data-key": "share", text: T.shareLink });
    shareBtn.addEventListener("click", async () => {
      const url = `${location.origin}${location.pathname}#${encodeConfig(cfg)}`;
      try {
        await navigator.clipboard.writeText(url);
        shareOut.textContent = T.shareCopied;
      } catch {
        // Presse-papiers refusé : le lien reste à copier à la main.
        const input = el("input", { type: "text", class: "cfg-text", readonly: true, value: url, "aria-label": T.shareLink }) as HTMLInputElement;
        shareOut.replaceChildren(input);
        input.select();
      }
    }, { signal });
    return [
      header(T.saved),
      el("div", { class: "cfg-actions" },
        shareBtn,
        el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": "print", text: T.exportPdf, onclick: printReport }),
      ),
      shareOut,
      el("p", { class: "cfg-help", text: T.shareHelp }),
      el("p", { class: "cfg-field-label", text: T.saveCurrent }),
      form,
      list.length ? el("ul", { class: "cfg-saved" }, items) : el("p", { class: "cfg-help", text: T.noSaved }),
      el("p", { class: "cfg-help", text: T.savedLocal }),
    ];
  }

  // ---------------------------------------------------------------- comparaison

  function viewCompare(idx: number): Kid[] {
    const list = store.get<Saved[]>(KEY_SAVED) ?? [];
    const s = list[idx];
    const other = s ? normalize(s.cfg) : null;
    if (!s || !other) return [header(T.compare), el("p", { class: "cfg-help", text: T.noSaved })];
    const a = derive(other, true);
    const b = derived;
    const row = (label: string, va: string, vb: string, delta: number, betterUp: boolean, fmt: string) =>
      el("tr", {},
        el("th", { scope: "row", text: label }),
        el("td", { text: va }),
        el("td", { text: vb }),
        el("td", { class: "cfg-cmp-d", "data-dir": Math.abs(delta) < 1e-6 ? "same" : (delta > 0) === betterUp ? "good" : "bad", text: Math.abs(delta) < 1e-6 ? "=" : fmt }),
      );
    const dScore = b.score.global - a.score.global;
    const dBlk = b.res.blocked - a.res.blocked;
    const dDays = formatDays(a.rec.days, lang) === formatDays(b.rec.days, lang) ? 0 : b.rec.days[1] - a.rec.days[1];
    const dCost = mid(b.totals.annual) - mid(a.totals.annual);
    const table = el("table", { class: "cfg-cmp" },
      el("thead", {}, el("tr", {}, el("th", {}), el("th", { scope: "col", text: s.name }), el("th", { scope: "col", text: T.cmpCurrent }), el("th", { scope: "col", text: "Δ" }))),
      el("tbody", {},
        row(T.indProtection, `${Math.round(a.score.global)}`, `${Math.round(b.score.global)}`, dScore, true, `${dScore > 0 ? "+" : "−"}${Math.abs(Math.round(dScore))}`),
        row(T.indResistance, `${a.res.blocked}/${a.res.total}`, `${b.res.blocked}/${b.res.total}`, dBlk, true, `${dBlk > 0 ? "+" : "−"}${Math.abs(dBlk)}`),
        row(T.indRecovery, formatDays(a.rec.days, lang), formatDays(b.rec.days, lang), dDays, false, dDays < 0 ? T.cmpFaster : T.cmpSlower),
        row(T.indCost, money(lang, mid(a.totals.annual)), money(lang, mid(b.totals.annual)), dCost, false, `${dCost > 0 ? "+" : "−"}${money(lang, Math.abs(dCost))}`),
      ),
    );
    const diffs = BRICKS.filter((x) => other.bricks[x.id].level !== cfg.bricks[x.id].level).map((x) => {
      const from = other.bricks[x.id].level;
      const to = cfg.bricks[x.id].level;
      return el("li", { class: "cfg-cmp-item", "data-dir": to > from ? "up" : "down" },
        el("span", { class: "cfg-row-title", text: tx(x.short, lang) }),
        el("span", { class: "cfg-row-sub", text: `${levelName(x, from)} → ${levelName(x, to)}` }),
      );
    });
    return [
      header(fill(T.cmpTitle, { n: s.name })),
      el("p", { class: "cfg-lead", text: T.cmpLead }),
      table,
      el("p", { class: "cfg-field-label", text: fill(T.cmpDiffs, { n: diffs.length }) }),
      diffs.length ? el("ul", { class: "cfg-cmp-list" }, diffs) : el("p", { class: "cfg-help", text: T.cmpSame }),
      el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": "cmp:load", text: fill(T.cmpLoad, { n: s.name }), onclick: () => commit(other, { message: T.restored }) }),
    ];
  }

  // ---------------------------------------------------------------- feuille de route

  let roadCache: { key: string; steps: RoadStep[] } | null = null;
  function road(): RoadStep[] {
    const key = JSON.stringify([cfg, attacker]);
    if (roadCache?.key !== key) roadCache = { key, steps: roadmap(cfg, attacker, derived.score.target) };
    return roadCache.steps;
  }
  /** Configuration obtenue en appliquant les étapes jusqu'à `n` (exclu). */
  function roadConfig(steps: RoadStep[], n: number): Config {
    const next = clone(cfg);
    for (const s of steps.slice(0, n)) {
      next.bricks[s.brick] = { ...next.bricks[s.brick], level: s.to };
      for (const w of s.with) next.bricks[w.brick] = { ...next.bricks[w.brick], level: Math.max(next.bricks[w.brick].level, w.to) as Level };
    }
    return next;
  }
  function roadSub(): string {
    const steps = road();
    if (!steps.length) return T.roadmapNone;
    const cost = steps.reduce((t, s) => t + s.dAnnual, 0);
    return fill(T.roadmapSub, { n: steps.length, c: money(lang, cost) });
  }

  function viewRoadmap(): Kid[] {
    const steps = road();
    if (!steps.length) return [header(T.roadmap), el("p", { class: "cfg-lead", text: T.roadmapNone })];
    const phases = ([1, 2, 3] as const).map((ph) => {
      const idxs = steps.map((s, i) => (s.phase === ph ? i : -1)).filter((i) => i >= 0);
      if (!idxs.length) return null;
      const last = idxs[idxs.length - 1] + 1;
      const items = idxs.map((i) => {
        const s = steps[i];
        const b = BRICK_BY_ID.get(s.brick)!;
        const effects = [
          s.dScore >= 0.5 ? fill(T.roadPts, { n: Math.round(s.dScore) }) : null,
          s.dBlocked > 0 ? fill(T.roadBlocked, { n: s.dBlocked }) : null,
          `${s.dAnnual >= 0 ? "+" : "−"}${money(lang, Math.abs(s.dAnnual))}${T.perYearShort}`,
        ].filter(Boolean).join(" · ");
        const li = el("li", { class: "cfg-road-step", "data-key": `road:${i}` },
          el("span", { class: "cfg-road-n", text: String(i + 1) }),
          el("span", { class: "cfg-row-main" },
            el("span", { class: "cfg-row-title", text: `${tx(b.short, lang)} : ${levelName(b, s.from)} → ${levelName(b, s.to)}` }),
            el("span", { class: "cfg-row-sub", text: effects }),
            s.with.length ? el("span", { class: "cfg-row-desc", text: fill(T.roadWith, { l: s.with.map((w) => `${tx(BRICK_BY_ID.get(w.brick)!.short, lang)} ${T.levels[w.to].toLowerCase()}`).join(", ") }) }) : null,
          ),
        );
        li.addEventListener("pointerenter", () => preview(roadConfig(steps, i + 1), s.brick), { signal });
        li.addEventListener("pointerleave", () => preview(null), { signal });
        return li;
      });
      const apply = el("button", { type: "button", class: "cfg-fix cfg-fix--accent", "data-key": `road:apply:${ph}`, text: T.roadApply });
      apply.addEventListener("click", () => {
        const next = roadConfig(steps, last);
        commit(next, { pulseIds: changedIds(cfg, next), message: fill(T.roadDone, { p: T[`roadPhase${ph}`] }) });
      }, { signal });
      return el("section", { class: "cfg-road-phase", "data-phase": String(ph) },
        el("h3", { class: "cfg-road-title" }, T[`roadPhase${ph}`], el("span", { class: "cfg-road-when", text: T[`roadWhen${ph}`] })),
        el("ol", { class: "cfg-road" }, items),
        apply,
      );
    });
    const end = derive(roadConfig(steps, steps.length), true);
    return [
      header(T.roadmap),
      el("p", { class: "cfg-lead", text: T.roadmapLead }),
      ...phases,
      el("p", { class: "cfg-help", text: fill(T.roadEnd, {
        s: Math.round(end.score.global), t: Math.round(end.score.target),
        r: `${end.res.blocked}/${end.res.total}`, d: formatDays(end.rec.days, lang), c: money(lang, mid(end.totals.annual)),
      }) }),
      el("p", { class: "cfg-note", text: T.roadmapNote }),
    ];
  }

  // ---------------------------------------------------------------- export PDF (impression)

  function printReport() {
    document.querySelector(".cfg-report")?.remove();
    const d = derived;
    const sector = SECTORS.find((s) => s.id === cfg.risk.sector)!;
    const grade = (g: string) => tx(GRADES.find((x) => x.id === g)!.name, lang).toLowerCase();
    const nis2 = tx(NIS2.find((x) => x.id === cfg.risk.nis2)!.name, lang);
    const kpi = (label: string, value: string, sub: string) => el("div", { class: "cfg-rep-kpi" }, el("p", { class: "cfg-rep-label", text: label }), el("p", { class: "cfg-rep-value", text: value }), el("p", { class: "cfg-rep-sub", text: sub }));
    const layers = CATEGORIES.filter((c) => catOn(cfg, c.id)).map((c) =>
      el("tr", {},
        el("th", { scope: "row" }, tx(c.name, lang), el("span", { class: "cfg-rep-sub", text: ` ${Math.round(d.score.byCategory[c.id])}/100` })),
        el("td", { text: bricksOf(c.id).map((b) => `${tx(b.short, lang)} : ${levelName(b, cfg.bricks[b.id].level)}`).join(" · ") }),
      ));
    const scenarios = d.res.runs.map((r) => el("li", {}, el("b", { text: `${tx(SCENARIOS.find((s) => s.id === r.id)!.title, lang)} : ` }), T[`outcome_${r.run.outcome}`]));
    const steps = road();
    const rep = el("section", { class: "cfg-report", "aria-hidden": "true" },
      el("header", {},
        el("p", { class: "cfg-rep-label", text: "audit-hq.dev" }),
        el("h1", { text: T.repTitle }),
        el("p", { class: "cfg-rep-sub", text: `${new Date().toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { dateStyle: "long" })} · ${fill(T.repProfile, {
          u: nf(lang).format(cfg.users), s: cfg.sites, sec: tx(sector.name, lang), n: nis2, c: grade(cfg.risk.cloud),
        })}${cfg.risk.ot ? ` · ${T.otLabel}` : ""}${cfg.risk.outsourced ? ` · ${T.outsourcedLabel}` : ""}` }),
      ),
      el("div", { class: "cfg-rep-kpis" },
        kpi(T.indProtection, `${Math.round(d.score.global)}/100`, fill(T.repTarget, { t: Math.round(d.score.target) })),
        kpi(T.indResistance, `${d.res.blocked}/${d.res.total}`, fill(T.indResContained, { n: d.res.contained, s: d.res.contained > 1 ? "s" : "" })),
        kpi(T.indRecovery, formatDays(d.rec.days, lang), d.rec.rpo ? fill(T.recRpo, { d: formatDays(d.rec.rpo, lang) }) : T.recRpoNone),
        kpi(T.indCost, `${money(lang, mid(d.totals.annual))}${T.perYearShort}`, `${nf(lang).format(Math.round(d.totals.fte * 10) / 10)} ${T.fteShort}`),
      ),
      el("h2", { text: T.repLayers }),
      el("table", {}, el("tbody", {}, layers)),
      el("h2", { text: fill(T.repScenarios, { a: T[`attacker_${attacker}`] }) }),
      el("ul", {}, scenarios),
      el("h2", { text: T.frameworks }),
      el("ul", {}, FRAMEWORKS.map((f) => { const c = coverage(cfg, f); return el("li", {}, el("b", { text: `${tx(f.name, lang)} : ` }), `${c.met}/${c.total} ${T.reqCovered}`); })),
      steps.length ? el("h2", { text: T.roadmap }) : null,
      steps.length ? el("ol", {}, steps.map((s) => { const b = BRICK_BY_ID.get(s.brick)!; return el("li", { text: `${tx(b.short, lang)} : ${levelName(b, s.from)} → ${levelName(b, s.to)} (${T[`roadPhase${s.phase}`]})` }); })) : null,
      el("p", { class: "cfg-rep-note", text: T.repNote }),
      el("p", { class: "cfg-rep-note", text: `${location.origin}${location.pathname}#${encodeConfig(cfg)}` }),
    );
    document.body.append(rep);
    const done = () => rep.remove();
    window.addEventListener("afterprint", done, { once: true });
    window.print();
  }

  // ---------------------------------------------------------------- mode Analyser

  const KEY_BUDGET = "cfg:budget:v1";
  let budget: number | null = ((v) => (typeof v === "number" && v > 0 ? v : null))(store.get<number>(KEY_BUDGET));
  let frameworkId = FRAMEWORKS[0].id;

  /** Met en avant des briques sur le schéma (survol d'une exigence). */
  function hint(ids: string[] | null) {
    for (const [id, n] of nodes) n.classList.toggle("is-hint", !!ids?.includes(id));
    topology.hint(ids);
  }

  function viewAnalyze(): Kid[] {
    const covers = FRAMEWORKS.map((f) => `${tx(f.name, lang)} ${coverage(cfg, f).met}/${coverage(cfg, f).total}`).join(" · ");
    const annual = mid(derived.totals.annual);
    const budgetSub = budget === null ? T.budgetNone
      : annual <= budget ? fill(T.budgetWithin, { b: money(lang, budget), m: money(lang, budget - annual) })
      : fill(T.budgetOver, { b: money(lang, budget), m: money(lang, annual - budget) });
    const row = (key: string, title: string, sub: string, desc: string, onclick: () => void) =>
      el("button", { type: "button", class: "cfg-row cfg-row--tall", "data-key": key, onclick },
        el("span", { class: "cfg-row-main" },
          el("span", { class: "cfg-row-title", text: title }),
          el("span", { class: "cfg-row-desc", text: desc }),
          el("span", { class: "cfg-row-sub", text: sub }),
        ),
        svgIcon(ICON_NEXT),
      );
    return [
      header(T.analyzeTitle, undefined, false),
      el("p", { class: "cfg-lead", text: T.analyzeLead }),
      el("div", { class: "cfg-list" },
        row("view:frameworks", T.frameworks, covers, T.frameworksDesc, () => go({ kind: "frameworks" })),
        row("view:budget", T.budget, budgetSub, T.budgetDesc, () => go({ kind: "budget" })),
        row("view:roadmap", T.roadmap, roadSub(), T.roadmapDesc, () => go({ kind: "roadmap" })),
      ),
    ];
  }

  function viewFrameworks(): Kid[] {
    const f = FRAMEWORKS.find((x) => x.id === frameworkId)!;
    const cov = coverage(cfg, f);
    const items = f.items.map((r) => {
      const st = reqStatus(cfg, r);
      const chips = (r.needs ?? []).map((n) => {
        const ok = cfg.bricks[n.brick].level >= n.min;
        return el("span", { class: "cfg-need", "data-ok": String(ok) },
          `${tx(BRICK_BY_ID.get(n.brick)!.short, lang)} ≥ ${T.levels[n.min].toLowerCase()}`);
      });
      let action: HTMLElement | null = null;
      if (st === "partial" || st === "missing") {
        const next = satisfy(cfg, r);
        const dCost = mid(computeTotals(next).annual) - mid(derived.totals.annual);
        action = el("button", { type: "button", class: "cfg-fix cfg-fix--accent", "data-key": `req:${f.id}:${r.id}`,
          text: fill(T.reqFix, { c: `${dCost >= 0 ? "+" : "−"}${money(lang, Math.abs(dCost))}` }) });
        const changed = BRICKS.filter((b) => next.bricks[b.id].level !== cfg.bricks[b.id].level).map((b) => b.id);
        action.addEventListener("click", () => { hint(null); commit(next, { pulseIds: changed, message: fill(T.reqDone, { r: tx(r.title, lang) }) }); }, { signal });
        action.addEventListener("pointerenter", () => preview(next, changed[0]), { signal });
        action.addEventListener("pointerleave", () => preview(null), { signal });
      }
      const li = el("li", { class: "cfg-req", "data-status": st },
        el("span", { class: "cfg-req-dot", "aria-hidden": "true" }),
        el("div", { class: "cfg-req-body" },
          el("p", { class: "cfg-req-title" }, el("span", { class: "cfg-req-ref", text: r.ref }), tx(r.title, lang)),
          st === "org" ? el("p", { class: "cfg-help", text: T.reqOrg }) : el("p", { class: "cfg-needs" }, chips),
          r.why ? el("p", { class: "cfg-req-why", text: tx(r.why, lang) }) : null,
          action,
        ),
      );
      if (r.needs) {
        li.addEventListener("pointerenter", () => hint(r.needs!.map((n) => n.brick)), { signal });
        li.addEventListener("pointerleave", () => hint(null), { signal });
      }
      return { li, st, group: r.group };
    });
    // Référentiel à chapitres : un bloc repliable par chapitre, ouvert s'il reste des mesures à couvrir.
    const list = f.groups
      ? el("div", { class: "cfg-chapters" }, f.groups.map((g) => {
          const mine = items.filter((x) => x.group === g.id);
          const tech = mine.filter((x) => x.st !== "org");
          const met = tech.filter((x) => x.st === "met").length;
          const done = met === tech.length;
          return el("details", { class: "cfg-chapter", "data-done": String(done), open: done ? undefined : true, "data-key": `ch:${f.id}:${g.id}` },
            el("summary", {},
              el("span", { class: "cfg-req-ref", text: g.id }),
              el("span", { class: "cfg-chapter-title", text: tx(g.title, lang) }),
              el("span", { class: "cfg-chapter-count", text: tech.length ? `${met}/${tech.length}` : "—" }),
            ),
            el("ul", { class: "cfg-reqs" }, mine.map((x) => x.li)),
          );
        }))
      : el("ul", { class: "cfg-reqs" }, items.map((x) => x.li));
    return [
      header(T.frameworks),
      segmented(T.frameworks, "fw", FRAMEWORKS.map((x) => ({ id: x.id, name: tx(x.name, lang) })), frameworkId, (v) => { frameworkId = v; renderPanel("none"); }),
      el("div", { class: "cfg-cover" },
        el("p", {}, el("b", { text: `${cov.met}/${cov.total}` }), ` ${T.reqCovered}`),
        el("span", { class: "cfg-cover-bar", style: `--v:${cov.total ? cov.met / cov.total : 0}`, "aria-hidden": "true" }, el("i")),
      ),
      list,
      el("p", { class: "cfg-help" }, tx(f.source, lang), " ", el("a", { href: f.url, target: "_blank", rel: "noopener", text: T.reqSource })),
      el("p", { class: "cfg-note", text: T.reqDisclaimer }),
    ];
  }

  function setBudget(v: number | null) {
    budget = v;
    store.set(KEY_BUDGET, v);
    paintHud(derived);
  }

  function viewBudget(): Kid[] {
    const annual = mid(derived.totals.annual);
    const input = el("input", { type: "number", class: "cfg-num cfg-num--wide", min: 1, step: 5, inputmode: "numeric", "data-key": "budget", "aria-label": T.budgetLabel, placeholder: String(Math.round(annual / 1000)) }) as HTMLInputElement;
    if (budget !== null) input.value = String(Math.round(budget / 1000));
    input.addEventListener("change", () => {
      const v = Math.round(+input.value);
      setBudget(Number.isFinite(v) && v > 0 ? v * 1000 : null);
      renderPanel("none");
    }, { signal });
    const parts: Kid[] = [
      header(T.budget),
      el("p", { class: "cfg-lead", text: T.budgetLead }),
      el("label", { class: "cfg-field cfg-field--inline" }, el("span", { class: "cfg-field-label", text: T.budgetLabel }), el("span", { class: "cfg-budget-in" }, input, el("span", { text: "k€" }))),
    ];
    if (budget === null) {
      parts.push(el("p", { class: "cfg-help", text: fill(T.budgetCurrent, { v: money(lang, annual) }) }));
      return parts;
    }
    const over = annual > budget;
    parts.push(el("p", { class: `cfg-budget-state ${over ? "is-over" : "is-ok"}`, text: over ? fill(T.budgetOver, { b: money(lang, budget), m: money(lang, annual - budget) }) : fill(T.budgetWithin, { b: money(lang, budget), m: money(lang, budget - annual) }) }));

    const plan = optimize(cfg, budget, attacker);
    if (!plan.changes.length) {
      parts.push(el("p", { class: "cfg-help", text: T.budgetOptimal }));
    } else {
      const d = derive(plan.next, true);
      const g = gap(derived, d);
      const apply = el("button", { type: "button", class: "cfg-btn", "data-key": "budget:apply", text: T.budgetApply });
      apply.addEventListener("click", () => { preview(null); commit(plan.next, { pulseIds: plan.changes.map((c) => c.brick), message: T.budgetApplied }); }, { signal });
      apply.addEventListener("pointerenter", () => preview(plan.next), { signal });
      apply.addEventListener("pointerleave", () => preview(null), { signal });
      parts.push(el("section", { class: "cfg-plan" },
        el("p", { class: "cfg-sub", text: over ? T.budgetPlanCut : T.budgetPlanAdd }),
        el("ul", { class: "cfg-plan-list" }, plan.changes.map((c) => el("li", { "data-dir": c.to > c.from ? "up" : "down" },
          el("span", { text: tx(BRICK_BY_ID.get(c.brick)!.short, lang) }),
          el("span", { class: "cfg-plan-lv", text: `${T.levels[c.from]} → ${T.levels[c.to]}` }),
        ))),
        el("p", { class: "cfg-plan-gain" },
          INDS.map((k) => g[k] ? el("span", { "data-dir": g[k]!.dir }, `${T[`ind${cap(k)}` as "indCost"]} ${g[k]!.text}`) : null)),
        apply,
      ));
    }
    parts.push(el("button", { type: "button", class: "cfg-link", "data-key": "budget:clear", text: T.budgetClear, onclick: () => { setBudget(null); renderPanel("none"); } }));
    parts.push(el("p", { class: "cfg-note", text: T.budgetNote }));
    return parts;
  }

  // ---------------------------------------------------------------- mode Simuler

  type Mode = "configure" | "analyze" | "simulate";
  let mode: Mode = "configure";
  root.dataset.mode = mode;
  let paneBeforeSim: typeof pane = pane;
  const modeBtns = root.querySelectorAll<HTMLButtonElement>("[data-mode]");
  modeBtns.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));

  function setMode(next: Mode) {
    if (next === mode) return;
    mode = next;
    root.dataset.mode = mode;
    modeBtns.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
    viewStack.length = 0;
    hint(null);
    if (mode === "simulate") {
      paneBeforeSim = pane;
      setPane("network", true, false);
      topology.setSim(true);
      view = { kind: "sim" };
    } else {
      if (topology.element.hasAttribute("data-sim")) {
        stopRun();
        topology.setSim(false);
        setPane(paneBeforeSim, true, false);
      }
      view = mode === "analyze" ? { kind: "analyze" } : { kind: "home" };
    }
    renderPanel("forward");
    paintCanvas(cfg);
  }
  modeBtns.forEach((b) => b.addEventListener("click", () => {
    if (b.getAttribute("aria-disabled") === "true") return;
    setMode(b.dataset.mode as Mode);
  }, { signal }));

  const STEP_MS = 1800;
  const KEY_SPEED = "cfg:speed:v1";
  const SPEEDS = [1, 2, 4] as const;
  let speed: (typeof SPEEDS)[number] = ((v) => (SPEEDS.includes(v as 1) ? (v as 1) : 1))(store.get<number>(KEY_SPEED));
  let runState: { sc: Scenario; run: Run; shown: number; playing: boolean; timer: number } | null = null;

  /** Nœuds où se joue un scénario : affichés pendant la simulation, même absents (en pointillé). */
  const scenarioNodes = (sc: Scenario) => new Set(sc.steps.flatMap((s) => (s.alt ? [s.at, s.alt.at] : [s.at])));

  function startRun(id: string) {
    const sc = SCENARIOS.find((x) => x.id === id)!;
    stopRun();
    runState = { sc, run: evaluate(cfg, sc, attacker), shown: 0, playing: true, timer: 0 };
    topology.setForced(scenarioNodes(sc));
    paintCanvas(cfg);
    topology.attack({ trail: [], marks: {} });
    schedule(motion ? 650 : 0);
  }
  function stopRun() {
    if (runState) clearTimeout(runState.timer);
    const had = !!runState;
    runState = null;
    topology.attack(null);
    if (had) { topology.setForced(null); paintCanvas(cfg); }
  }
  /** Quitter la vue d'une simulation l'arrête et efface l'attaque du schéma. */
  function syncRun() {
    if (view.kind !== "run" && runState) stopRun();
  }
  signal.addEventListener("abort", () => runState && clearTimeout(runState.timer));

  function schedule(ms: number) {
    if (!runState) return;
    clearTimeout(runState.timer);
    runState.timer = window.setTimeout(step, ms);
  }
  function step() {
    const r = runState;
    if (!r || r.shown >= r.run.results.length) return;
    r.shown++;
    paintAttack();
    const done = r.shown >= r.run.results.length;
    if (done) r.playing = false;
    renderPanel("none");
    // Suivre la progression : dernière étape, puis verdict.
    panel.querySelector(done ? ".cfg-verdict" : "[data-new]")?.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "auto" });
    if (done) say(verdictTitle(r));
    else if (r.playing) schedule(STEP_MS / speed);
  }
  function togglePlay() {
    const r = runState;
    if (!r) return;
    if (r.shown >= r.run.results.length) return startRun(r.sc.id);
    r.playing = !r.playing;
    if (r.playing) schedule(250); else clearTimeout(r.timer);
    renderPanel("none");
  }
  function nextStep() {
    const r = runState;
    if (!r) return;
    r.playing = false;
    clearTimeout(r.timer);
    step();
    renderPanel("none");
  }
  function setSpeed(v: (typeof SPEEDS)[number]) {
    speed = v;
    store.set(KEY_SPEED, v);
    if (runState?.playing) schedule(STEP_MS / speed);
  }

  const MARK: Record<StepResult["status"], AttackMark> = { passed: "hit", detected: "detected", blocked: "blocked", contained: "contained" };
  /** Trajet de l'attaquant jusqu'à l'étape `upTo` (exclue) ; `focus` : nœud mis en avant. */
  function attackState(r: NonNullable<typeof runState>, upTo: number, focus?: string) {
    const trail: { from: string; to: string; failed?: boolean }[] = [];
    const marks: Record<string, AttackMark> = {};
    let at = "attacker";
    let last = "attacker";
    for (const res of r.run.results.slice(0, upTo)) {
      if (res.pivot) {
        // Tentative arrêtée : trait gris, l'attaquant repart d'où il était.
        if (res.step.at !== at) trail.push({ from: at, to: res.step.at, failed: true });
        marks[res.step.at] = "blocked";
        last = res.step.at;
        continue;
      }
      if (res.step.at !== at) trail.push({ from: at, to: res.step.at });
      at = res.step.at;
      last = at;
      marks[at] = MARK[res.status];
    }
    return { trail, marks, current: focus ?? (upTo ? last : undefined) };
  }
  function paintAttack(focus?: string) {
    const r = runState!;
    topology.attack(attackState(r, r.shown, focus), motion && !focus);
    // Téléphone : le schéma est trop petit pour suivre l'attaque en entier ; on suit l'étape en cours.
    if (phone.matches && panZoom) {
      const cur = topology.element.querySelector("[data-atk-current]");
      if (cur) setTimeout(() => { if (!signal.aborted) panZoom!.focusOn(cur, 1.8); }, motion ? 650 : 0);
    }
  }

  function verdictTitle(r: NonNullable<typeof runState>): string {
    const n = r.run.results.length;
    if (r.run.outcome === "blocked") return fill(T.simBlocked, { n });
    if (r.run.outcome === "contained") return fill(T.simContained, { n });
    return T.simCompromised;
  }

  function viewSim(): Kid[] {
    const outcome = (id: string) => derived.res.runs.find((x) => x.id === id)!.run.outcome;
    return [
      header(T.simTitle, undefined, false),
      el("p", { class: "cfg-lead", text: T.simLead }),
      field(T.attacker, segmented(T.attacker, "attacker", ATTACKERS.map((a) => ({ id: a, name: cap(T[`attacker_${a}`]) })), attacker, setAttacker), T[`attackerHelp_${attacker}`]),
      el("div", { class: "cfg-list" },
        scenariosFor(cfg).map((sc) => el("button", {
          type: "button", class: "cfg-row cfg-row--tall", "data-key": `run:${sc.id}`,
          onclick: () => { go({ kind: "run", id: sc.id }); startRun(sc.id); },
        },
          el("span", { class: "cfg-res-dot", "data-o": outcome(sc.id), title: T[`outcome_${outcome(sc.id)}`] }),
          el("span", { class: "cfg-row-main" },
            el("span", { class: "cfg-row-title", text: tx(sc.title, lang) }),
            el("span", { class: "cfg-row-desc", text: tx(sc.summary, lang) }),
            el("span", { class: "cfg-row-sub", text: `${fill(T.simSteps, { n: sc.steps.length })} · ${T[`outcome_${outcome(sc.id)}`]}` }),
          ),
          svgIcon(ICON_NEXT),
        )),
      ),
      el("p", { class: "cfg-help", text: T.simNote }),
    ];
  }

  function viewRun(id: string): Kid[] {
    const sc = SCENARIOS.find((x) => x.id === id)!;
    const r = runState && runState.sc.id === id ? runState : null;
    const shown = r ? r.run.results.slice(0, r.shown) : [];
    const done = !!r && r.shown >= r.run.results.length;

    const controls = el("div", { class: "cfg-sim-controls" },
      el("button", { type: "button", class: "cfg-btn", "data-key": "sim:play", onclick: togglePlay,
        text: done ? T.simReplay : r?.playing ? T.simPause : T.simPlay }),
      el("button", { type: "button", class: "cfg-btn cfg-btn--ghost", "data-key": "sim:next", onclick: nextStep,
        disabled: !r || done ? true : undefined, text: T.simNext }),
      el("span", { class: "cfg-hud-spacer" }),
      segmented(T.simSpeed, "speed", SPEEDS.map((v) => ({ id: String(v) as "1", name: `×${v}` })), String(speed) as "1", (v) => setSpeed(+v as 1)),
    );

    /** Règle lisible : une pastille par brique exigée, verte si elle est en place. */
    const rule = (d: Defense) => el("span", { class: "cfg-needs" }, d.all.map((x) =>
      el("span", { class: "cfg-need", "data-ok": String(cfg.bricks[x.brick].level >= x.min) },
        `${tx(BRICK_BY_ID.get(x.brick)!.short, lang)} ≥ ${T.levels[x.min].toLowerCase()}`)));
    /** Défense la plus proche d'être en place (le moins de briques manquantes). */
    const nearest = (defs: readonly Defense[] | undefined, kind: "block" | "detect") => {
      const list = (defs ?? []).map((d) => adjust(d, kind, attacker));
      const missing = (d: Defense) => d.all.filter((x) => cfg.bricks[x.brick].level < x.min).length;
      return list.sort((a, b) => missing(a) - missing(b))[0];
    };
    const techs = (sid: string) => (TECHNIQUES[`${sc.id}:${sid}`] ?? []).map((t) =>
      el("a", { class: "cfg-ttp", href: techniqueUrl(t), target: "_blank", rel: "noopener", title: `MITRE ATT&CK · ${TECHNIQUE_NAMES[t] ?? t}`, text: t }));

    let n = 0;
    const items = shown.map((res, i) => {
      const status = res.status;
      const why = res.defense ? tx(res.defense.why, lang) : "";
      const num = res.alt ? "↳" : `${++n}.`;
      const block = status === "passed" || status === "detected" ? nearest(res.step.blockers, "block") : undefined;
      const detect = status === "passed" ? nearest(res.step.detectors, "detect") : undefined;
      const rules = status === "blocked" && res.defense ? el("p", { class: "cfg-tl-rule" }, el("span", { text: T.simRuleMet }), rule(res.defense))
        : status === "detected" && res.defense ? el("p", { class: "cfg-tl-rule" }, el("span", { text: T.simRuleDetect }), rule(res.defense))
        : null;
      const needed = [
        block ? el("p", { class: "cfg-tl-rule" }, el("span", { text: T.simRuleBlock }), rule(block)) : null,
        detect ? el("p", { class: "cfg-tl-rule" }, el("span", { text: T.simRuleDetectNeed }), rule(detect)) : null,
        status === "passed" && !block && !detect ? el("p", { class: "cfg-tl-rule cfg-muted", text: T.simRuleNone }) : null,
      ];
      const line =
        status === "blocked" ? el("p", { class: "cfg-tl-res is-good" }, el("b", { text: T.simStatusBlocked }), " ", why, res.pivot ? el("span", { class: "cfg-tl-pivot", text: ` ${T.simPivot}` }) : null)
        : status === "contained" ? el("p", { class: "cfg-tl-res is-good" }, el("b", { text: T.simStatusContained }), " ",
            fill(T.simContainedWhy, { d: (r!.run.detectedAt + 1), soc: T.levels[cfg.bricks.soc.level] }))
        : status === "detected" ? el("p", { class: "cfg-tl-res is-warn" }, el("b", { text: T.simStatusDetected }), " ", why,
            cfg.bricks.soc.level === 0 ? el("span", { class: "cfg-muted", text: ` ${T.simNoSoc}` }) : null)
        : null;
      return el("li", { class: "cfg-tl-item", "data-status": status, "data-alt": res.alt ? "" : undefined, "data-new": i === shown.length - 1 ? "" : undefined },
        el("span", { class: "cfg-tl-dot", "aria-hidden": "true" }),
        el("div", {},
          el("p", { class: "cfg-tl-title" }, `${num} ${tx(res.step.title, lang)}`, techs(res.step.id)),
          status === "blocked" || status === "contained" ? null : el("p", { class: "cfg-tl-text", text: tx(res.step.passed, lang) }),
          line,
          rules,
          needed,
        ),
      );
    });

    return [
      header(tx(sc.title, lang), `${T.simEyebrow} · ${T.attacker.toLowerCase()} ${T[`attacker_${attacker}`]}`),
      el("p", { class: "cfg-help" }, `${T.simBasedOn} ${tx(sc.basedOn, lang)}.`),
      controls,
      !done && r ? el("p", { class: "cfg-sim-progress", text: fill(T.simProgress, { i: shown.filter((x) => !x.alt).length, n: sc.steps.length }) }) : null,
      items.length ? el("ol", { class: "cfg-tl" }, items) : null,
      done ? verdict(r!) : null,
    ];
  }

  /** Récapitulatif du chemin (54) : une pastille par étape ; au survol, le nœud ressort sur le schéma. */
  function recap(r: NonNullable<typeof runState>) {
    const glyph = (res: StepResult) => (res.pivot ? "↺" : res.status === "passed" ? "→" : res.status === "detected" ? "!" : "✓");
    const nodeName = (id: string) => {
      const n = NODES.find((x) => x.id === id)!;
      return n.brick ? tx(BRICK_BY_ID.get(n.brick)!.short, lang) : tx(n.label!, lang);
    };
    const chips = r.run.results.map((res, i) => {
      const chip = el("li", { class: "cfg-path-chip", "data-status": res.pivot ? "pivot" : res.status, tabindex: 0, title: tx(res.step.title, lang) },
        el("i", { "aria-hidden": "true", text: glyph(res) }), nodeName(res.step.at));
      const on = () => topology.attack(attackState(r, r.run.results.length, res.step.at), false);
      const off = () => topology.attack(attackState(r, r.run.results.length), false);
      chip.addEventListener("pointerenter", on, { signal });
      chip.addEventListener("focus", on, { signal });
      chip.addEventListener("pointerleave", off, { signal });
      chip.addEventListener("blur", off, { signal });
      if (motion) chip.style.animationDelay = `${i * 60}ms`;
      return chip;
    });
    const det = r.run.detectedAt;
    const stopper = r.run.results.find((x) => x.status === "blocked" && !x.pivot)?.defense;
    const facts = [
      fill(T.recapSteps, { n: r.run.results.length }),
      det >= 0 ? fill(T.recapDetected, { n: det + 1 }) : T.recapUndetected,
      stopper ? fill(T.recapStoppedBy, { b: stopper.all.map((x) => tx(BRICK_BY_ID.get(x.brick)!.short, lang)).join(" + ") }) : null,
    ].filter(Boolean).join(" · ");
    return el("div", { class: "cfg-recap" },
      el("p", { class: "cfg-sub", text: T.recapTitle }),
      el("p", { class: "cfg-path-legend" },
        el("span", { "data-status": "blocked" }, el("i", { text: "✓" }), T.recapLgBlocked),
        el("span", { "data-status": "detected" }, el("i", { text: "!" }), T.recapLgDetected),
        el("span", { "data-status": "passed" }, el("i", { text: "→" }), T.recapLgPassed)),
      el("ol", { class: "cfg-path" }, chips),
      el("p", { class: "cfg-help", text: facts }),
    );
  }

  function verdict(r: NonNullable<typeof runState>) {
    const { run, sc } = r;
    const fixes = run.fixes.map((f) => {
      const next = clone(cfg);
      for (const c of f.changes) next.bricks[c.brick] = { ...next.bricks[c.brick], level: c.min };
      const dCost = mid(computeTotals(next).annual) - mid(derived.totals.annual);
      const what = f.changes.map((c) => `${tx(BRICK_BY_ID.get(c.brick)!.short, lang)} → ${T.levels[c.min]}`).join(", ");
      const btn = el("button", { type: "button", class: "cfg-fix", "data-key": `simfix:${f.step}:${what}`,
        text: `${what} · ${dCost >= 0 ? "+" : "−"}${money(lang, Math.abs(dCost))}${T.perYearShort}` });
      btn.addEventListener("click", () => {
        commit(next, { pulseIds: f.changes.map((c) => c.brick) });
        startRun(sc.id);
        renderPanel("none");
      }, { signal });
      return el("li", { class: "cfg-fix-item" },
        el("p", { class: "cfg-help", text: `${T.simAtStep} ${f.step + 1} · ${tx(f.title, lang)}` }),
        el("p", { text: tx(f.defense.why, lang) }),
        btn,
      );
    });
    return el("section", { class: "cfg-verdict", "data-outcome": run.outcome, "aria-live": "polite" },
      el("h3", { text: verdictTitle(r) }),
      run.outcome === "compromised" ? el("p", { text: tx(sc.impact, lang) }) : null,
      run.outcome === "contained" ? el("p", { text: T.simContainedNote }) : null,
      run.aftermath.length ? el("ul", { class: "cfg-aftermath" },
        run.aftermath.map((a) => el("li", { "data-met": String(a.met) }, tx(a.defense.why, lang)))) : null,
      recap(r),
      fixes.length
        ? el("div", { class: "cfg-fixes" }, el("p", { class: "cfg-sub", text: T.simFixes }), el("ul", {}, fixes))
        : run.outcome === "blocked" && run.results.length === 1 ? el("p", { class: "cfg-help", text: T.simNothing }) : null,
    );
  }

  // ---------------------------------------------------------------- barre

  // Les options sont rendues au build (configurateur.astro).
  presetSel.addEventListener("change", () => applyPreset(presetSel.value), { signal });
  undoBtn.addEventListener("click", undo, { signal });
  redoBtn.addEventListener("click", redo, { signal });
  q("[data-open-saved]").addEventListener("click", () => go({ kind: "saved" }), { signal });

  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    const typing = t.matches("input[type=text], input[type=number], select, textarea");
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !typing && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    } else if (mod && !typing && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (e.key === "Escape" && sheetOpen) {
      e.preventDefault();
      closeSheet();
    } else if (e.key === "Escape" && view.kind !== "home" && view.kind !== "sim" && view.kind !== "analyze" && root.contains(t)) {
      e.preventDefault();
      if (viewStack.length) back(); else up();
    }
  }, { signal });

  // ---------------------------------------------------------------- démarrage

  buildCanvas();
  setPane(pane, false);
  buildHud();
  paintCanvas(cfg);
  paintHud(derived);
  renderPanel("none");
  syncBar();
  root.classList.add("is-ready");
  if (sharedPending) { sharedPending = false; say(T.sharedLoaded); }
  // Lien collé alors que la page est déjà ouverte : seul le fragment change, pas de rechargement.
  window.addEventListener("hashchange", () => {
    const c = decodeConfig(location.hash);
    if (!c) return;
    history.replaceState(history.state, "", location.pathname + location.search);
    commit(c, { message: T.sharedLoaded });
  }, { signal });

  // Lien profond depuis le Labo ou la Veille : ?sim=<scénario> lance la simulation.
  const deep = new URLSearchParams(location.search).get("sim") ?? pendingDeep;
  if (deep && scenariosFor(cfg).some((x) => x.id === deep)) {
    // Le montage peut être rejoué aussitôt (chargement puis astro:page-load) : on lance sur le dernier.
    pendingDeep = deep;
    history.replaceState(history.state, "", location.pathname);
    setTimeout(() => {
      if (signal.aborted) return;
      pendingDeep = null;
      playScenario(deep);
    }, 120);
  } else {
    if (!store.get<boolean>(KEY_TOUR)) {
      startTour([
        { target: () => presetSel, title: T.tour1Title, text: T.tour1Text, doneOn: "change" },
        { target: () => brickElIn("firewall") as HTMLElement | null, title: T.tour2Title, text: T.tour2Text, doneOn: "click" },
        { target: () => root.querySelector<HTMLElement>('[data-mode="simulate"]'), title: T.tour3Title, text: T.tour3Text, doneOn: "click" },
      ], { next: T.tourNext, skip: T.tourSkip, done: T.tourDone, step: T.tourStep }, signal, () => store.set(KEY_TOUR, true), motion);
    }
  }
  if (!deep && motion) {
    // Entrée : les briques apparaissent couche par couche.
    pulse([...CATEGORIES].sort((a, b) => Number(!!a.transverse) - Number(!!b.transverse)).flatMap((c) => bricksOf(c.id).map((b) => b.id)));
  }
}

onPageLoad((signal) => {
  const root = document.querySelector<HTMLElement>("[data-cfg]");
  if (root) mount(root, signal);
});
