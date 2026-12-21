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
import { NODE, NODES, SIDE_W, ZONES, type BandId, type TopoNode, type ZoneId } from "../../data/configurateur/topology";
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
  view: Box;
}

const BANDS: readonly BandId[] = ["top", "edge", "perim", "core"];
const BAND_GAP = 70;
const TOP_Y = 40;
const ZONE_GAP = 20;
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

const half = (n: TopoNode) => (n.w ?? NODE.w) / 2;

/** `forced` : nœuds à placer même absents (étapes d'une simulation). */
export function layout(c: Config, forced?: ReadonlySet<string>): Layout {
  const shown = shownNodes(c, forced);
  const pos: Layout["pos"] = {};
  const badges: Layout["badges"] = {};
  for (const n of NODES) if (n.badges) badges[n.id] = n.badges.filter((b) => on(c, b));
  const bottomOf = (n: TopoNode, y: number) => y + (badges[n.id]?.length ? 42 : NODE.h / 2);

  // ------------------------------------------------ bandes du haut
  let y = TOP_Y;
  let lastBand = TOP_Y;
  for (const band of BANDS) {
    const ns = NODES.filter((n) => "band" in n.slot && n.slot.band === band);
    for (const n of ns) pos[n.id] = { x: (n.slot as { x: number }).x, y };
    if (ns.some((n) => shown.has(n.id))) { lastBand = y; y += BAND_GAP; }
  }

  // ------------------------------------------------ zones internes, deux rangées
  const zones = {} as Layout["zones"];
  let rowTop = lastBand + 68;
  let flatBottom = rowTop;
  for (const row of [0, 1] as const) {
    const firstY = rowTop + (row === 0 ? 57 : 50);
    let bottom = rowTop;
    const rowZones = ZONES.filter((z) => z.row === row);
    for (const z of rowZones) {
      const ns = NODES.filter((n) => "zone" in n.slot && n.slot.zone === z.id);
      let i = 0;
      for (const n of ns) {
        pos[n.id] = { x: z.x + z.w / 2, y: firstY + i * 85 };
        if (shown.has(n.id)) { bottom = Math.max(bottom, bottomOf(n, pos[n.id].y) + 14); i++; }
      }
      zones[z.id] = i ? { x: z.x, y: rowTop, w: z.w, h: 0 } : null;
    }
    const any = rowZones.some((z) => zones[z.id]);
    for (const z of rowZones) if (zones[z.id]) zones[z.id]!.h = bottom - rowTop;
    if (any) { flatBottom = bottom; rowTop = bottom + ZONE_GAP; }
  }
  const zoneBoxes = ZONES.map((z) => zones[z.id]).filter((b): b is Box => !!b);
  const top = lastBand + 68;
  const flat: Box = {
    x: Math.min(...zoneBoxes.map((b) => b.x)),
    y: top,
    w: Math.max(...zoneBoxes.map((b) => b.x + b.w)) - Math.min(...zoneBoxes.map((b) => b.x)),
    h: flatBottom - top,
  };

  // ------------------------------------------------ colonne supervision et reprise
  const rightOf = (ids: string[]) => Math.max(0, ...ids.filter((id) => shown.has(id)).map((id) => pos[id].x + half(NODES.find((n) => n.id === id)!)));
  const contentRight = Math.max(flat.x + flat.w, rightOf(["ddos", "waf"]));
  const sideX = contentRight + 80;
  const sideTop = lastBand - 12;
  const sideNodes = NODES.filter((n) => "side" in n.slot);
  let sy = sideTop + 62;
  let sideBottom = sideTop;
  let count = 0;
  for (const n of sideNodes) {
    if (n.id === "drsite" && count) sy += 20; // la reprise se détache de la supervision
    pos[n.id] = { x: sideX + SIDE_W / 2, y: sy };
    if (shown.has(n.id)) { sideBottom = bottomOf(n, sy) + 16; sy += 90; count++; }
  }
  const side = count ? { x: sideX, y: sideTop, w: SIDE_W, h: Math.max(sideBottom, flatBottom) - sideTop } : null;

  // ------------------------------------------------ cadre
  const boxes: Box[] = [flat, ...zoneBoxes];
  if (side) boxes.push(side);
  for (const n of NODES) {
    if (!shown.has(n.id) || !("band" in n.slot)) continue;
    const p = pos[n.id];
    boxes.push({ x: p.x - half(n), y: p.y - NODE.h / 2, w: half(n) * 2, h: NODE.h });
  }
  const x0 = Math.min(...boxes.map((b) => b.x)) - 20;
  const y0 = Math.min(...boxes.map((b) => b.y)) - 16;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 20;
  const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 16;
  const w = Math.max(MIN_VIEW.w, x1 - x0);
  const h = Math.max(MIN_VIEW.h, y1 - y0);
  const view = { x: Math.round(x0 - (w - (x1 - x0)) / 2), y: Math.round(y0), w: Math.round(w), h: Math.round(h) };

  return { pos, shown, badges, zones, flat, side, view };
}
