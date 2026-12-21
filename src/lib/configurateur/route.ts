/**
 * Tracé à angles droits de la vue réseau (style schéma d'architecture).
 *
 * Une liaison sort d'une icône par le haut, le bas ou le côté, emprunte le couloir libre entre
 * deux rangées, et contourne les icônes par les espaces entre colonnes quand une ligne droite
 * les traverserait. Chaque tronçon a toujours le même nombre de points (4 coudes au plus, les
 * coudes inutiles sont repliés au départ) : le tracé reste animable d'une configuration à l'autre.
 * Fonction pure : testable sans DOM.
 */
import type { Box } from "./layout";

export type Pt = readonly [number, number];

/** Encombrement d'un nœud autour de son centre. */
/** `row` : débord à droite à hauteur de l'icône (pastilles comprises). */
export interface Foot { top: number; bottom: number; left: number; right: number; row: number }

export interface RouteCtx {
  pos: Record<string, { x: number; y: number }>;
  shown: ReadonlySet<string>;
  foot: (id: string) => Foot;
  /** Nœuds de la colonne supervision et reprise. */
  side: ReadonlySet<string>;
  /** Abscisse du tronc vertical qui longe la colonne de droite. */
  trunk: number;
}

/** Demi-largeur de l'icône : les liaisons latérales en partent. */
export const ICON_HALF = 24;
const GAP = 3;
const CORRIDOR = 11;

/** Boîte occupée par un nœud affiché. */
function boxOf(ctx: RouteCtx, id: string): Box {
  const p = ctx.pos[id];
  const f = ctx.foot(id);
  return { x: p.x - f.left, y: p.y - f.top, w: f.left + f.right, h: f.top + f.bottom };
}

function obstacles(ctx: RouteCtx, except: readonly string[]): Box[] {
  const out: Box[] = [];
  for (const id of ctx.shown) if (!except.includes(id)) out.push(boxOf(ctx, id));
  return out;
}

const crossV = (bs: Box[], x: number, y0: number, y1: number) => {
  const [a, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  return bs.some((r) => x > r.x - 4 && x < r.x + r.w + 4 && b > r.y && a < r.y + r.h);
};
const crossH = (bs: Box[], y: number, x0: number, x1: number) => {
  const [a, b] = x0 < x1 ? [x0, x1] : [x1, x0];
  return bs.some((r) => y > r.y - 4 && y < r.y + r.h + 4 && b > r.x && a < r.x + r.w);
};

/** Abscisses libres entre les colonnes de nœuds, du plus proche au plus éloigné de `near`. */
function gutters(ctx: RouteCtx, near: number): number[] {
  const xs = [...new Set([...ctx.shown].map((id) => Math.round(ctx.pos[id].x)))].sort((a, b) => a - b);
  const g: number[] = [];
  for (let i = 0; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > 60) g.push((xs[i] + xs[i + 1]) / 2);
  if (xs.length) g.push(xs[0] - 80, xs[xs.length - 1] + 80);
  return g.sort((a, b) => Math.abs(a - near) - Math.abs(b - near));
}

/** Toujours 6 points : départ, 4 coudes, arrivée. Les coudes en trop sont repliés au départ. */
const pad = (pts: Pt[]): Pt[] => {
  const out = [...pts];
  while (out.length < 6) out.unshift(out[0]);
  return out;
};

/** Tronçon d'un nœud à l'autre. */
export function routeSegment(ctx: RouteCtx, a: string, b: string): Pt[] {
  const A = ctx.pos[a];
  const B = ctx.pos[b];
  const fa = ctx.foot(a);
  const fb = ctx.foot(b);
  const obs = obstacles(ctx, [a, b]);

  // Colonne de droite : on rejoint le tronc par le couloir sous le nœud de départ.
  if (ctx.side.has(b) && ctx.side.has(a)) {
    const down = B.y > A.y;
    return pad([[A.x, down ? A.y + fa.bottom + GAP : A.y - fa.top - GAP], [B.x, down ? B.y - fb.top - GAP : B.y + fb.bottom + GAP]]);
  }
  if (ctx.side.has(b)) {
    const y1 = A.y + fa.bottom + CORRIDOR;
    return pad([[A.x, A.y + fa.bottom + GAP], [A.x, y1], [ctx.trunk, y1], [ctx.trunk, B.y], [B.x - ICON_HALF - GAP, B.y]]);
  }

  // Même rangée : en ligne droite si rien ne s'interpose, sinon par-dessous.
  if (Math.abs(B.y - A.y) < 6) {
    const dir = Math.sign(B.x - A.x) || 1;
    const x0 = A.x + dir * ICON_HALF;
    const x1 = B.x - dir * ICON_HALF;
    const facing = dir > 0 ? fa.row : fb.row; // pastilles entre les deux icônes
    if (dir * (x1 - x0) > 8 && facing <= ICON_HALF + 2 && !crossH(obs, A.y, A.x + dir * ICON_HALF, B.x - dir * ICON_HALF)) {
      return pad([[A.x + dir * (ICON_HALF + GAP), A.y], [B.x - dir * (ICON_HALF + GAP), B.y]]);
    }
    const yU = Math.max(A.y + fa.bottom, B.y + fb.bottom) + CORRIDOR;
    return pad([[A.x, A.y + fa.bottom + GAP], [A.x, yU], [B.x, yU], [B.x, B.y + fb.bottom + GAP]]);
  }

  const down = B.y > A.y;
  const p0: Pt = [A.x, down ? A.y + fa.bottom + GAP : A.y - fa.top - GAP];
  const p1: Pt = [B.x, down ? B.y - fb.top - GAP : B.y + fb.bottom + GAP];
  const yA = down ? A.y + fa.bottom + CORRIDOR : A.y - fa.top - CORRIDOR;
  const yB = down ? B.y - fb.top - CORRIDOR : B.y + fb.bottom + CORRIDOR;

  if (Math.abs(A.x - B.x) < 4 && !crossV(obs, A.x, p0[1], p1[1])) return pad([p0, [p1[0], p1[1]]]);
  // Coude près de l'arrivée, puis coude près du départ.
  if (!crossV(obs, A.x, p0[1], yB) && !crossH(obs, yB, A.x, B.x)) return pad([p0, [A.x, yB], [B.x, yB], p1]);
  if (!crossV(obs, B.x, yA, p1[1]) && !crossH(obs, yA, A.x, B.x)) return pad([p0, [A.x, yA], [B.x, yA], p1]);
  // Sinon : par l'espace libre entre deux colonnes.
  for (const gx of gutters(ctx, (A.x + B.x) / 2)) {
    if (!crossV(obs, gx, yA, yB) && !crossH(obs, yA, A.x, gx) && !crossH(obs, yB, gx, B.x)) return [p0, [A.x, yA], [gx, yA], [gx, yB], [B.x, yB], p1];
  }
  return pad([p0, [A.x, yB], [B.x, yB], p1]);
}

/** Tracé d'un chemin de nœuds ; un nœud intermédiaire absent donne un tronçon replié. */
export function routePath(ctx: RouteCtx, path: readonly string[]): Pt[][] {
  const segs: Pt[][] = [];
  let cur = path[0];
  for (let i = 1; i < path.length; i++) {
    const id = path[i];
    if (i < path.length - 1 && !ctx.shown.has(id)) {
      const p = ctx.pos[cur];
      segs.push(Array.from({ length: 6 }, () => [p.x, p.y] as Pt));
      continue;
    }
    segs.push(routeSegment(ctx, cur, id));
    cur = id;
  }
  return segs;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Chemin SVG à coins arrondis ; structure fixe pour 6 points (M, 4 × L Q, L). */
export function roundedD(pts: readonly Pt[], r = 7): string {
  let d = `M ${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(x - px, y - py);
    const l2 = Math.hypot(nx - x, ny - y);
    const rr = l1 < 0.5 || l2 < 0.5 ? 0 : Math.min(r, l1 / 2, l2 / 2);
    const ax = rr ? x - ((x - px) / l1) * rr : x;
    const ay = rr ? y - ((y - py) / l1) * rr : y;
    const bx = rr ? x + ((nx - x) / l2) * rr : x;
    const by = rr ? y + ((ny - y) / l2) * rr : y;
    d += ` L ${r1(ax)} ${r1(ay)} Q ${r1(x)} ${r1(y)} ${r1(bx)} ${r1(by)}`;
  }
  const l = pts[pts.length - 1];
  return `${d} L ${r1(l[0])} ${r1(l[1])}`;
}
