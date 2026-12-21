/**
 * Visite guidée de la première visite : trois bulles au plus, ancrées sur l'élément
 * qu'elles décrivent. Chaque étape avance seule quand le visiteur fait l'action
 * décrite ; « Passer » ferme tout. Elle n'est montrée qu'une fois.
 */

export interface TourStep {
  /** Élément ciblé (mesuré à chaque placement). */
  target: () => HTMLElement | null;
  title: string;
  text: string;
  /** Événement sur `target` qui valide l'étape (sinon : bouton « Suivant » seulement). */
  doneOn?: string;
}

export interface TourLabels {
  next: string;
  skip: string;
  done: string;
  step: string; // « {i} / {n} »
}

export function startTour(steps: TourStep[], labels: TourLabels, signal: AbortSignal, onEnd: () => void, motion: boolean) {
  let i = -1;
  let ring: HTMLElement | null = null;
  const local = new AbortController();
  signal.addEventListener("abort", () => close(false), { once: true });

  const box = document.createElement("div");
  box.className = "cfg-tour";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-live", "polite");
  const count = document.createElement("p");
  count.className = "cfg-tour-count";
  const title = document.createElement("p");
  title.className = "cfg-tour-title";
  const text = document.createElement("p");
  text.className = "cfg-tour-text";
  const foot = document.createElement("div");
  foot.className = "cfg-tour-foot";
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "cfg-tour-skip";
  skip.textContent = labels.skip;
  const next = document.createElement("button");
  next.type = "button";
  next.className = "cfg-tour-next";
  foot.append(skip, next);
  const arrow = document.createElement("span");
  arrow.className = "cfg-tour-arrow";
  box.append(arrow, count, title, text, foot);
  document.body.append(box);

  skip.addEventListener("click", () => close(true));
  next.addEventListener("click", () => go(i + 1));
  addEventListener("resize", place, { signal: local.signal });
  addEventListener("scroll", place, { signal: local.signal, passive: true, capture: true });
  addEventListener("keydown", (e) => { if (e.key === "Escape") close(true); }, { signal: local.signal });

  const phone = matchMedia("(max-width: 699px)");
  /** Surface commune de deux rectangles. */
  const overlap = (a: { left: number; top: number; right: number; bottom: number }, b: DOMRect) =>
    Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

  function place() {
    const t = steps[i]?.target();
    if (!t) return;
    const r = t.getBoundingClientRect();
    if (ring) Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    // Téléphone : bulle fixe en bas de l'écran, elle ne masque pas les commandes du haut.
    box.toggleAttribute("data-docked", phone.matches);
    if (phone.matches) {
      box.style.left = "";
      box.style.top = "";
      // La cible ne doit pas finir sous la bulle.
      const free = innerHeight - box.offsetHeight - 24;
      if (r.bottom > free) scrollBy({ top: r.bottom - free });
      return;
    }
    const bw = box.offsetWidth;
    const bh = box.offsetHeight;
    const cx = Math.min(Math.max(12, r.left + r.width / 2 - bw / 2), innerWidth - bw - 12);
    const cy = Math.min(Math.max(12, r.top + r.height / 2 - bh / 2), innerHeight - bh - 12);
    const spots = [
      { side: "below", left: cx, top: r.bottom + 12 },
      { side: "above", left: cx, top: r.top - bh - 12 },
      { side: "left", left: r.left - bw - 14, top: cy },
      { side: "right", left: r.right + 14, top: cy },
    ].filter((p) => p.left >= 8 && p.top >= 8 && p.left + bw <= innerWidth - 8 && p.top + bh <= innerHeight - 8);
    // Les cibles des autres étapes restent visibles : on garde l'emplacement qui en couvre le moins.
    const avoid = steps.map((st, k) => (k === i ? null : st.target()?.getBoundingClientRect())).filter((x): x is DOMRect => !!x);
    const cost = (p: { left: number; top: number }) => avoid.reduce((sum, a) => sum + overlap({ left: p.left, top: p.top, right: p.left + bw, bottom: p.top + bh }, a), 0);
    const best = spots.length ? spots.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : { side: "below", left: cx, top: Math.min(r.bottom + 12, innerHeight - bh - 12) };
    box.style.left = `${best.left}px`;
    box.style.top = `${best.top}px`;
    box.dataset.side = best.side;
    const vertical = best.side === "below" || best.side === "above";
    arrow.style.left = vertical ? `${Math.min(Math.max(16, r.left + r.width / 2 - best.left), bw - 16)}px` : "";
    arrow.style.top = vertical ? "" : `${Math.min(Math.max(16, r.top + r.height / 2 - best.top), bh - 16)}px`;
  }

  let stepCtl: AbortController | null = null;
  function go(n: number) {
    stepCtl?.abort();
    if (n >= steps.length) return close(true);
    i = n;
    const s = steps[i];
    const t = s.target();
    if (!t) return go(i + 1);
    count.textContent = labels.step.replace("{i}", String(i + 1)).replace("{n}", String(steps.length));
    title.textContent = s.title;
    text.textContent = s.text;
    next.textContent = i === steps.length - 1 ? labels.done : labels.next;
    ring ??= Object.assign(document.createElement("span"), { className: "cfg-tour-ring" });
    if (!ring.isConnected) document.body.append(ring);
    t.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "auto" });
    box.classList.remove("is-in");
    void box.offsetWidth;
    place();
    box.classList.add("is-in");
    if (s.doneOn) {
      stepCtl = new AbortController();
      t.addEventListener(s.doneOn, () => setTimeout(() => go(i + 1), 350), { once: true, signal: stepCtl.signal });
    }
  }

  function close(persist: boolean) {
    stepCtl?.abort();
    local.abort();
    box.remove();
    ring?.remove();
    if (persist) onEnd();
  }

  // Première bulle après 3 s sans action : le visiteur regarde d'abord la page.
  let idle = 0;
  const arm = () => {
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      if (signal.aborted || i >= 0) return;
      waitCtl.abort();
      go(0);
    }, 3000);
  };
  const waitCtl = new AbortController();
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, arm, { signal: waitCtl.signal, passive: true });
  signal.addEventListener("abort", () => { clearTimeout(idle); waitCtl.abort(); }, { once: true });
  arm();
}
