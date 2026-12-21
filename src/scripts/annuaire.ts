/**
 * Annuaire des outils : recherche plein texte (MiniSearch), besoins, facettes, panneau de fiche.
 *
 * Les cartes sont rendues côté serveur, rangées par besoin (lisible sans JS). Ce script :
 * - en mode « parcours » (ni recherche ni besoin choisi) masque les cartes filtrées dans leurs sections ;
 * - en mode « liste » (recherche ou besoin) déplace les cartes retenues dans une liste unique,
 *   triées par pertinence, puis les remet à leur place au retour au parcours ;
 * - tient l'état dans l'URL (?q=&need=&posture=…&t=) pour qu'une recherche se partage.
 * Aucun HTML n'est construit à partir des données : textContent et createElement uniquement.
 */
import MiniSearch from "minisearch";
import { onPageLoad, reducedMotion } from "../lib/page-lifecycle";

type FacetKey = "posture" | "license" | "ui" | "os" | "level" | "tactic";
const FACETS: FacetKey[] = ["posture", "license", "ui", "os", "level", "tactic"];

interface Tool {
  id: string; name: string; cat: string; also: string[]; posture: string; tactic: string[]; level: string;
  ui: string[]; license: string; os: string[]; url: string; keywords: string; alt: string[]; desc: string; top: boolean;
}
interface Data {
  lang: string;
  tools: Tool[];
  labels: Record<"cat", Record<string, { label: string; blurb: string }>> & Record<FacetKey, Record<string, string>>;
  text: Record<string, string>;
  synonyms: Record<string, string[]>;
}

const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Mots vides FR/EN : ignorés à l'indexation comme à la recherche (sinon « mot de passe » trouve tout). */
const STOP = new Set(
  "a au aux avec ce ces d de des du en et l la le les leur ou par pour sa se son sur un une and for in of on or the to with".split(" "),
);
const values = (t: Tool, k: FacetKey): string[] => {
  const v = t[k];
  return Array.isArray(v) ? v : [v];
};

onPageLoad((signal) => {
  const root = document.querySelector<HTMLElement>("[data-dir]");
  const raw = document.getElementById("dir-data")?.textContent;
  if (!root || !raw) return;
  const data = JSON.parse(raw) as Data;
  const byId = new Map(data.tools.map((t) => [t.id, t]));

  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const input = $<HTMLInputElement>("[data-dir-q]");
  const needs = [...root.querySelectorAll<HTMLButtonElement>("[data-need]")];
  const dropdowns = [...root.querySelectorAll<HTMLDetailsElement>("[data-dd]")];
  const boxes = [...root.querySelectorAll<HTMLInputElement>(".dir-facet input")];
  const status = $("[data-dir-status]");
  const reset = $<HTMLButtonElement>("[data-dir-reset]");
  const list = $<HTMLUListElement>("[data-dir-list]");
  const sections = [...root.querySelectorAll<HTMLElement>("[data-section]")];
  const sectionsWrap = $("[data-dir-sections]");
  const focus = $("[data-dir-focus]");
  const empty = $("[data-dir-empty]");
  const panel = $<HTMLDialogElement>("[data-dir-panel]");

  const results = $("[data-dir-results]");
  const cards = new Map<string, HTMLLIElement>();
  const home = new Map<string, HTMLUListElement>();
  const order = new Map<string, number>(); // ordre d'origine : incontournables puis alphabétique
  for (const li of root.querySelectorAll<HTMLLIElement>(".dir-card")) {
    cards.set(li.dataset.id!, li);
    home.set(li.dataset.id!, li.parentElement as HTMLUListElement);
    order.set(li.dataset.id!, order.size);
  }


  // --- Index de recherche --------------------------------------------------------------------
  const search = new MiniSearch<Tool & { catLabel: string; extra: string }>({
    fields: ["name", "keywords", "desc", "catLabel", "extra"],
    storeFields: [],
    processTerm: (term) => {
      const t = fold(term);
      return STOP.has(t) ? null : t;
    },
    searchOptions: {
      boost: { name: 5, catLabel: 3, keywords: 2.5 },
      prefix: true,
      fuzzy: (term) => (term.length > 4 ? 0.2 : false),
      combineWith: "AND",
    },
  });
  search.addAll(
    data.tools.map((t) => ({
      ...t,
      catLabel: [t.cat, ...t.also].map((c) => data.labels.cat[c].label).join(" "),
      extra: [...t.tactic.map((x) => data.labels.tactic[x]), data.labels.posture[t.posture]].join(" "),
    })),
  );

  const catWords = Object.entries(data.labels.cat).map(([id, c]) => [id, fold(c.label).split(/[^a-z0-9]+/)] as const);

  /** Scores par outil pour une requête, synonymes compris (pondérés plus bas). */
  const scores = (q: string): Map<string, number> => {
    const out = new Map<string, number>();
    for (const r of search.search(q)) out.set(r.id as string, r.score);
    const folded = fold(q).trim();
    const extra = new Set<string>();
    for (const [key, syns] of Object.entries(data.synonyms)) {
      if (folded === key || folded.split(/\s+/).includes(key)) syns.forEach((s) => extra.add(s));
    }
    for (const s of extra) {
      for (const r of search.search(s)) {
        out.set(r.id as string, Math.max(out.get(r.id as string) ?? 0, r.score * 0.5));
      }
    }
    // Une requête qui décrit un besoin (« mot de passe », « reverse ») fait remonter les outils
    // dont c'est le besoin principal, avant ceux qui ne font que citer les mêmes mots.
    const needs = new Set<string>();
    for (const phrase of [folded, ...extra]) {
      const terms = phrase.split(/\s+/).filter((t) => t && !STOP.has(t));
      if (!terms.length) continue;
      for (const [id, words] of catWords) if (terms.every((t) => words.some((w) => w.startsWith(t)))) needs.add(id);
    }
    if (needs.size) {
      for (const [id, score] of out) {
        const t = byId.get(id)!;
        out.set(id, score * (needs.has(t.cat) ? 3 : t.also.some((c) => needs.has(c)) ? 1.5 : 1));
      }
    }
    for (const [id, score] of out) if (byId.get(id)!.top) out.set(id, score * 1.15);
    return out;
  };

  // --- État -----------------------------------------------------------------------------------
  const state = { q: "", need: "", f: Object.fromEntries(FACETS.map((k) => [k, new Set<string>()])) as Record<FacetKey, Set<string>> };

  const readUrl = () => {
    const p = new URLSearchParams(location.search);
    state.q = p.get("q") ?? "";
    state.need = data.labels.cat[p.get("need") ?? ""] ? p.get("need")! : "";
    for (const k of FACETS) state.f[k] = new Set((p.get(k) ?? "").split(",").filter((v) => v && data.labels[k][v]));
    return p.get("t");
  };
  const writeUrl = (tool?: string | null) => {
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.need) p.set("need", state.need);
    for (const k of FACETS) if (state.f[k].size) p.set(k, [...state.f[k]].join(","));
    if (tool) p.set("t", tool);
    const qs = p.toString();
    history.replaceState(history.state, "", `${location.pathname}${qs ? `?${qs}` : ""}`);
  };

  const inNeed = (t: Tool, need: string) => !need || t.cat === need || t.also.includes(need);
  const passFacets = (t: Tool, skip?: FacetKey) =>
    FACETS.every((k) => k === skip || state.f[k].size === 0 || values(t, k).some((v) => state.f[k].has(v)));

  // --- Rendu ----------------------------------------------------------------------------------
  const render = () => {
    const q = state.q.trim();
    const sc = q ? scores(q) : null;
    const matchQ = (t: Tool) => !sc || sc.has(t.id);

    const shown = data.tools.filter((t) => matchQ(t) && inNeed(t, state.need) && passFacets(t));
    const shownIds = new Set(shown.map((t) => t.id));

    // Compteurs : chaque option compte les outils retenus si on la cochait (sa propre facette ignorée).
    for (const k of FACETS) {
      const base = data.tools.filter((t) => matchQ(t) && inNeed(t, state.need) && passFacets(t, k));
      for (const box of boxes.filter((b) => b.name === k)) {
        const n = base.filter((t) => values(t, k).includes(box.value)).length;
        box.checked = state.f[k].has(box.value);
        box.disabled = n === 0 && !box.checked;
        box.closest("label")!.querySelector("[data-count]")!.textContent = String(n);
      }
    }
    const forNeeds = data.tools.filter((t) => matchQ(t) && passFacets(t));
    for (const b of needs) {
      const need = b.dataset.need ?? "";
      b.setAttribute("aria-pressed", String(need === state.need));
      const n = forNeeds.filter((t) => inNeed(t, need)).length;
      b.querySelector("[data-count]")!.textContent = String(n);
      b.toggleAttribute("data-empty", n === 0 && need !== state.need);
    }

    const listMode = Boolean(q || state.need);
    if (listMode) {
      const ordered = [...shown].sort((a, b) => {
        if (sc) return (sc.get(b.id) ?? 0) - (sc.get(a.id) ?? 0);
        // Besoin seul : les outils dont c'est le besoin principal d'abord.
        return Number(b.cat === state.need) - Number(a.cat === state.need) || order.get(a.id)! - order.get(b.id)!;
      });
      list.replaceChildren(...ordered.map((t) => cards.get(t.id)!));
      for (const li of cards.values()) li.hidden = false;
    } else {
      for (const [id, li] of cards) {
        if (li.parentElement !== home.get(id)) home.get(id)!.append(li);
        li.hidden = !shownIds.has(id);
      }
      // Ordre d'origine dans chaque section.
      for (const s of sections) {
        const ul = s.querySelector("ul")!;
        const items = [...ul.children] as HTMLElement[];
        items.sort((a, b) => order.get(a.dataset.id!)! - order.get(b.dataset.id!)!).forEach((c) => ul.append(c));
        s.hidden = !shown.some((t) => t.cat === s.dataset.section);
      }
      list.replaceChildren();
    }
    list.hidden = !listMode;
    sectionsWrap.hidden = listMode;

    const cat = state.need ? data.labels.cat[state.need] : null;
    focus.hidden = !cat;
    if (cat) {
      focus.querySelector("[data-focus-title]")!.textContent = cat.label;
      focus.querySelector("[data-focus-icon]")!.setAttribute("href", `#dir-i-${state.need}`);
      focus.querySelector("[data-focus-blurb]")!.textContent = cat.blurb;
    }

    const n = shown.length;
    status.textContent = q
      ? fill(data.text.countQuery, { n, s: n > 1 ? "s" : "", q })
      : fill(data.text.count, { n, s: n > 1 ? "s" : "" });
    empty.hidden = n > 0;

    const active = FACETS.reduce((sum, k) => sum + state.f[k].size, 0);
    for (const dd of dropdowns) {
      const size = state.f[dd.dataset.dd as FacetKey].size;
      const badge = dd.querySelector<HTMLElement>("[data-dd-count]")!;
      badge.hidden = size === 0;
      badge.textContent = String(size);
      dd.toggleAttribute("data-active", size > 0);
    }
    reset.hidden = !(q || state.need || active);
  };

  // --- Panneau --------------------------------------------------------------------------------
  const svgNS = "http://www.w3.org/2000/svg";
  const icon = (cat: string) => {
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(svgNS, "use");
    use.setAttribute("href", `#dir-i-${cat}`);
    svg.append(use);
    return svg;
  };

  const openPanel = (id: string, push = true) => {
    const t = byId.get(id);
    if (!t) return;
    const cat = panel.querySelector("[data-panel-cat]")!;
    cat.replaceChildren(icon(t.cat), document.createTextNode(data.labels.cat[t.cat].label));
    panel.querySelector("[data-panel-title]")!.textContent = t.name;
    panel.querySelector<HTMLElement>("[data-panel-top]")!.hidden = !t.top;
    panel.querySelector("[data-panel-desc]")!.textContent = t.desc;
    const link = panel.querySelector<HTMLAnchorElement>("[data-panel-link]")!;
    link.href = t.url;

    const facts = panel.querySelector("[data-panel-facts]")!;
    const rows: [string, string[]][] = [
      [data.text.posture, [data.labels.posture[t.posture]]],
      [data.text.license, [data.labels.license[t.license]]],
      [data.text.level, [data.labels.level[t.level]]],
      [data.text.ui, t.ui.map((v) => data.labels.ui[v])],
      [data.text.os, t.os.map((v) => data.labels.os[v])],
      [data.text.attack, t.tactic.map((v) => data.labels.tactic[v])],
    ];
    facts.replaceChildren(
      ...rows.filter(([, v]) => v.length).flatMap(([k, v]) => {
        const dt = document.createElement("dt");
        dt.textContent = k;
        const dd = document.createElement("dd");
        for (const item of v) {
          const s = document.createElement("span");
          s.textContent = item;
          dd.append(s);
        }
        return [dt, dd];
      }),
    );

    const altWrap = panel.querySelector<HTMLElement>("[data-panel-alt-wrap]")!;
    const alt = panel.querySelector("[data-panel-alt]")!;
    const alts = t.alt.map((a) => byId.get(a)).filter((a): a is Tool => Boolean(a));
    altWrap.hidden = alts.length === 0;
    alt.replaceChildren(
      ...alts.map((a) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.alt = a.id;
        const name = document.createElement("strong");
        name.textContent = a.name;
        const lic = document.createElement("span");
        lic.textContent = data.labels.license[a.license];
        b.append(name, lic);
        li.append(b);
        return li;
      }),
    );

    if (!panel.open) panel.showModal();
    panel.querySelector(".dir-panel-inner")!.scrollTop = 0;
    if (push) writeUrl(id);
  };

  const closePanel = () => {
    if (panel.open) panel.close();
  };

  // --- Événements -----------------------------------------------------------------------------
  let timer = 0;
  input.addEventListener(
    "input",
    () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        state.q = input.value;
        render();
        writeUrl();
      }, 80);
    },
    { signal },
  );
  input.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && input.value) {
        e.preventDefault();
        input.value = "";
        state.q = "";
        render();
        writeUrl();
      }
    },
    { signal },
  );

  /** Après un changement de besoin ou de filtre, revient en haut des résultats si on les a dépassés. */
  const toResults = () => {
    if (results.getBoundingClientRect().top < 0) results.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth" });
  };

  for (const b of needs) {
    b.addEventListener(
      "click",
      () => {
        const need = b.dataset.need ?? "";
        state.need = state.need === need ? "" : need;
        render();
        writeUrl();
        toResults();
      },
      { signal },
    );
  }

  for (const box of boxes) {
    box.addEventListener(
      "change",
      () => {
        const set = state.f[box.name as FacetKey];
        if (box.checked) set.add(box.value);
        else set.delete(box.value);
        render();
        writeUrl();
        toResults();
      },
      { signal },
    );
  }

  reset.addEventListener(
    "click",
    () => {
      state.q = "";
      state.need = "";
      for (const k of FACETS) state.f[k].clear();
      input.value = "";
      render();
      writeUrl();
      input.focus();
    },
    { signal },
  );

  // Clic sur une carte : ouvre la fiche (Ctrl/Cmd/clic milieu gardent le lien vers le site officiel).
  root.addEventListener(
    "click",
    (e) => {
      const target = e.target as HTMLElement;
      const altBtn = target.closest<HTMLButtonElement>("[data-alt]");
      if (altBtn) {
        openPanel(altBtn.dataset.alt!);
        return;
      }
      if (target.closest("[data-panel-close]")) {
        closePanel();
        return;
      }
      const card = target.closest<HTMLElement>(".dir-card");
      if (!card) return;
      const me = e as MouseEvent;
      if (me.metaKey || me.ctrlKey || me.shiftKey || me.button !== 0) return;
      e.preventDefault();
      openPanel(card.dataset.id!);
    },
    { signal },
  );

  // Menus de filtres : un seul ouvert à la fois, fermés au clic extérieur et par Échap.
  for (const dd of dropdowns) {
    dd.addEventListener(
      "toggle",
      () => {
        if (dd.open) for (const other of dropdowns) if (other !== dd) other.open = false;
      },
      { signal },
    );
  }
  document.addEventListener(
    "click",
    (e) => {
      for (const dd of dropdowns) if (dd.open && !dd.contains(e.target as Node)) dd.open = false;
    },
    { signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      const open = dropdowns.find((dd) => dd.open);
      if (open) {
        open.open = false;
        open.querySelector("summary")!.focus();
      }
    },
    { signal },
  );

  // Clic sur le fond du dialogue : fermeture.
  panel.addEventListener(
    "click",
    (e) => {
      if (e.target === panel) closePanel();
    },
    { signal },
  );
  panel.addEventListener("close", () => writeUrl(), { signal });

  // « / » place le curseur dans la recherche (hors champ de saisie).
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (panel.open) return;
      e.preventDefault();
      input.focus();
      input.select();
    },
    { signal },
  );

  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    closePanel();
  });

  // --- Démarrage ------------------------------------------------------------------------------
  const initialTool = readUrl();
  input.value = state.q;
  render();
  root.dataset.ready = "";
  if (initialTool && byId.has(initialTool)) openPanel(initialTool, false);
});
