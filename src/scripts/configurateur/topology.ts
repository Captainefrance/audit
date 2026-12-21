/**
 * Vue réseau du configurateur : topologie SVG construite une fois, puis repeinte.
 *
 * Seul ce qui est en place est affiché : la mise en page (src/lib/configurateur/layout.ts) est
 * recalculée à chaque changement et tout glisse vers sa nouvelle place (nœuds, zones, cadre).
 * Les flux gardent toujours le même nombre de points (un nœud absent est remplacé par un point
 * sur la droite entre ses voisins présents), ce qui permet d'animer leur tracé.
 */
import { BRICK_BY_ID } from "../../data/configurateur/bricks";
import { FLAT_ZONE_NAME, FLOWS, NODE, NODES, SIDE_ZONE_NAME, ZONES, type FlowDef, type TopoNode, type ZoneId } from "../../data/configurateur/topology";
import { linkTypeLabels, linkTypeOrder } from "../../data/architecture";
import { layout, type Box, type Layout } from "../../lib/configurateur/layout";
import { tx, type Config, type Lang } from "../../lib/configurateur/types";

const NS = "http://www.w3.org/2000/svg";
type SAttrs = Record<string, string | number | undefined>;
const s = (tag: string, attrs: SAttrs = {}, ...kids: (Node | null)[]) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) n.setAttribute(k, String(v));
  for (const k of kids) if (k) n.append(k);
  return n as SVGElement;
};
const text = (t: string, attrs: SAttrs = {}) => {
  const n = s("text", attrs);
  n.textContent = t;
  return n;
};
const h = (tag: string, cls: string, txt?: string) => {
  const n = document.createElement(tag);
  n.className = cls;
  if (txt !== undefined) n.textContent = txt;
  return n;
};

const BADGE_LABEL_EN: Record<string, string> = {
  patch: "Patch", hardening: "Hardened", encryption: "Encrypted", saasBackup: "Backup", pra: "DRP", cloudSec: "Posture", otMon: "Detection",
};
const BADGE_LABEL: Record<string, string> = {
  edr: "EDR", patch: "MAJ", mdm: "MDM", nac: "NAC", hardening: "Durci", mfa: "MFA", encryption: "Chiffré", dlp: "DLP", pra: "PRA", saas: "Tenant", saasBackup: "Sauv.", cloudSec: "Posture", otMon: "Détection",
};
/** Où mène un clic sur un nœud fixe. */
const FIXED_TARGET: Record<string, { brick?: string; cat?: string }> = {
  postes: { cat: "endpoint" },
  dmz: { brick: "waf" },
  remoteUsers: { brick: "remote" },
  branches: { brick: "wan" },
  cloudApps: { brick: "saas" },
  iaas: { brick: "cloudSec" },
  plc: { brick: "otMon" },
};

export interface Tip { title: string; lines: string[]; warn?: string }

export interface TopologyHooks {
  lang: Lang;
  signal: AbortSignal;
  motion: boolean;
  onBrick: (id: string) => void;
  onCat: (id: string) => void;
  levelLabel: (brick: string) => string;
  /** Contenu de l'infobulle d'un nœud ou d'une pastille. */
  tip: (id: string, isBadge: boolean) => Tip | null;
  /** Sous-titre d'un nœud fixe (« 80 postes »). */
  sub: (id: string, cfg: Config) => string;
  warnLabel: string;
  legend: { title: string; flows: string; nodes: string; levels: [string, string, string]; redundant: string; warn: string; hidden: string };
}

export type AttackMark = "hit" | "detected" | "blocked" | "contained";
export interface AttackState {
  /** Segments parcourus par l'attaquant, dans l'ordre. `failed` : tentative arrêtée. */
  trail: { from: string; to: string; failed?: boolean }[];
  marks: Record<string, AttackMark>;
  /** Nœud de l'étape en cours (mis en avant). */
  current?: string;
}

export interface TopoPaint {
  cfg: Config;
  warned: Set<string>;
  selected: string | null;
  preview?: string;
  focusCat: string | null;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function createTopology(host: HTMLElement, hk: TopologyHooks) {
  const { lang, signal } = hk;
  const byId = new Map(NODES.map((n) => [n.id, n]));
  const nodeEls = new Map<string, SVGElement>();
  const subEls = new Map<string, SVGElement>();
  const badgeEls = new Map<string, { g: SVGElement; w: number; node: string }>();
  const flowEls = new Map<string, SVGPathElement>();
  const zoneEls = new Map<ZoneId, { rect: SVGElement; label: SVGElement }>();
  const cellEls = new Map<string, SVGElement>();
  const catOf = (n: TopoNode) => (n.brick ? BRICK_BY_ID.get(n.brick)!.category : n.id === "postes" ? "endpoint" : n.id === "dmz" || n.id === "branches" ? "perimeter" : n.id === "cloudApps" || n.id === "iaas" ? "cloud" : n.id === "plc" ? "ot" : "");

  const svg = s("svg", { class: "topo", role: "group", "aria-label": hk.legend.title }) as SVGSVGElement;

  const defs = s("defs");
  for (const t of linkTypeOrder) {
    defs.append(s("marker", { id: `topo-m-${t}`, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse", class: `topo-marker t-${t}` },
      s("path", { d: "M0 1 L9 5 L0 9 z" })));
  }
  defs.append(s("marker", { id: "topo-m-atk", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse", class: "topo-marker topo-marker--atk" },
    s("path", { d: "M0 1 L9 5 L0 9 z" })));
  svg.append(defs);

  // ------------------------------------------------------------ zones
  const gZones = s("g", { class: "topo-zones" });
  const sideRect = s("rect", { class: "topo-zone topo-zone--side", rx: 14 });
  const sideLabel = text(tx(SIDE_ZONE_NAME, lang), { class: "topo-zone-label topo-zone-label--side" });
  const flatRect = s("rect", { class: "topo-zone topo-zone--flat", rx: 14 });
  const flatLabel = text(tx(FLAT_ZONE_NAME, lang), { class: "topo-zone-label topo-zone-label--flat" });
  gZones.append(sideRect, sideLabel, flatRect);
  for (const z of ZONES) {
    const rect = s("rect", { class: "topo-zone", "data-zone": z.id, rx: 14 });
    const label = text(tx(z.name, lang), { class: "topo-zone-label", "data-zone-label": z.id });
    label.setAttribute("role", "button");
    label.addEventListener("click", () => hk.onBrick("segmentation"), { signal });
    label.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && hk.onBrick("segmentation"), { signal });
    gZones.append(rect, label);
    zoneEls.set(z.id, { rect, label });
  }
  // Microsegmentation : une cellule autour de chaque nœud des zones.
  for (const n of NODES) {
    if (!("zone" in n.slot)) continue;
    const c = s("rect", { class: "topo-cell", rx: 10 });
    gZones.append(c);
    cellEls.set(n.id, c);
  }
  gZones.append(flatLabel);
  svg.append(gZones);

  // ------------------------------------------------------------ flux
  const gFlows = s("g", { class: "topo-flows" });
  for (const f of FLOWS) {
    const p = s("path", { class: `topo-flow t-${f.type}${f.risky ? " is-risky" : ""}`, "data-flow": f.id, "marker-end": `url(#topo-m-${f.type})` }) as SVGPathElement;
    const title = s("title");
    title.textContent = tx(f.label, lang);
    p.append(title);
    gFlows.append(p);
    flowEls.set(f.id, p);
  }
  svg.append(gFlows);
  const gAttack = s("g", { class: "topo-attack" });
  svg.append(gAttack);

  // ------------------------------------------------------------ nœuds
  const gNodes = s("g", { class: "topo-nodes" });
  for (const n of NODES) {
    const w = n.w ?? NODE.w;
    const H = NODE.h;
    const label = n.brick ? tx(BRICK_BY_ID.get(n.brick)!.short, lang) : tx(n.label!, lang);
    const box = (cls: string) => s("rect", { class: cls, x: -w / 2, y: -H / 2, width: w, height: H, rx: n.kind === "cloud" ? H / 2 : 9 });
    const g = s("g", { class: `topo-node${n.kind ? ` topo-node--${n.kind}` : ""}`, "data-node": n.id, "data-cat": catOf(n), "data-node-brick": n.brick },
      box("topo-ghost topo-ghost--2"),
      box("topo-ghost topo-ghost--1"),
      box("topo-box"),
      text(label, { class: "topo-label", x: -w / 2 + 11, y: n.brick ? -2 : 5 }),
    );
    if (n.brick) {
      const pips = s("g", { class: "topo-pips", transform: `translate(${-w / 2 + 11} 9)` });
      for (let i = 0; i < 3; i++) pips.append(s("rect", { x: i * 15, y: 0, width: 12, height: 3, rx: 1.5 }));
      g.append(pips);
      g.append(s("g", { class: "topo-warn", transform: `translate(${w / 2 - 2} ${-H / 2 + 2})` },
        s("circle", { r: 8 }), text("!", { x: 0, y: 4, "text-anchor": "middle" })));
    } else if (n.kind === "host") {
      const sub = text("", { class: "topo-sub", x: -w / 2 + 11, y: 13 });
      g.append(sub);
      subEls.set(n.id, sub);
    }
    g.append(s("g", { class: "topo-mark", transform: `translate(${-w / 2 + 2} ${-H / 2 + 2})` }, s("circle", { r: 9 }), text("", { x: 0, y: 4, "text-anchor": "middle" })));
    for (const b of n.badges ?? []) {
      const lbl = (lang === "en" ? BADGE_LABEL_EN[b] : undefined) ?? BADGE_LABEL[b] ?? b;
      const bw = lbl.length * 6.2 + 14;
      const badge = s("g", { class: "topo-badge", "data-badge": b, role: "button" },
        s("rect", { width: bw, height: 16, rx: 8 }),
        text(lbl, { x: bw / 2, y: 11.5, "text-anchor": "middle" }),
      );
      badge.addEventListener("click", (e) => { e.stopPropagation(); hk.onBrick(b); }, { signal });
      badge.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") { e.stopPropagation(); hk.onBrick(b); } }, { signal });
      badge.addEventListener("pointerenter", () => showTip(b, true, badge), { signal });
      badge.addEventListener("pointerleave", () => showTip(n.id, false, g), { signal });
      g.append(badge);
      badgeEls.set(b, { g: badge, w: bw, node: n.id });
    }
    const target = n.brick ? { brick: n.brick } : FIXED_TARGET[n.id];
    if (target) {
      g.setAttribute("role", "button");
      const act = () => (target.brick ? hk.onBrick(target.brick) : target.cat && hk.onCat(target.cat));
      g.addEventListener("click", act, { signal });
      g.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && act(), { signal });
    }
    g.addEventListener("pointerenter", () => { highlight(n.id); showTip(n.id, false, g); }, { signal });
    g.addEventListener("pointerleave", () => { highlight(null); hideTip(); }, { signal });
    g.addEventListener("focus", () => showTip(n.id, false, g), { signal });
    g.addEventListener("blur", hideTip, { signal });
    gNodes.append(g);
    nodeEls.set(n.id, g);
  }
  svg.append(gNodes);

  // ------------------------------------------------------------ infobulle
  const tip = h("div", "topo-tip");
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  let tipTimer = 0;
  function showTip(id: string, isBadge: boolean, anchor: Element) {
    const t = hk.tip(id, isBadge);
    if (!t) { hideTip(); return; }
    clearTimeout(tipTimer);
    tip.replaceChildren(h("p", "topo-tip-title", t.title), ...t.lines.map((l) => h("p", "topo-tip-line", l)), t.warn ? h("p", "topo-tip-warn", t.warn) : "");
    tip.hidden = false;
    const hr = host.getBoundingClientRect();
    const r = (anchor.querySelector(".topo-box") ?? anchor).getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let x = r.left - hr.left + r.width / 2 - tw / 2;
    x = Math.max(4, Math.min(hr.width - tw - 4, x));
    let y = r.top - hr.top - th - 10;
    const below = y < 4;
    if (below) y = r.bottom - hr.top + 10;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    tip.dataset.below = String(below);
    tip.classList.remove("is-in");
    void tip.offsetWidth;
    tip.classList.add("is-in");
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => { tip.hidden = true; }, 60);
  }

  // ------------------------------------------------------------ légende repliée
  const legendBtn = h("button", "topo-help", "?") as HTMLButtonElement;
  legendBtn.type = "button";
  legendBtn.setAttribute("aria-expanded", "false");
  legendBtn.setAttribute("aria-label", hk.legend.title);
  legendBtn.title = hk.legend.title;
  const legend = h("div", "topo-legend");
  legend.hidden = true;
  legend.id = "topo-legend";
  legendBtn.setAttribute("aria-controls", legend.id);
  const line = '<svg viewBox="0 0 28 6" aria-hidden="true"><line x1="1" y1="3" x2="27" y2="3"/></svg>';
  const flowList = h("ul", "topo-legend-list");
  for (const t of linkTypeOrder) {
    const li = h("li", `topo-key t-${t}`);
    li.innerHTML = line;
    li.append(linkTypeLabels[t][lang]);
    flowList.append(li);
  }
  const risky = h("li", "topo-key is-risky");
  risky.innerHTML = line;
  risky.append(tx(FLOWS.find((f) => f.risky)!.label, lang));
  flowList.append(risky);
  const nodeList = h("ul", "topo-legend-list");
  hk.legend.levels.forEach((l, i) => {
    const li = h("li", "topo-key-node");
    li.append(h("span", `topo-swatch l${i + 1}`), l);
    nodeList.append(li);
  });
  const redLi = h("li", "topo-key-node");
  redLi.append(h("span", "topo-swatch l2 is-red"), hk.legend.redundant);
  const warnLi = h("li", "topo-key-node");
  warnLi.append(h("span", "topo-swatch-warn", "!"), hk.legend.warn);
  nodeList.append(redLi, warnLi);
  legend.append(h("p", "topo-legend-k", hk.legend.flows), flowList, h("p", "topo-legend-k", hk.legend.nodes), nodeList, h("p", "topo-legend-note", hk.legend.hidden));
  const setLegend = (open: boolean) => {
    legend.hidden = !open;
    legendBtn.setAttribute("aria-expanded", String(open));
    if (open && hk.motion) legend.animate([{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.7,.3,1)" });
  };
  legendBtn.addEventListener("click", () => setLegend(legend.hidden !== false), { signal });
  document.addEventListener("pointerdown", (e) => { if (!legend.hidden && !legend.contains(e.target as Node) && e.target !== legendBtn) setLegend(false); }, { signal });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !legend.hidden) { setLegend(false); legendBtn.focus(); } }, { signal });

  host.replaceChildren(svg, legendBtn, legend, tip);
  svg.addEventListener("pointerleave", () => { highlight(null); hideTip(); }, { signal });

  // ------------------------------------------------------------ survol : les flux du nœud ressortent
  let L: Layout | null = null;
  function highlight(id: string | null) {
    svg.toggleAttribute("data-hl", !!id);
    for (const f of FLOWS) {
      const el = flowEls.get(f.id)!;
      el.classList.toggle("is-hl", !!id && f.path.includes(id) && !!L?.shown.has(id) && !el.classList.contains("is-off"));
    }
  }

  // ------------------------------------------------------------ géométrie
  const P = (id: string) => L!.pos[id];
  const pointsOf = (f: FlowDef, present: Set<string>) => {
    const pts = f.path.map((id) => ({ id, ...P(id), on: present.has(id) }));
    for (let i = 1; i < pts.length - 1; i++) {
      if (pts[i].on) continue;
      let a = i - 1; while (a > 0 && !pts[a].on) a--;
      let b = i + 1; while (b < pts.length - 1 && !pts[b].on) b++;
      const t = (i - a) / (b - a);
      pts[i] = { ...pts[i], x: pts[a].x + (pts[b].x - pts[a].x) * t, y: pts[a].y + (pts[b].y - pts[a].y) * t };
    }
    return pts;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const edgePoint = (from: { x: number; y: number }, to: { x: number; y: number; id?: string }) => {
    const n = to.id ? byId.get(to.id) : undefined;
    const hw = ((n?.w ?? NODE.w) / 2) + 3;
    const hh = NODE.h / 2 + 3;
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (!dx && !dy) return to;
    if (Math.abs(dy) >= Math.abs(dx)) return { x: to.x, y: to.y + Math.sign(dy) * hh };
    return { x: to.x + Math.sign(dx) * hw, y: to.y };
  };
  const pathD = (pts: { x: number; y: number; id?: string }[]) => {
    const last = pts[pts.length - 1];
    const end = edgePoint(pts[pts.length - 2], last);
    let d = `M ${r1(pts[0].x)} ${r1(pts[0].y)}`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = i === pts.length - 1 ? end : pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const vertical = Math.abs(dy) >= Math.abs(dx);
      const c1 = vertical ? { x: a.x, y: a.y + dy * 0.5 } : { x: a.x + dx * 0.5, y: a.y };
      const c2 = vertical ? { x: b.x, y: b.y - dy * 0.5 } : { x: b.x - dx * 0.5, y: b.y };
      d += ` C ${r1(c1.x)} ${r1(c1.y)} ${r1(c2.x)} ${r1(c2.y)} ${r1(b.x)} ${r1(b.y)}`;
    }
    return d;
  };
  const setBox = (el: SVGElement, b: Box) => {
    for (const [k, v] of [["x", b.x], ["y", b.y], ["width", b.w], ["height", b.h]] as const) {
      el.setAttribute(k, String(v));
      (el.style as unknown as Record<string, string>)[k] = `${v}px`;
    }
  };
  const move = (el: SVGElement, x: number, y: number, extra = "") => {
    el.style.transform = `translate(${r1(x)}px, ${r1(y)}px)${extra}`;
  };

  // Cadre animé : le schéma se recadre en douceur quand son contenu change.
  let vb: Box | null = null;
  let vbAnim = 0;
  function setView(to: Box, animate: boolean) {
    cancelAnimationFrame(vbAnim);
    const apply = (b: Box) => svg.setAttribute("viewBox", `${r1(b.x)} ${r1(b.y)} ${r1(b.w)} ${r1(b.h)}`);
    if (!vb || !animate || !hk.motion) { vb = to; apply(to); return; }
    const from = vb;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = ease(Math.min(1, (now - t0) / 600));
      vb = { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p, w: from.w + (to.w - from.w) * p, h: from.h + (to.h - from.h) * p };
      apply(vb);
      if (p < 1) vbAnim = requestAnimationFrame(step);
    };
    vbAnim = requestAnimationFrame(step);
  }
  signal.addEventListener("abort", () => cancelAnimationFrame(vbAnim));

  // ------------------------------------------------------------ peinture
  let painted = false;
  let forced: Set<string> | null = null;
  function paint(p: TopoPaint) {
    const { cfg } = p;
    L = layout(cfg, forced ?? undefined);
    const shown = L.shown;

    for (const n of NODES) {
      const g = nodeEls.get(n.id)!;
      const st = n.brick ? cfg.bricks[n.brick] : undefined;
      const vis = shown.has(n.id);
      const { x, y } = P(n.id);
      move(g, x, y, vis ? "" : " scale(0.82)");
      g.toggleAttribute("data-hidden", !vis);
      if (vis && g.getAttribute("role")) g.setAttribute("tabindex", "0"); else g.removeAttribute("tabindex");
      g.setAttribute("aria-hidden", String(!vis));
      g.setAttribute("data-level", st ? String(st.level) : "fixed");
      // Redondance ; pour les postes et les sites, la pile suit la taille de l'entreprise.
      const red = st ? (st.level > 0 ? (st.red ?? "single") : "single")
        : n.id === "postes" ? (cfg.users > 2000 ? "multi" : cfg.users > 250 ? "ha" : "single")
        : n.id === "branches" ? (cfg.sites > 5 ? "multi" : cfg.sites > 2 ? "ha" : "single")
        : "single";
      g.setAttribute("data-red", red);
      g.toggleAttribute("data-warn", !!n.brick && p.warned.has(n.brick));
      g.toggleAttribute("data-selected", !!n.brick && n.brick === p.selected);
      g.toggleAttribute("data-preview", !!n.brick && n.brick === p.preview);
      const sub = subEls.get(n.id);
      if (sub) {
        const t = hk.sub(n.id, cfg);
        sub.textContent = t;
        g.toggleAttribute("data-has-sub", !!t);
      }
      if (n.brick) g.setAttribute("aria-label", `${tx(BRICK_BY_ID.get(n.brick)!.name, lang)} : ${hk.levelLabel(n.brick)}${p.warned.has(n.brick) ? `, ${hk.warnLabel}` : ""}`);
      else g.setAttribute("aria-label", [tx(n.label!, lang), sub?.textContent].filter(Boolean).join(", "));
    }
    // Pastilles : seules les briques présentes, tassées à gauche.
    const offset: Record<string, number> = {};
    for (const [b, { g, w, node }] of badgeEls) {
      const lvl = cfg.bricks[b].level;
      const nw = byId.get(node)!.w ?? NODE.w;
      const bx = offset[node] ?? -nw / 2;
      move(g, bx, NODE.h / 2 + 5, lvl ? "" : " scale(0.6)");
      if (lvl) offset[node] = bx + w + 4;
      g.toggleAttribute("data-hidden", !lvl);
      if (lvl) g.setAttribute("tabindex", "0"); else g.removeAttribute("tabindex");
      g.setAttribute("data-level", String(lvl));
      g.toggleAttribute("data-warn", p.warned.has(b));
      g.toggleAttribute("data-selected", b === p.selected);
      g.toggleAttribute("data-preview", b === p.preview);
      g.setAttribute("aria-label", `${tx(BRICK_BY_ID.get(b)!.name, lang)} : ${hk.levelLabel(b)}`);
    }

    // Zones : cloisonnées à partir du niveau standard de la segmentation, sinon un réseau à plat.
    const seg = cfg.bricks.segmentation.level;
    svg.setAttribute("data-seg", String(seg));
    for (const z of ZONES) {
      const { rect, label } = zoneEls.get(z.id)!;
      const b = L.zones[z.id];
      const geo = b ?? { x: z.x, y: L.flat.y, w: z.w, h: 40 };
      setBox(rect, seg >= 2 ? geo : L.flat);
      rect.toggleAttribute("data-hidden", !b);
      move(label, geo.x + 12, geo.y + 18);
      const live = seg >= 2 && !!b;
      label.toggleAttribute("data-on", live);
      label.setAttribute("aria-hidden", String(!live));
      if (live) label.setAttribute("tabindex", "0"); else label.removeAttribute("tabindex");
    }
    setBox(flatRect, L.flat);
    move(flatLabel, L.flat.x + 14, L.flat.y + 20);
    for (const [id, c] of cellEls) {
      const n = byId.get(id)!;
      const { x, y } = P(id);
      const w = (n.w ?? NODE.w) + 16;
      setBox(c, { x: x - w / 2, y: y - NODE.h / 2 - 8, w, h: NODE.h + 16 + (L.badges[id]?.length ? 22 : 0) });
      c.classList.toggle("is-on", seg >= 3 && shown.has(id));
    }
    const side = L.side ?? { x: L.flat.x + L.flat.w + 80, y: L.flat.y - 80, w: 150, h: 60 };
    setBox(sideRect, side);
    sideRect.toggleAttribute("data-hidden", !L.side);
    sideLabel.toggleAttribute("data-hidden", !L.side);
    move(sideLabel, side.x + 12, side.y + 18);

    for (const f of FLOWS) {
      const el = flowEls.get(f.id)!;
      const ends = shown.has(f.path[0]) && shown.has(f.path[f.path.length - 1]);
      const req = (f.requires ?? []).every((id) => shown.has(id));
      const unl = (f.unless ?? []).every((id) => !shown.has(id));
      el.classList.toggle("is-off", !(ends && req && unl));
      const d = pathD(pointsOf(f, shown));
      el.setAttribute("d", d);
      el.style.setProperty("d", `path("${d}")`);
    }

    svg.setAttribute("data-focus", p.focusCat ?? "");
    setView(L.view, painted);
    if (!painted) {
      painted = true;
      // Pas de glissement au premier affichage : les transitions s'activent ensuite.
      requestAnimationFrame(() => requestAnimationFrame(() => svg.setAttribute("data-ready", "")));
    }
    if (attackState) attack(attackState, false);
  }

  // ------------------------------------------------------------ simulation d'attaque
  const GLYPH: Record<AttackMark, string> = { hit: "✕", detected: "!", blocked: "✓", contained: "✓" };
  let drawn: string[] = [];
  let attackState: AttackState | null = null;
  function setSim(on: boolean) {
    svg.toggleAttribute("data-sim", on);
    hideTip();
    if (!on) attack(null);
  }
  function attack(st: AttackState | null, animate = true) {
    attackState = st;
    for (const [id, g] of nodeEls) {
      const m = st?.marks[id];
      if (m) g.setAttribute("data-atk", m); else g.removeAttribute("data-atk");
      g.toggleAttribute("data-atk-current", !!st && st.current === id);
      const t = g.querySelector(".topo-mark text");
      if (t) t.textContent = m ? GLYPH[m] : "";
    }
    const keys = (st?.trail ?? []).map((t) => `${t.from}>${t.to}${t.failed ? "!" : ""}`);
    if (!animate || keys.length < drawn.length || keys.some((k, i) => i < drawn.length && drawn[i] !== k)) {
      gAttack.replaceChildren();
      drawn = [];
    }
    for (let i = drawn.length; i < keys.length; i++) {
      const { from, to, failed } = st!.trail[i];
      const d = pathD([{ ...P(from) }, { ...P(to), id: to }]);
      const path = s("path", { class: `topo-atk${failed ? " is-failed" : ""}`, d, "marker-end": "url(#topo-m-atk)" }) as SVGPathElement;
      gAttack.append(path);
      if (animate && hk.motion) {
        const len = path.getTotalLength();
        path.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 650, easing: "cubic-bezier(.4,0,.2,1)" });
        const dot = s("circle", { class: "topo-atk-dot", r: 5 }) as SVGCircleElement;
        dot.style.setProperty("offset-path", `path("${d}")`);
        gAttack.append(dot);
        dot.animate([{ offsetDistance: "0%", opacity: 1 }, { offsetDistance: "100%", opacity: 1, offset: 0.92 }, { offsetDistance: "100%", opacity: 0 }], { duration: 700, easing: "cubic-bezier(.4,0,.2,1)" }).finished.then(() => dot.remove(), () => dot.remove());
      }
    }
    drawn = keys;
    focusAttack(st, animate);
  }

  /** Petit écran : pendant l'attaque, le cadre suit l'étape en cours pour rester lisible. */
  let atkFocused = false;
  function focusAttack(st: AttackState | null, animate: boolean) {
    const narrow = host.clientWidth > 0 && host.clientWidth < 700;
    const last = st?.trail[st.trail.length - 1];
    const ids = [st?.current, last?.from, last?.to].filter((x): x is string => !!x && !!L && L.shown.has(x));
    if (!narrow || !ids.length) {
      if (atkFocused && L) { atkFocused = false; setView(L.view, animate); }
      return;
    }
    const pts = ids.map((id) => P(id));
    let x0 = Math.min(...pts.map((p) => p.x)) - 100;
    let x1 = Math.max(...pts.map((p) => p.x)) + 100;
    let y0 = Math.min(...pts.map((p) => p.y)) - 60;
    let y1 = Math.max(...pts.map((p) => p.y)) + 70;
    const ratio = host.clientWidth / Math.max(1, host.clientHeight);
    let w = Math.max(x1 - x0, 380);
    let h = Math.max(y1 - y0, w / ratio);
    w = Math.max(w, h * ratio);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    x0 = cx - w / 2;
    y0 = cy - h / 2;
    x1 = x0 + w;
    y1 = y0 + h;
    atkFocused = true;
    setView({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, animate);
  }

  return {
    paint,
    attack,
    setSim,
    /** Met en avant des briques (nœuds ou pastilles) ; null pour effacer. */
    hint: (ids: string[] | null) => {
      svg.toggleAttribute("data-hinting", !!ids?.length);
      for (const n of NODES) nodeEls.get(n.id)!.toggleAttribute("data-hint", !!n.brick && !!ids?.includes(n.brick));
      for (const [b, { g }] of badgeEls) g.toggleAttribute("data-hint", !!ids?.includes(b));
      for (const [b, { node }] of badgeEls) if (ids?.includes(b)) nodeEls.get(node)!.setAttribute("data-hint", "");
    },
    /** Nœuds affichés même absents (en pointillé) ; repeindre ensuite. */
    setForced: (ids: Set<string> | null) => { forced = ids; },
    element: svg,
    /** Boîte d'un nœud ou d'une pastille de brique visible (transition entre les vues). */
    brickEl: (brick: string): Element | null => {
      const n = NODES.find((x) => x.brick === brick);
      if (n) { const g = nodeEls.get(n.id)!; return g.hasAttribute("data-hidden") ? null : g; }
      const b = badgeEls.get(brick);
      return b && !b.g.hasAttribute("data-hidden") ? b.g : null;
    },
  };
}
