/**
 * Zoom et déplacement au doigt (vue réseau sur petit écran). Le schéma tient d'abord
 * entier dans le cadre ; on pince pour zoomer, on glisse pour se déplacer une fois
 * zoomé, un double appui revient à la vue d'ensemble. Sans zoom, le défilement
 * vertical de la page reste libre.
 */
export function attachPanZoom(
  host: HTMLElement,
  target: SVGSVGElement | HTMLElement,
  opts: { signal: AbortSignal; resetLabel: string; motion: boolean; /** Zoom à la première ouverture (téléphone : le schéma entier serait illisible). */ initialZoom?: () => number },
) {
  const MAX = 3.5;
  let s = 1;
  let x = 0;
  let y = 0;
  const pts = new Map<number, { x: number; y: number }>();
  let start: { s: number; x: number; y: number; d: number; cx: number; cy: number } | null = null;
  let lastTap = 0;
  let moved = false;

  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "topo-zoom-reset";
  reset.textContent = opts.resetLabel;
  reset.hidden = true;
  host.append(reset);
  reset.addEventListener("click", () => { touched = true; set(1, 0, 0, true); }, { signal: opts.signal });
  /** Le visiteur a déjà zoomé ou dézoomé : on ne lui impose plus rien. */
  let touched = false;
  const centerOn = (z: number) => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    set(z, (w - w * z) / 2, (h - h * z) / 2);
  };
  // Première ouverture du cadre (il est masqué tant que la vue Réseau n'est pas choisie).
  const firstShow = new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    firstShow.disconnect();
    const z = opts.initialZoom?.() ?? 1;
    if (!touched && z > 1) centerOn(z);
  });
  firstShow.observe(host);
  opts.signal.addEventListener("abort", () => firstShow.disconnect());

  target.style.transformOrigin = "0 0";

  function clamp() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    const minX = Math.min(0, w - w * s);
    const minY = Math.min(0, h - h * s);
    x = Math.min(0, Math.max(minX, x));
    y = Math.min(0, Math.max(minY, y));
  }

  function set(ns: number, nx: number, ny: number, animate = false) {
    s = Math.min(MAX, Math.max(1, ns));
    x = nx;
    y = ny;
    clamp();
    target.style.transition = animate && opts.motion ? "transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)" : "";
    target.style.transform = s === 1 ? "" : `translate(${x}px, ${y}px) scale(${s})`;
    host.toggleAttribute("data-zoomed", s > 1);
    reset.hidden = s === 1;
  }

  const local = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  host.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || (e.target as Element).closest("button")) return;
    pts.set(e.pointerId, local(e));
    moved = false;
    touched = true;
    begin();
  }, { signal: opts.signal });

  host.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, local(e));
    const [a, b] = [...pts.values()];
    if (b) {
      // Pincement : le point entre les deux doigts reste sous les doigts.
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ns = Math.min(MAX, Math.max(1, (start.s * d) / start.d));
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const k = ns / start.s;
      set(ns, cx - (start.cx - start.x) * k, cy - (start.cy - start.y) * k);
      moved = true;
      e.preventDefault();
    } else if (s > 1) {
      set(s, start.x + (a.x - start.cx), start.y + (a.y - start.cy));
      if (Math.abs(a.x - start.cx) + Math.abs(a.y - start.cy) > 6) moved = true;
      e.preventDefault();
    }
  }, { signal: opts.signal });

  const end = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size) return begin();
    start = null;
    if (moved) {
      // Un déplacement ne doit pas ouvrir la brique sous le doigt.
      const block = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      host.addEventListener("click", block, { capture: true, once: true });
      setTimeout(() => { moved = false; host.removeEventListener("click", block, { capture: true }); }, 350);
      return;
    }
    const now = performance.now();
    if (now - lastTap < 300) {
      const p = local(e);
      // Double appui : zoom ×2 sur le point touché, ou retour à la vue d'ensemble.
      if (s > 1) set(1, 0, 0, true);
      else set(2, p.x - p.x * 2, p.y - p.y * 2, true);
      lastTap = 0;
    } else lastTap = now;
  };
  host.addEventListener("pointerup", end, { signal: opts.signal });
  host.addEventListener("pointercancel", end, { signal: opts.signal });

  function begin() {
    const [a, b] = [...pts.values()];
    start = b
      ? { s, x, y, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }
      : { s, x, y, d: 1, cx: a.x, cy: a.y };
  }

  /** Centre un élément du schéma dans le cadre, au zoom `minZoom` au moins (suivi d'une attaque). */
  function focusOn(el: Element, minZoom: number) {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const z = Math.max(s, minZoom);
    const r = el.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    // Position de l'élément dans le repère non zoomé du cadre.
    const cx = (r.left + r.width / 2 - hr.left - x) / s;
    const cy = (r.top + r.height / 2 - hr.top - y) / s;
    set(z, w / 2 - cx * z, h / 2 - cy * z, true);
  }

  return { reset: () => set(1, 0, 0, true), focusOn };
}
