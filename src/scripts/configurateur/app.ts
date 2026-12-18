/**
 * Configurateur d'infrastructure — interface (lot 1 : mode Configurer).
 *
 * Principe : le schéma est construit une fois, puis seulement « repeint » (attributs data-*),
 * pour que les transitions CSS animent chaque changement. Le panneau n'affiche qu'un niveau à la
 * fois (aperçu → couche → brique). Calculs : src/lib/configurateur/model.ts.
 */
import { onPageLoad, reducedMotion } from "../../lib/page-lifecycle";
import { createTopology } from "./topology";
import { BRICKS, BRICK_BY_ID, CATEGORIES, CATEGORY_BY_ID, bricksOf } from "../../data/configurateur/bricks";
import { GRADES, NIS2, PRESETS, SECTORS } from "../../data/configurateur/presets";
import { fill, ui, type UiDict } from "../../lib/configurateur/i18n";
import {
  DEFAULT_ASSUMPTIONS,
  brickCost,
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
import { SCENARIOS, type Scenario } from "../../data/configurateur/attacks";
import { evaluate, type Run, type StepResult } from "../../lib/configurateur/attack";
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

const clone = (c: Config): Config => structuredClone(c);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ formats

const nf = (lang: Lang, d = 0) => new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: d, minimumFractionDigits: 0 });
function money(lang: Lang, v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${nf(lang, a >= 1e7 ? 0 : 1).format(v / 1e6)} M€`;
  if (a >= 1e3) return `${nf(lang).format(v / 1e3)} k€`;
  return `${nf(lang).format(v)} €`;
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
  | { kind: "how"; focus?: "score" | "cost" | "fte" }
  | { kind: "issues" }
  | { kind: "saved" }
  | { kind: "sim" }
  | { kind: "run"; id: string };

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

  let cfg: Config = normalize(store.get(KEY_CURRENT)) ?? defaultConfig();
  const past: Config[] = [];
  const future: Config[] = [];
  let view: View = { kind: "home" };
  const viewStack: View[] = [];
  /** Base de l'historique pendant un glissement de curseur (une seule entrée à la fin). */
  let dragBase: Config | null = null;

  // ---------------------------------------------------------------- dérivés

  let derived = derive(cfg);
  function derive(c: Config) {
    const iss = computeIssues(c);
    return { issues: iss, score: computeScore(c, iss), totals: computeTotals(c) };
  }

  const levelName = (b: BrickDef, l: Level) => (l === 0 ? T.levelAbsent : tx(b.levels[l - 1].name, lang));

  // ---------------------------------------------------------------- schéma

  const nodes = new Map<string, HTMLButtonElement>();
  let topology!: ReturnType<typeof createTopology>;
  const layerEls = new Map<CategoryId, HTMLElement>();

  function buildCanvas() {
    const nodeFor = (b: BrickDef) => {
      const n = el("button", { type: "button", class: "cfg-node", "data-brick": b.id },
        el("span", { class: "cfg-node-name", text: tx(b.short, lang) }),
        el("span", { class: "cfg-pips", "aria-hidden": "true" }, el("i"), el("i"), el("i")),
        el("span", { class: "cfg-node-warn", "aria-hidden": "true" }, svgIcon(ICON_WARN)),
      ) as HTMLButtonElement;
      n.addEventListener("click", () => go({ kind: "brick", id: b.id }), { signal });
      n.addEventListener("pointerenter", () => hoverCat(b.category), { signal });
      nodes.set(b.id, n);
      return n;
    };
    const layer = (cid: CategoryId) => {
      const c = CATEGORY_BY_ID.get(cid)!;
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
    const layersPane = el("div", { class: "cfg-pane", "data-pane": "layers" },
      el("div", { class: "cfg-map" },
        el("div", { class: "cfg-main" },
          el("div", { class: "cfg-internet" }, el("span", { text: T.internet })),
          el("div", { class: "cfg-stack" }, stack),
        ),
        el("div", { class: "cfg-rail" }, el("p", { class: "cfg-rail-label", text: T.transverse }), rail),
      ),
    );
    const networkPane = el("div", { class: "cfg-pane cfg-pane--network", "data-pane": "network" });
    canvas.replaceChildren(layersPane, networkPane);
    canvas.addEventListener("pointerleave", () => hoverCat(null), { signal });
    topology = createTopology(networkPane, {
      lang,
      signal,
      onBrick: (id) => mode === "configure" && go({ kind: "brick", id }),
      onCat: (id) => mode === "configure" && go({ kind: "cat", id: id as CategoryId }),
      levelLabel: (id) => levelName(BRICK_BY_ID.get(id)!, cfg.bricks[id].level),
      warnLabel: T.prereqTitle,
      legendLabel: T.flows,
    });
  }

  // ---------------------------------------------------------------- vue couches / réseau

  const KEY_PANE = "cfg:pane:v1";
  let pane: "layers" | "network" = store.get<string>(KEY_PANE) === "network" ? "network" : "layers";
  const paneBtns = root.querySelectorAll<HTMLButtonElement>("[data-pane-btn]");
  function setPane(next: typeof pane, animate = true, persist = true) {
    pane = next;
    if (persist) store.set(KEY_PANE, pane);
    paneBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.paneBtn === pane)));
    canvas.querySelectorAll<HTMLElement>("[data-pane]").forEach((p) => {
      const on = p.dataset.pane === pane;
      p.hidden = !on;
      if (on && animate && motion) p.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "cubic-bezier(.2,.7,.3,1)" });
    });
    canvas.scrollTop = 0;
  }
  paneBtns.forEach((b) => b.addEventListener("click", () => setPane(b.dataset.paneBtn as typeof pane), { signal }));

  function hoverCat(id: CategoryId | null) {
    for (const [cid, s] of layerEls) s.classList.toggle("is-hover", cid === id);
  }

  /** Repeint le schéma depuis une configuration (réelle ou en aperçu). */
  function paintCanvas(c: Config, d = derived, previewId?: string) {
    const warned = new Set(d.issues.map((i) => i.rule.brick));
    const focusCat = view.kind === "cat" ? view.id : view.kind === "brick" ? BRICK_BY_ID.get(view.id)!.category : null;
    const selected = view.kind === "brick" ? view.id : null;
    topology.paint({ cfg: c, warned, selected, preview: previewId, focusCat });
    canvas.querySelector<HTMLElement>(".cfg-map")!.dataset.focus = focusCat ?? "";
    for (const [cid, s] of layerEls) {
      s.classList.toggle("is-focus", cid === focusCat);
      const v = d.score.byCategory[cid];
      s.style.setProperty("--meter", String(v / 100));
      s.dataset.grade = v >= 70 ? "good" : v >= 40 ? "mid" : "low";
    }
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

  const hudEls = {} as Record<"score" | "cost" | "fte", { v: HTMLElement; sub: HTMLElement; delta: HTMLElement }> & {
    meterFill: HTMLElement; meterTarget: HTMLElement; issues: HTMLButtonElement; scoreBox: HTMLElement;
  };
  const shown = { score: 0, cost: 0, fte: 0 };

  function buildHud() {
    const metric = (key: "score" | "cost" | "fte", label: string, extra?: Node) => {
      const v = el("b");
      const sub = el("span", { class: "cfg-metric-sub" });
      const delta = el("span", { class: "cfg-delta", "aria-hidden": "true" });
      hudEls[key] = { v, sub, delta };
      const btn = el("button", { type: "button", class: "cfg-metric", "data-metric": key },
        el("span", { class: "cfg-metric-k", text: label }),
        el("span", { class: "cfg-metric-v" }, v, delta),
        extra ?? null,
        sub,
      );
      btn.addEventListener("click", () => go({ kind: "how", focus: key }), { signal });
      return btn;
    };
    hudEls.meterFill = el("i", { class: "cfg-meter-fill" });
    hudEls.meterTarget = el("i", { class: "cfg-meter-target" });
    const meter = el("span", { class: "cfg-meter", "aria-hidden": "true" }, hudEls.meterFill, hudEls.meterTarget);
    const scoreBtn = metric("score", T.score, meter);
    hudEls.scoreBox = scoreBtn;
    hudEls.issues = el("button", { type: "button", class: "cfg-issues-btn" }, svgIcon(ICON_WARN), el("span")) as HTMLButtonElement;
    hudEls.issues.addEventListener("click", () => go({ kind: "issues" }), { signal });
    hud.replaceChildren(scoreBtn, metric("cost", T.cost), metric("fte", T.fte), hudEls.issues);
  }

  const counters = new Map<string, number>();
  function countTo(key: keyof typeof shown, to: number, render: (v: number) => string) {
    const target = hudEls[key].v;
    const from = shown[key];
    shown[key] = to;
    cancelAnimationFrame(counters.get(key) ?? 0);
    if (!motion || from === to) { target.textContent = render(to); return; }
    const t0 = performance.now();
    const dur = 480;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      target.textContent = render(from + (to - from) * e);
      if (p < 1) counters.set(key, requestAnimationFrame(step));
    };
    counters.set(key, requestAnimationFrame(step));
  }

  function paintHud(d = derived, opts: { animate?: boolean; previewOf?: typeof derived } = {}) {
    const p = opts.previewOf;
    const sc = p ?? d;
    // Valeurs principales : toujours la configuration réelle ; l'aperçu n'affiche que l'écart.
    if (!p) {
      const prev = { ...shown };
      countTo("score", d.score.global, (v) => String(Math.round(v)));
      countTo("cost", mid(d.totals.annual), (v) => fill(T.costApprox, { v: money(lang, v) }));
      countTo("fte", d.totals.fte, (v) => fill(T.fteValue, { v: fteFmt(lang, v) }));
      hudEls.score.sub.textContent = fill(T.target, { v: d.score.target });
      hudEls.cost.sub.textContent = fill(T.perYear, { v: moneyRange(lang, d.totals.annual) });
      hudEls.fte.sub.textContent = `${money(lang, d.totals.fte * cfg.assumptions.fteCost)}/an`;
      hudEls.meterFill.style.setProperty("--v", String(d.score.global / 100));
      hudEls.meterTarget.style.setProperty("--v", String(d.score.target / 100));
      hudEls.scoreBox.dataset.below = d.score.global < d.score.target ? "true" : "false";
      if (opts.animate) {
        floatDelta("score", d.score.global - prev.score, (v) => `${v > 0 ? "+" : ""}${v}`, true);
        floatDelta("cost", mid(d.totals.annual) - prev.cost, (v) => `${v > 0 ? "+" : "−"}${money(lang, Math.abs(v))}`, false, 500);
        floatDelta("fte", d.totals.fte - prev.fte, (v) => `${v > 0 ? "+" : "−"}${fteFmt(lang, Math.abs(v))}`, false, 0.05);
      } else clearDeltas();
    } else {
      showDelta("score", sc.score.global - derived.score.global, (v) => `${v > 0 ? "+" : ""}${v}`, true);
      showDelta("cost", mid(sc.totals.annual) - mid(derived.totals.annual), (v) => `${v > 0 ? "+" : "−"}${money(lang, Math.abs(v))}`, false, 500);
      showDelta("fte", sc.totals.fte - derived.totals.fte, (v) => `${v > 0 ? "+" : "−"}${fteFmt(lang, Math.abs(v))}`, false, 0.05);
    }
    const n = sc.issues.length;
    hudEls.issues.hidden = n === 0;
    hudEls.issues.querySelector("span")!.textContent = String(n);
    hudEls.issues.setAttribute("aria-label", fill(T.issues, { n }));
  }

  function clearDeltas() {
    for (const k of ["score", "cost", "fte"] as const) {
      const d = hudEls[k].delta;
      d.textContent = "";
      d.className = "cfg-delta";
    }
  }
  function deltaClass(v: number, higherIsBetter: boolean) {
    if (v === 0) return "";
    return higherIsBetter === v > 0 ? "is-up" : "is-down";
  }
  function showDelta(k: "score" | "cost" | "fte", v: number, f: (v: number) => string, higherIsBetter: boolean, eps = 0) {
    const d = hudEls[k].delta;
    if (Math.abs(v) <= eps) { d.textContent = ""; d.className = "cfg-delta"; return; }
    d.textContent = f(v);
    d.className = `cfg-delta is-static ${higherIsBetter ? deltaClass(v, true) : "is-cost"}`;
  }
  function floatDelta(k: "score" | "cost" | "fte", v: number, f: (v: number) => string, higherIsBetter: boolean, eps = 0) {
    const d = hudEls[k].delta;
    d.className = "cfg-delta";
    if (Math.abs(v) <= eps || !motion) { d.textContent = ""; return; }
    d.textContent = f(v);
    void d.offsetWidth; // relance l'animation
    d.className = `cfg-delta is-float ${higherIsBetter ? deltaClass(v, true) : "is-cost"}`;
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

  function apply(next: Config, pulseIds: string[], keepPanel = false) {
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

  function renderPanel(dir: "forward" | "back" | "none", from?: View) {
    const active = document.activeElement as HTMLElement | null;
    const focusKey = panel.contains(active) ? active?.dataset.key : undefined;
    const scroll = panel.scrollTop;
    const content = el("div", { class: "cfg-view", "data-view": view.kind }, renderView());
    panel.replaceChildren(content);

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
    const rows = CATEGORIES.map((c) => {
      const bs = bricksOf(c.id);
      const on = bs.filter((b) => cfg.bricks[b.id].level > 0).length;
      const warn = derived.issues.some((i) => BRICK_BY_ID.get(i.rule.brick)!.category === c.id);
      const v = derived.score.byCategory[c.id];
      const row = el("button", { type: "button", class: "cfg-row", "data-key": `cat:${c.id}`, onclick: () => go({ kind: "cat", id: c.id }) },
        el("span", { class: "cfg-row-main" },
          el("span", { class: "cfg-row-title" }, tx(c.name, lang), warn ? el("span", { class: "cfg-dot", title: T.prereqTitle }) : null),
          el("span", { class: "cfg-row-sub", text: fill(T.inPlace, { n: on, t: bs.length }) }),
        ),
        meter(v),
        el("span", { class: "cfg-row-num", text: String(v) }),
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
    const d = derive(next);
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
      const on = () => l !== cfg.bricks[id].level && preview(next, id);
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
      const list = (["single", "ha", "multi"] as Redundancy[]).map((r) => ({ id: r, name: T[`red_${r}`] }));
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
      costBox,
    ];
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

  function viewHow(focus?: "score" | "cost" | "fte"): Kid[] {
    const sc = derived.score;
    const tot = derived.totals;
    const wsum = Object.values(sc.weights).reduce((a, b) => a + b, 0);
    const scoreRows = CATEGORIES.map((c) =>
      el("tr", {},
        el("th", { scope: "row", text: tx(c.name, lang) }),
        el("td", {}, meter(sc.byCategory[c.id])),
        el("td", { class: "num", text: String(sc.byCategory[c.id]) }),
        el("td", { class: "num cfg-muted", text: `${nf(lang).format((sc.weights[c.id] / wsum) * 100)} %` }),
      ),
    );
    const parts = targetParts(cfg).filter((p) => p.value > 0);
    const costRows = CATEGORIES.map((c) => {
      const k = tot.byCategory[c.id];
      return el("tr", {},
        el("th", { scope: "row", text: tx(c.name, lang) }),
        el("td", { class: "num", text: money(lang, mid(k.tools)) }),
        el("td", { class: "num", text: money(lang, k.fte * cfg.assumptions.fteCost) }),
        el("td", { class: "num", text: money(lang, mid(k.annual)) }),
      );
    });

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

    return [
      header(T.howTitle),
      el("details", { class: "cfg-details", open: focus !== "cost" && focus !== "fte" ? true : undefined },
        el("summary", { text: `${T.howScore} · ${sc.global} / 100` }),
        el("p", { class: "cfg-help", text: T.howScoreText }),
        el("table", { class: "cfg-table" }, el("tbody", {}, scoreRows)),
        el("p", { class: "cfg-help", text: T.howResilience }),
        el("p", { class: "cfg-sub", text: `${T.howTarget} · ${sc.target}` }),
        el("p", { class: "cfg-help", text: T.howTargetText }),
        el("ul", { class: "cfg-parts" }, parts.map((p) => el("li", {}, el("span", { text: T[`target_${p.label}` as keyof UiDict] as string }), el("b", { text: `+${p.value}` })))),
      ),
      el("details", { class: "cfg-details", open: focus === "cost" || focus === "fte" ? true : undefined },
        el("summary", { text: `${T.howCost} · ${fill(T.perYear, { v: moneyRange(lang, tot.annual) })}` }),
        el("p", { class: "cfg-help", text: T.howCostText }),
        el("table", { class: "cfg-table" },
          el("thead", {}, el("tr", {}, el("th", {}), el("th", { class: "num", text: T.tools }), el("th", { class: "num", text: T.staff }), el("th", { class: "num", text: T.total }))),
          el("tbody", {}, costRows),
          el("tfoot", {}, el("tr", {},
            el("th", { scope: "row", text: T.total }),
            el("td", { class: "num", text: money(lang, mid(tot.tools)) }),
            el("td", { class: "num", text: money(lang, tot.fte * cfg.assumptions.fteCost) }),
            el("td", { class: "num", text: money(lang, mid(tot.annual)) }),
          )),
        ),
      ),
      el("details", { class: "cfg-details", open: focus === "fte" ? true : undefined },
        el("summary", { text: T.assumptions }),
        el("div", { class: "cfg-form" },
          num("fteCost", T.fteCost, 20000, 300000, 1000),
          num("amortYears", T.amortYears, 1, 10, 1),
          same(cfg.assumptions, DEFAULT_ASSUMPTIONS) ? null : el("button", {
            type: "button", class: "cfg-link", "data-key": "as:reset", text: T.resetAssumptions,
            onclick: () => { const next = clone(cfg); next.assumptions = { ...DEFAULT_ASSUMPTIONS }; commit(next, { pulseIds: [] }); },
          }),
        ),
      ),
    ];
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
    return [
      header(T.saved),
      el("p", { class: "cfg-field-label", text: T.saveCurrent }),
      form,
      list.length ? el("ul", { class: "cfg-saved" }, items) : el("p", { class: "cfg-help", text: T.noSaved }),
      el("p", { class: "cfg-help", text: T.savedLocal }),
    ];
  }

  // ---------------------------------------------------------------- mode Simuler

  type Mode = "configure" | "simulate";
  let mode: Mode = "configure";
  let paneBeforeSim: typeof pane = pane;
  const modeBtns = root.querySelectorAll<HTMLButtonElement>("[data-mode]");

  function setMode(next: Mode) {
    if (next === mode) return;
    mode = next;
    root.dataset.mode = mode;
    modeBtns.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
    viewStack.length = 0;
    if (mode === "simulate") {
      paneBeforeSim = pane;
      setPane("network", true, false);
      topology.setSim(true);
      view = { kind: "sim" };
    } else {
      stopRun();
      topology.setSim(false);
      setPane(paneBeforeSim, true, false);
      view = { kind: "home" };
    }
    renderPanel("forward");
    paintCanvas(cfg);
  }
  modeBtns.forEach((b) => b.addEventListener("click", () => {
    if (b.getAttribute("aria-disabled") === "true") return;
    setMode(b.dataset.mode as Mode);
  }, { signal }));

  const STEP_MS = 1800;
  let runState: { sc: Scenario; run: Run; shown: number; playing: boolean; timer: number } | null = null;

  function startRun(id: string) {
    const sc = SCENARIOS.find((x) => x.id === id)!;
    stopRun();
    runState = { sc, run: evaluate(cfg, sc), shown: 0, playing: true, timer: 0 };
    topology.attack({ trail: [], marks: {} });
    schedule(motion ? 450 : 0);
  }
  function stopRun() {
    if (runState) clearTimeout(runState.timer);
    runState = null;
    topology.attack(null);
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
    else if (r.playing) schedule(STEP_MS);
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

  const MARK: Record<StepResult["status"], AttackMark> = { passed: "hit", detected: "detected", blocked: "blocked", contained: "contained" };
  function paintAttack() {
    const r = runState!;
    const shown = r.run.results.slice(0, r.shown);
    const trail: { from: string; to: string }[] = [];
    const marks: Record<string, AttackMark> = {};
    let at = "attacker";
    for (const res of shown) {
      if (res.step.at !== at) trail.push({ from: at, to: res.step.at });
      at = res.step.at;
      marks[at] = MARK[res.status];
    }
    topology.attack({ trail, marks, current: shown.length ? at : undefined }, motion);
  }

  function verdictTitle(r: NonNullable<typeof runState>): string {
    const n = r.run.results.length;
    if (r.run.outcome === "blocked") return fill(T.simBlocked, { n });
    if (r.run.outcome === "contained") return fill(T.simContained, { n });
    return T.simCompromised;
  }

  function viewSim(): Kid[] {
    return [
      header(T.simTitle, undefined, false),
      el("p", { class: "cfg-lead", text: T.simLead }),
      el("div", { class: "cfg-list" },
        SCENARIOS.map((sc) => el("button", {
          type: "button", class: "cfg-row cfg-row--tall", "data-key": `run:${sc.id}`,
          onclick: () => { go({ kind: "run", id: sc.id }); startRun(sc.id); },
        },
          el("span", { class: "cfg-row-main" },
            el("span", { class: "cfg-row-title", text: tx(sc.title, lang) }),
            el("span", { class: "cfg-row-desc", text: tx(sc.summary, lang) }),
            el("span", { class: "cfg-row-sub", text: fill(T.simSteps, { n: sc.steps.length }) }),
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
      !done && r ? el("span", { class: "cfg-sim-progress", text: fill(T.simProgress, { i: r.shown, n: sc.steps.length }) }) : null,
    );

    const items = shown.map((res, i) => {
      const status = res.status;
      const why = res.defense ? tx(res.defense.why, lang) : "";
      const line =
        status === "blocked" ? el("p", { class: "cfg-tl-res is-good" }, el("b", { text: T.simStatusBlocked }), " ", why)
        : status === "contained" ? el("p", { class: "cfg-tl-res is-good" }, el("b", { text: T.simStatusContained }), " ",
            fill(T.simContainedWhy, { d: (r!.run.detectedAt + 1), soc: T.levels[cfg.bricks.soc.level] }))
        : status === "detected" ? el("p", { class: "cfg-tl-res is-warn" }, el("b", { text: T.simStatusDetected }), " ", why,
            cfg.bricks.soc.level === 0 ? el("span", { class: "cfg-muted", text: ` ${T.simNoSoc}` }) : null)
        : null;
      return el("li", { class: "cfg-tl-item", "data-status": status, "data-new": i === shown.length - 1 ? "" : undefined },
        el("span", { class: "cfg-tl-dot", "aria-hidden": "true" }),
        el("div", {},
          el("p", { class: "cfg-tl-title", text: `${i + 1}. ${tx(res.step.title, lang)}` }),
          status === "blocked" || status === "contained" ? null : el("p", { class: "cfg-tl-text", text: tx(res.step.passed, lang) }),
          line,
        ),
      );
    });

    return [
      header(tx(sc.title, lang), T.simEyebrow),
      el("p", { class: "cfg-help" }, `${T.simBasedOn} ${tx(sc.basedOn, lang)}.`),
      controls,
      items.length ? el("ol", { class: "cfg-tl" }, items) : null,
      done ? verdict(r!) : null,
    ];
  }

  function verdict(r: NonNullable<typeof runState>) {
    const { run, sc } = r;
    const fixes = run.fixes.map((f) => {
      const next = clone(cfg);
      for (const c of f.changes) next.bricks[c.brick] = { ...next.bricks[c.brick], level: c.min };
      const dCost = mid(computeTotals(next).annual) - mid(derived.totals.annual);
      const what = f.changes.map((c) => `${tx(BRICK_BY_ID.get(c.brick)!.short, lang)} → ${T.levels[c.min]}`).join(", ");
      const btn = el("button", { type: "button", class: "cfg-fix", "data-key": `simfix:${f.step}:${what}`,
        text: `${what} · ${dCost >= 0 ? "+" : "−"}${money(lang, Math.abs(dCost))}/an` });
      btn.addEventListener("click", () => {
        commit(next, { pulseIds: f.changes.map((c) => c.brick) });
        startRun(sc.id);
        renderPanel("none");
      }, { signal });
      return el("li", { class: "cfg-fix-item" },
        el("p", { class: "cfg-help", text: `${T.simAtStep} ${f.step + 1} · ${tx(sc.steps[f.step].title, lang)}` }),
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
      fixes.length
        ? el("div", { class: "cfg-fixes" }, el("p", { class: "cfg-sub", text: T.simFixes }), el("ul", {}, fixes))
        : run.outcome === "blocked" && run.results.length === 1 ? el("p", { class: "cfg-help", text: T.simNothing }) : null,
    );
  }

  // ---------------------------------------------------------------- barre

  presetSel.replaceChildren(
    ...PRESETS.map((p) => el("option", { value: p.id, text: tx(p.name, lang), title: tx(p.desc, lang) })),
    el("option", { value: "custom", disabled: true, text: T.presetCustom }),
  );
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
    } else if (e.key === "Escape" && view.kind !== "home" && view.kind !== "sim" && root.contains(t)) {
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
  if (motion) {
    // Entrée : les briques apparaissent couche par couche.
    pulse([...CATEGORIES].sort((a, b) => Number(!!a.transverse) - Number(!!b.transverse)).flatMap((c) => bricksOf(c.id).map((b) => b.id)));
  }
}

onPageLoad((signal) => {
  const root = document.querySelector<HTMLElement>("[data-cfg]");
  if (root) mount(root, signal);
});
