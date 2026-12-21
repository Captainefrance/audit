/**
 * Mise en page de la vue réseau : ne place que ce qui est en place.
 *
 * - Une brique absente n'est pas affichée ; elle reçoit tout de même une position (là où elle
 *   apparaîtrait) pour que son entrée soit animée depuis le bon endroit.
 * - Les bandes du haut (Internet, bordure, périmètre, cœur) se replient quand elles sont vides.
 * - Les zones internes se dimensionnent sur leur contenu ; la colonne de supervision se cale à
 *   droite du contenu ; le cadre (viewBox) suit l'ensemble.
 * Fonction pure : testable sans DOM.
 */
import { NODES, SIDE_W, ZONES, type BandId, type TopoNode, type ZoneId } from "../../data/configurateur/topology";
import { ICON_HALF, type Foot } from "./route";
import type { Config } from "./types";

export interface Box { x: number; y: number; w: number; h: number }
export interface Layout {
  pos: Record<string, { x: number; y: number }>;
  shown: Set<string>;
  /** Briques portées en pastille et présentes, par nœud. */
  badges: Record<string, string[]>;
  zones: Record<ZoneId, Box | null>;
  /** Contour du réseau interne quand il n'est pas cloisonné. */
  flat: Box;
  side: Box | null;
  /** Encombrement de chaque nœud (icône, nom, pastilles). */
  foot: Record<string, Foot>;
  /** Abscisse du tronc qui longe la colonne de droite. */
  trunk: number;
  view: Box;
}

const BANDS: readonly BandId[] = ["top", "up", "edge", "perim", "core"];
const TOP_Y = 40;
const ZONE_GAP = 18;
/** Couloir libre entre deux rangées : les liaisons y passent. */
const CORRIDOR = 22;
const ZONE_HEAD = 26;
const SIDE_STEP = 92;
const MIN_VIEW = { w: 940, h: 420 };

const on = (c: Config, brick: string) => (c.bricks[brick]?.level ?? 0) > 0;

/** Nœuds à dessiner pour cette configuration. */
export function shownNodes(c: Config, forced?: ReadonlySet<string>): Set<string> {
  const s = new Set<string>();
  for (const n of NODES) {
    let v: boolean;
    if (n.brick) v = on(c, n.brick);
    else if (n.id === "remoteUsers") v = on(c, "remote");
    else if (n.id === "branches") v = c.sites > 1;
    else if (n.id === "dmz") v = c.risk.exposure !== "low" || on(c, "waf") || on(c, "ddos");
    else if (n.id === "cloudApps") v = c.risk.cloud !== "low" || on(c, "saas") || on(c, "saasBackup");
    else if (n.id === "iaas") v = c.risk.cloud === "high" || on(c, "cloudSec");
    else if (n.id === "plc") v = c.risk.ot;
    else v = true;
    if (v || forced?.has(n.id)) s.add(n.id);
  }
  return s;
}

/** Le nœud est-il hébergé dans le cloud (il se range alors dans la bande `up`) ? */
export const inCloud = (c: Config, n: TopoNode) => n.cloudX !== undefined && !!n.brick && c.bricks[n.brick]?.host === "cloud";

/** Icône (24 au-dessus du centre), nom dessous, niveau ou sous-titre, pastilles à droite. */
export function footOf(n: TopoNode, badges: number): Foot {
  const bottom = n.brick ? 46 : n.kind === "host" ? 52 : 40;
  const row = badges ? ICON_HALF + 66 : ICON_HALF;
  return { top: 26, bottom, left: 58, right: Math.max(58, row), row };
}

/** `forced` : nœuds à placer même absents (étapes d'une simulation). */
export function layout(c: Config, forced?: ReadonlySet<string>): Layout {
  const shown = shownNodes(c, forced);
  const pos: Layout["pos"] = {};
  const badges: Layout["badges"] = {};
  for (const n of NODES) if (n.badges) badges[n.id] = n.badges.filter((b) => on(c, b));
  const foot: Layout["foot"] = {};
  for (const n of NODES) foot[n.id] = footOf(n, badges[n.id]?.length ?? 0);
  const F = (n: TopoNode) => foot[n.id];

  // ------------------------------------------------ bandes du haut
  let y = TOP_Y;
  let lastBand = TOP_Y;
  let lastBottom = 46;
  for (const band of BANDS) {
    const ns = NODES.filter((n) => (band === "up" && inCloud(c, n)) || ("band" in n.slot && n.slot.band === band));
    for (const n of ns) pos[n.id] = { x: inCloud(c, n) ? n.cloudX! : (n.slot as { x: number }).x, y };
    const vis = ns.filter((n) => shown.has(n.id) && !n.simOnly);
    if (vis.length || ns.some((n) => shown.has(n.id))) {
      lastBand = y;
      lastBottom = Math.max(40, ...vis.map((n) => F(n).bottom));
      y += lastBottom + CORRIDOR + 26;
    }
  }

  // ------------------------------------------------ zones internes : deux rangées, nœuds côte à côte
  const zones = {} as Layout["zones"];
  const top = lastBand + lastBottom + CORRIDOR;
  let rowTop = top;
  let flatBottom = rowTop;
  for (const row of [0, 1] as const) {
    const firstY = rowTop + ZONE_HEAD + 8 + 26;
    let bottom = rowTop;
    const rowZones = ZONES.filter((z) => z.row === row);
    for (const z of rowZones) {
      const ns = NODES.filter((n) => "zone" in n.slot && n.slot.zone === z.id && !inCloud(c, n));
      const vis = ns.filter((n) => shown.has(n.id));
      for (const n of ns) {
        // Un nœud absent prend la place qu'il aurait s'il apparaissait.
        const list = shown.has(n.id) ? vis : ns.filter((m) => shown.has(m.id) || m === n);
        const i = list.indexOf(n);
        pos[n.id] = { x: z.x + (z.w * (i + 0.5)) / list.length, y: firstY };
      }
      for (const n of vis) bottom = Math.max(bottom, firstY + F(n).bottom + 14);
      zones[z.id] = vis.length ? { x: z.x, y: rowTop, w: z.w, h: 0 } : null;
    }
    const any = rowZones.some((z) => zones[z.id]);
    for (const z of rowZones) if (zones[z.id]) zones[z.id]!.h = bottom - rowTop;
    if (any) { flatBottom = bottom; rowTop = bottom + ZONE_GAP; }
  }
  const zoneBoxes = ZONES.map((z) => zones[z.id]).filter((b): b is Box => !!b);
  const flat: Box = {
    x: Math.min(...zoneBoxes.map((b) => b.x)),
    y: top,
    w: Math.max(...zoneBoxes.map((b) => b.x + b.w)) - Math.min(...zoneBoxes.map((b) => b.x)),
    h: flatBottom - top,
  };

  // ------------------------------------------------ colonne supervision et reprise
  const rightOf = (ids: string[]) => Math.max(0, ...ids.filter((id) => shown.has(id)).map((id) => pos[id].x + foot[id].right));
  const contentRight = Math.max(flat.x + flat.w, rightOf(NODES.filter((n) => n.kind !== "cloud" && !n.simOnly && ("band" in n.slot || inCloud(c, n))).map((n) => n.id)));
  const sideX = contentRight + 56;
  const sideTop = lastBand - 12;
  const sideNodes = NODES.filter((n) => "side" in n.slot);
  let sy = sideTop + ZONE_HEAD + 8 + 26 + 4;
  let sideBottom = sideTop;
  let count = 0;
  for (const n of sideNodes) {
    if (n.id === "drsite" && count) sy += 14; // la reprise se détache de la supervision
    pos[n.id] = { x: sideX + 70, y: sy };
    if (shown.has(n.id)) { sideBottom = sy + F(n).bottom + 14; sy += SIDE_STEP; count++; }
  }
  const side = count ? { x: sideX, y: sideTop, w: SIDE_W, h: Math.max(sideBottom, flatBottom) - sideTop } : null;

  // ------------------------------------------------ cadre
  const boxes: Box[] = [flat, ...zoneBoxes];
  if (side) boxes.push(side);
  for (const n of NODES) {
    if (!shown.has(n.id) || !("band" in n.slot || inCloud(c, n))) continue;
    const p = pos[n.id];
    const f = F(n);
    boxes.push({ x: p.x - f.left, y: p.y - f.top, w: f.left + f.right, h: f.top + f.bottom });
  }
  const x0 = Math.min(...boxes.map((b) => b.x)) - 16;
  const y0 = Math.min(...boxes.map((b) => b.y)) - 12;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 16;
  const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 12;
  const w = Math.max(MIN_VIEW.w, x1 - x0);
  const h = Math.max(MIN_VIEW.h, y1 - y0);
  const view = { x: Math.round(x0 - (w - (x1 - x0)) / 2), y: Math.round(y0), w: Math.round(w), h: Math.round(h) };

  return { pos, shown, badges, zones, flat, side, foot, trunk: sideX - 18, view };
}
