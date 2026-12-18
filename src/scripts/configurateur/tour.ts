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

  function place() {
    const t = steps[i]?.target();
    if (!t) return;
    const r = t.getBoundingClientRect();
    const bw = box.offsetWidth;
    const bh = box.offsetHeight;
    const below = r.bottom + bh + 18 < innerHeight;
    const left = Math.min(Math.max(12, r.left + r.width / 2 - bw / 2), innerWidth - bw - 12);
    const top = below ? r.bottom + 12 : Math.max(12, r.top - bh - 12);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.dataset.side = below ? "below" : "above";
    arrow.style.left = `${Math.min(Math.max(16, r.left + r.width / 2 - left), bw - 16)}px`;
    if (ring) Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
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

  // Laisse l'entrée du configurateur se jouer avant la première bulle.
  setTimeout(() => { if (!signal.aborted) go(0); }, motion ? 900 : 100);
}
