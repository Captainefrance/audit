/**
 * Vue réseau du configurateur : topologie SVG construite une fois, puis repeinte.
 * Les flux gardent toujours le même nombre de points (un nœud absent est remplacé par un point
 * sur la droite entre ses voisins présents), ce qui permet d'animer leur tracé d'un état à l'autre.
 */
import { BRICK_BY_ID } from "../../data/configurateur/bricks";
import { FLAT_ZONE, FLOWS, NODE, NODES, SUPERVISION_ZONE, VIEW, ZONES, type FlowDef, type TopoNode } from "../../data/configurateur/topology";
import { linkTypeLabels, linkTypeOrder, type LinkType } from "../../data/architecture";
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

const BADGE_LABEL: Record<string, string> = {
  edr: "EDR", patch: "MAJ", mdm: "MDM", nac: "NAC", hardening: "Durci", mfa: "MFA", encryption: "Chiffré", dlp: "DLP", pra: "PRA",
};
/** Où mène un clic sur un nœud fixe. */
const FIXED_TARGET: Record<string, { brick?: string; cat?: string }> = {
  postes: { cat: "endpoint" },
  dmz: { brick: "waf" },
  remoteUsers: { brick: "remote" },
};

export interface TopologyHooks {
  lang: Lang;
  signal: AbortSignal;
  onBrick: (id: string) => void;
  onCat: (id: string) => void;
  levelLabel: (brick: string) => string;
  warnLabel: string;
  legendLabel: string;
}

export type AttackMark = "hit" | "detected" | "blocked" | "contained";
export interface AttackState {
  /** Segments parcourus par l'attaquant, dans l'ordre. */
  trail: { from: string; to: string }[];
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

export function createTopology(host: HTMLElement, h: TopologyHooks) {
  const { lang, signal } = h;
  const byId = new Map(NODES.map((n) => [n.id, n]));
  const nodeEls = new Map<string, SVGElement>();
  const badgeEls = new Map<string, SVGElement>();
  const flowEls = new Map<string, SVGPathElement>();
  const zoneEls = new Map<string, { rect: SVGElement; label: SVGElement; cellsOf: SVGElement[] }>();
  const catOf = (n: TopoNode) => (n.brick ? BRICK_BY_ID.get(n.brick)!.category : n.id === "postes" ? "endpoint" : n.id === "dmz" ? "perimeter" : "");

  const svg = s("svg", { viewBox: `0 0 ${VIEW.w} ${VIEW.h}`, class: "topo", role: "group", "aria-label": h.legendLabel }) as SVGSVGElement;

  // Marqueurs de fin de flux, un par type.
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
  const sup = SUPERVISION_ZONE;
  gZones.append(
    s("rect", { class: "topo-zone topo-zone--side", x: sup.x, y: sup.y, width: sup.w, height: sup.h, rx: 14 }),
    text(tx(sup.name, lang), { class: "topo-zone-label", x: sup.x + 12, y: sup.y + 18 }),
  );
  const flatLabel = text(tx(FLAT_ZONE.name, lang), { class: "topo-zone-label topo-zone-label--flat", x: FLAT_ZONE.x + 14, y: FLAT_ZONE.y + 20 });
  for (const z of ZONES) {
    const rect = s("rect", { class: "topo-zone", "data-zone": z.id, rx: 14 });
    const label = text(tx(z.name, lang), { class: "topo-zone-label", "data-zone-label": z.id, x: 0, y: 0 });
    label.setAttribute("tabindex", "0");
    label.setAttribute("role", "button");
    label.addEventListener("click", () => h.onBrick("segmentation"), { signal });
    label.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && h.onBrick("segmentation"), { signal });
    // Microsegmentation : une cellule autour de chaque nœud de la zone.
    const cellsOf = NODES.filter((n) => n.zone === z.id).map((n) => {
      const w = (n.w ?? NODE.w) + 16;
      return s("rect", { class: "topo-cell", x: n.x - w / 2, y: n.y - NODE.h / 2 - 8, width: w, height: NODE.h + 16 + (n.badges ? 14 : 0), rx: 10 });
    });
    gZones.append(rect, ...cellsOf, label);
    zoneEls.set(z.id, { rect, label, cellsOf });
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
    const g = s("g", {
      class: `topo-node${n.kind ? ` topo-node--${n.kind}` : ""}`,
      "data-node": n.id,
      "data-cat": catOf(n),
      transform: `translate(${n.x} ${n.y})`,
    },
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
    }
    g.append(s("g", { class: "topo-mark", transform: `translate(${-w / 2 + 2} ${-H / 2 + 2})` }, s("circle", { r: 9 }), text("", { x: 0, y: 4, "text-anchor": "middle" })));
    // Pastilles des briques « portées » par ce nœud (EDR sur les postes, MFA sur l'annuaire…).
    if (n.badges) {
      let bx = -w / 2;
      for (const b of n.badges) {
        const label = BADGE_LABEL[b] ?? b;
        const bw = label.length * 6.2 + 14;
        const badge = s("g", { class: "topo-badge", "data-badge": b, transform: `translate(${bx} ${H / 2 + 5})`, tabindex: 0, role: "button" },
          s("rect", { width: bw, height: 16, rx: 8 }),
          text(label, { x: bw / 2, y: 11.5, "text-anchor": "middle" }),
        );
        badge.addEventListener("click", (e) => { e.stopPropagation(); h.onBrick(b); }, { signal });
        badge.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") { e.stopPropagation(); h.onBrick(b); } }, { signal });
        g.append(badge);
        badgeEls.set(b, badge);
        bx += bw + 4;
      }
    }
    const target = n.brick ? { brick: n.brick } : FIXED_TARGET[n.id];
    if (target) {
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      const act = () => (target.brick ? h.onBrick(target.brick) : target.cat && h.onCat(target.cat));
      g.addEventListener("click", act, { signal });
      g.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && act(), { signal });
    }
    g.addEventListener("pointerenter", () => highlight(n.id), { signal });
    g.addEventListener("pointerleave", () => highlight(null), { signal });
    gNodes.append(g);
    nodeEls.set(n.id, g);
  }
  svg.append(gNodes);

  // ------------------------------------------------------------ légende (types de flux, filtrables)
  const hidden = new Set<LinkType>();
  const legend = document.createElement("div");
  legend.className = "topo-legend";
  legend.setAttribute("role", "group");
  legend.setAttribute("aria-label", h.legendLabel);
  for (const t of linkTypeOrder) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `topo-key t-${t}`;
    b.setAttribute("aria-pressed", "true");
    b.innerHTML = `<svg viewBox="0 0 28 6" aria-hidden="true"><line x1="1" y1="3" x2="27" y2="3"/></svg>`;
    b.append(linkTypeLabels[t][lang]);
    b.addEventListener("click", () => {
      if (hidden.has(t)) hidden.delete(t); else hidden.add(t);
      b.setAttribute("aria-pressed", String(!hidden.has(t)));
      svg.toggleAttribute(`data-hide-${t}`, hidden.has(t));
    }, { signal });
    legend.append(b);
  }

  host.replaceChildren(svg, legend);
  svg.addEventListener("pointerleave", () => highlight(null), { signal });

  // ------------------------------------------------------------ survol : les flux du nœud ressortent
  let present = new Set<string>();
  function highlight(id: string | null) {
    svg.toggleAttribute("data-hl", !!id);
    for (const f of FLOWS) {
      const el = flowEls.get(f.id)!;
      el.classList.toggle("is-hl", !!id && f.path.includes(id) && present.has(id) && !el.classList.contains("is-off") && !svg.hasAttribute(`data-hide-${f.type}`));
    }
  }

  // ------------------------------------------------------------ géométrie des flux
  const pointsOf = (f: FlowDef, on: Set<string>) => {
    const pts = f.path.map((id) => ({ id, x: byId.get(id)!.x, y: byId.get(id)!.y, on: on.has(id) }));
    // Un nœud absent est projeté sur la droite entre ses voisins présents.
    for (let i = 1; i < pts.length - 1; i++) {
      if (pts[i].on) continue;
      let a = i - 1; while (a > 0 && !pts[a].on) a--;
      let b = i + 1; while (b < pts.length - 1 && !pts[b].on) b++;
      const t = (i - a) / (b - a);
      pts[i] = { ...pts[i], x: pts[a].x + (pts[b].x - pts[a].x) * t, y: pts[a].y + (pts[b].y - pts[a].y) * t };
    }
    return pts;
  };
  const pathD = (pts: { x: number; y: number }[]) => {
    // Courbes douces entre centres ; le dernier segment s'arrête au bord du nœud (flèche visible).
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const end = edgePoint(prev, last);
    let d = `M ${r(pts[0].x)} ${r(pts[0].y)}`;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = i === pts.length - 1 ? end : pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const vertical = Math.abs(dy) >= Math.abs(dx);
      const c1 = vertical ? { x: a.x, y: a.y + dy * 0.5 } : { x: a.x + dx * 0.5, y: a.y };
      const c2 = vertical ? { x: b.x, y: b.y - dy * 0.5 } : { x: b.x - dx * 0.5, y: b.y };
      d += ` C ${r(c1.x)} ${r(c1.y)} ${r(c2.x)} ${r(c2.y)} ${r(b.x)} ${r(b.y)}`;
    }
    return d;
  };
  const edgePoint = (from: { x: number; y: number }, to: { x: number; y: number; id?: string }) => {
    const n = to.id ? byId.get(to.id) : undefined;
    const hw = ((n?.w ?? NODE.w) / 2) + 3;
    const hh = NODE.h / 2 + 3;
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (!dx && !dy) return to;
    const k = Math.min(Math.abs(dx) ? hw / Math.abs(dx) : Infinity, Math.abs(dy) ? hh / Math.abs(dy) : Infinity);
    // Arrivée orientée comme la courbe : verticale si le segment est surtout vertical.
    if (Math.abs(dy) >= Math.abs(dx)) return { x: to.x, y: to.y + Math.sign(dy) * hh };
    return { x: to.x + dx * Math.min(1, k), y: to.y };
  };
  const r = (v: number) => Math.round(v * 10) / 10;

  // ------------------------------------------------------------ peinture
  function paint(p: TopoPaint) {
    const { cfg } = p;
    present = new Set(NODES.filter((n) => !n.brick || cfg.bricks[n.brick].level > 0).map((n) => n.id));

    for (const n of NODES) {
      const g = nodeEls.get(n.id)!;
      const st = n.brick ? cfg.bricks[n.brick] : undefined;
      g.setAttribute("data-level", st ? String(st.level) : "fixed");
      g.setAttribute("data-red", st && st.level > 0 ? (st.red ?? "single") : "single");
      g.toggleAttribute("data-warn", !!n.brick && p.warned.has(n.brick));
      g.toggleAttribute("data-selected", !!n.brick && n.brick === p.selected);
      g.toggleAttribute("data-preview", !!n.brick && n.brick === p.preview);
      if (n.brick) g.setAttribute("aria-label", `${tx(BRICK_BY_ID.get(n.brick)!.name, lang)} : ${h.levelLabel(n.brick)}${p.warned.has(n.brick) ? `, ${h.warnLabel}` : ""}`);
      else g.setAttribute("aria-label", tx(n.label!, lang));
    }
    for (const [b, el] of badgeEls) {
      el.setAttribute("data-level", String(cfg.bricks[b].level));
      el.toggleAttribute("data-warn", p.warned.has(b));
      el.toggleAttribute("data-selected", b === p.selected);
      el.toggleAttribute("data-preview", b === p.preview);
      el.setAttribute("aria-label", `${tx(BRICK_BY_ID.get(b)!.name, lang)} : ${h.levelLabel(b)}`);
    }

    // Zones : cloisonnées à partir du niveau standard de la segmentation, sinon un seul réseau à plat.
    const seg = cfg.bricks.segmentation.level;
    svg.setAttribute("data-seg", String(seg));
    for (const z of ZONES) {
      const { rect, label, cellsOf } = zoneEls.get(z.id)!;
      const g = seg >= 2 ? z : FLAT_ZONE;
      for (const [k, v] of [["x", g.x], ["y", g.y], ["width", g.w], ["height", g.h]] as const) {
        rect.setAttribute(k, String(v));
        (rect.style as unknown as Record<string, string>)[k] = `${v}px`;
      }
      label.setAttribute("transform", `translate(${z.x + 12} ${z.y + 18})`);
      label.setAttribute("aria-hidden", String(seg < 2));
      if (seg < 2) label.removeAttribute("tabindex"); else label.setAttribute("tabindex", "0");
      cellsOf.forEach((c) => c.classList.toggle("is-on", seg >= 3));
    }

    for (const f of FLOWS) {
      const el = flowEls.get(f.id)!;
      const ends = present.has(f.path[0]) && present.has(f.path[f.path.length - 1]);
      const req = (f.requires ?? []).every((id) => present.has(id));
      const unl = (f.unless ?? []).every((id) => !present.has(id));
      const on = ends && req && unl;
      el.classList.toggle("is-off", !on);
      const d = pathD(pointsOf(f, present));
      el.setAttribute("d", d);
      el.style.setProperty("d", `path("${d}")`);
    }

    svg.setAttribute("data-focus", p.focusCat ?? "");
  }

  // ------------------------------------------------------------ simulation d'attaque
  const GLYPH: Record<AttackMark, string> = { hit: "✕", detected: "!", blocked: "✓", contained: "✓" };
  let drawn: string[] = [];
  function setSim(on: boolean) {
    svg.toggleAttribute("data-sim", on);
    if (!on) attack(null);
  }
  function attack(st: AttackState | null, animate = true) {
    for (const [id, g] of nodeEls) {
      const m = st?.marks[id];
      if (m) g.setAttribute("data-atk", m); else g.removeAttribute("data-atk");
      g.toggleAttribute("data-atk-current", !!st && st.current === id);
      const t = g.querySelector(".topo-mark text");
      if (t) t.textContent = m ? GLYPH[m] : "";
    }
    const keys = (st?.trail ?? []).map((t) => `${t.from}>${t.to}`);
    // Rejouer depuis le début (trajet plus court que l'affiché) : on efface tout.
    if (keys.length < drawn.length || keys.some((k, i) => i < drawn.length && drawn[i] !== k)) {
      gAttack.replaceChildren();
      drawn = [];
    }
    for (let i = drawn.length; i < keys.length; i++) {
      const { from, to } = st!.trail[i];
      const a = byId.get(from)!;
      const b = byId.get(to)!;
      const d = pathD([{ x: a.x, y: a.y }, { x: b.x, y: b.y, id: to } as { x: number; y: number }]);
      const path = s("path", { class: "topo-atk", d, "marker-end": "url(#topo-m-atk)" }) as SVGPathElement;
      gAttack.append(path);
      if (animate) {
        const len = path.getTotalLength();
        path.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 650, easing: "cubic-bezier(.4,0,.2,1)" });
        const dot = s("circle", { class: "topo-atk-dot", r: 5 }) as SVGCircleElement;
        dot.style.setProperty("offset-path", `path("${d}")`);
        gAttack.append(dot);
        dot.animate([{ offsetDistance: "0%", opacity: 1 }, { offsetDistance: "100%", opacity: 1, offset: 0.92 }, { offsetDistance: "100%", opacity: 0 }], { duration: 700, easing: "cubic-bezier(.4,0,.2,1)" }).finished.then(() => dot.remove(), () => dot.remove());
      }
    }
    drawn = keys;
  }

  return { paint, attack, setSim, element: svg };
}
