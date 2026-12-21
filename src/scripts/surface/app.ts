/**
 * Audit de surface exposée : formulaire, exécution de l'audit (DoH depuis le navigateur) et rendu du rapport.
 * Le domaine analysé voyage dans le fragment de l'URL (#d=…), jamais envoyé au serveur du site.
 * Tout le texte issu du DNS est inséré par textContent (jamais en HTML).
 */
import { onPageLoad } from "../../lib/page-lifecycle";
import { runAudit, type Phase } from "../../lib/surface/audit";
import { ui, type SurfaceUi } from "../../lib/surface/i18n";
import { normalizeDomain } from "../../lib/surface/parse";
import { globalScore, grade, priorities } from "../../lib/surface/score";
import type { Category, Finding, Lang, Report } from "../../lib/surface/types";

type Child = Node | string | null | undefined | false;
function h(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c) el.append(c);
  return el;
}
const fmt = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

onPageLoad((signal) => {
  const root = document.querySelector<HTMLElement>("[data-surface]");
  if (!root) return;
  const lang = (root.dataset.lang === "en" ? "en" : "fr") as Lang;
  const T = ui(lang);
  const form = root.querySelector<HTMLFormElement>("[data-form]")!;
  const input = form.querySelector<HTMLInputElement>("input")!;
  const btn = form.querySelector<HTMLButtonElement>("[data-run]")!;
  const msg = root.querySelector<HTMLElement>("[data-msg]")!;
  const out = root.querySelector<HTMLElement>("[data-out]")!;
  let run = 0;

  const fromHash = () => {
    const m = location.hash.match(/^#d=([^&]{1,253})$/);
    return m ? decodeURIComponent(m[1]) : "";
  };

  async function analyse(raw: string, push: boolean) {
    const n = normalizeDomain(raw);
    if (!n) {
      msg.textContent = T.invalid;
      msg.dataset.kind = "error";
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    input.removeAttribute("aria-invalid");
    input.value = n.domain;
    if (push) history.replaceState(history.state, "", `#d=${encodeURIComponent(n.domain)}`);
    const id = ++run;
    btn.disabled = true;
    btn.textContent = T.running;
    msg.dataset.kind = "";
    msg.textContent = n.strippedWww ? fmt(T.wwwNote, { d: n.domain }) : "";
    out.hidden = false;
    out.replaceChildren(progress(T));
    try {
      const report = await runAudit(n.domain, {
        onPhase: (p, q) => id === run && markPhase(out, p, q, T),
      });
      if (id !== run || signal.aborted) return;
      if ("nx" in report) {
        out.hidden = true;
        msg.dataset.kind = "error";
        msg.textContent = fmt(T.nx, { d: n.domain });
      } else {
        out.replaceChildren(render(report, T, lang));
        out.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
        out.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      }
    } catch {
      if (id !== run) return;
      out.hidden = true;
      msg.dataset.kind = "error";
      msg.textContent = T.failed;
    } finally {
      if (id === run) {
        btn.disabled = false;
        btn.textContent = T.run;
      }
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    analyse(input.value, true);
  }, { signal });

  out.addEventListener("click", async (e) => {
    const target = e.target as HTMLElement;
    const share = target.closest<HTMLButtonElement>("[data-share]");
    if (share) {
      try {
        await navigator.clipboard.writeText(location.href);
        share.textContent = T.copied;
        setTimeout(() => (share.textContent = T.share), 2000);
      } catch {
        /* presse-papiers refusé : le lien reste dans la barre d'adresse */
      }
    }
    if (target.closest("[data-again]")) {
      history.replaceState(history.state, "", location.pathname);
      out.hidden = true;
      out.replaceChildren();
      msg.textContent = "";
      input.value = "";
      input.focus();
      window.scrollTo({ top: 0 });
    }
  }, { signal });

  window.addEventListener("hashchange", () => {
    const d = fromHash();
    if (d && d !== input.value) analyse(d, false);
  }, { signal });

  const initial = fromHash();
  if (initial) analyse(initial, false);
});

function progress(T: SurfaceUi): HTMLElement {
  return h("div", { class: "srf-progress", "data-progress": "" },
    h("ol", {},
      h("li", { "data-phase": "dns" }, T.phaseDns),
      h("li", { "data-phase": "mail" }, T.phaseMail),
      h("li", { "data-phase": "sub" }, T.phaseSub),
      h("li", { "data-phase": "web" }, T.phaseWeb),
    ),
    h("p", { class: "srf-count", "data-count": "" }),
  );
}

function markPhase(out: HTMLElement, p: Phase, q: number, T: SurfaceUi) {
  const items = [...out.querySelectorAll<HTMLElement>("[data-phase]")];
  const i = items.findIndex((x) => x.dataset.phase === p);
  items.forEach((x, k) => (x.dataset.state = k < i ? "done" : k === i ? "active" : ""));
  const c = out.querySelector<HTMLElement>("[data-count]");
  if (c) c.textContent = fmt(T.queries, { n: q });
}

const CATS: { id: Category; key: "catDns" | "catMail" | "catWeb" | "catExposure" }[] = [
  { id: "dns", key: "catDns" },
  { id: "mail", key: "catMail" },
  { id: "exposure", key: "catExposure" },
  { id: "web", key: "catWeb" },
];

function render(rep: Report, T: SurfaceUi, lang: Lang): DocumentFragment {
  const frag = document.createDocumentFragment();
  const { score, byCat, capped } = globalScore(rep.findings);
  const g = grade(score);

  // Synthèse : note, lettre, catégories.
  const summary = h("div", { class: "srf-summary" },
    h("div", { class: "srf-grade", "data-grade": g },
      h("span", { class: "srf-letter" }, g),
      h("span", { class: "srf-score" }, h("b", {}, String(score)), "/100"),
    ),
    h("div", { class: "srf-sum-txt" },
      h("h2", { tabindex: "-1" }, rep.domain),
      h("p", { class: "srf-meta" }, fmt(T.queries, { n: rep.queries }), rep.errors ? ` · ${fmt(T.partial, { n: rep.errors })}` : ""),
      capped ? h("p", { class: "srf-capped" }, T.capped) : null,
      rep.unavailable.length ? h("p", { class: "srf-capped", "data-api-down": "" }, fmt(T.apiDown, { cats: rep.unavailable.map((c) => T[CATS.find((x) => x.id === c)!.key]).join(", ") })) : null,
      h("ul", { class: "srf-cats" },
        ...CATS.map((c) => {
          const v = byCat[c.id];
          return h("li", { "data-empty": v === undefined ? "" : "false" },
            h("span", {}, T[c.key]),
            h("span", { class: "srf-bar", "aria-hidden": "true" }, h("i", { style: `width:${v ?? 0}%`, "data-grade": v === undefined ? "" : grade(v) })),
            h("b", {}, v === undefined ? T.unavailable : `${v}`),
          );
        }),
      ),
      h("div", { class: "srf-actions" },
        h("button", { type: "button", "data-share": "" }, T.share),
        h("button", { type: "button", "data-again": "", class: "srf-ghost" }, T.again),
      ),
    ),
  );
  frag.append(summary);

  // Priorités.
  const todo = priorities(rep.findings);
  frag.append(h("h3", { class: "srf-h" }, T.priorities));
  frag.append(todo.length ? h("ol", { class: "srf-list" }, ...todo.map((f, i) => item(f, T, lang, i < 3))) : h("p", { class: "srf-empty" }, T.noPriority));

  // Réussis et informations, repliés.
  const passed = rep.findings.filter((f) => f.status === "pass");
  const infos = rep.findings.filter((f) => f.status === "info");
  if (passed.length) frag.append(h("details", { class: "srf-fold" }, h("summary", {}, fmt(T.passed, { n: passed.length })), h("ul", { class: "srf-list" }, ...passed.map((f) => item(f, T, lang, false)))));
  if (infos.length) frag.append(h("details", { class: "srf-fold" }, h("summary", {}, fmt(T.infos, { n: infos.length })), h("ul", { class: "srf-list" }, ...infos.map((f) => item(f, T, lang, false)))));

  // Inventaire.
  if (rep.inventory.length) {
    frag.append(h("h3", { class: "srf-h" }, T.inventory));
    frag.append(h("dl", { class: "srf-inv" }, ...rep.inventory.flatMap((it) => [h("dt", {}, it.label[lang]), h("dd", {}, ...it.values.map((v) => h("code", {}, typeof v === "string" ? v : v[lang])))])));
  }
  return frag;
}

function item(f: Finding, T: SurfaceUi, lang: Lang, open: boolean): HTMLElement {
  const badge = f.status === "fail" || f.status === "warn" ? T.sev[f.sev] : T.status[f.status];
  const body: Child[] = [
    f.detail ? h("p", {}, f.detail[lang]) : null,
    f.fix && (f.status === "fail" || f.status === "warn") ? h("div", { class: "srf-fix" }, h("b", {}, T.fix), h("pre", {}, f.fix[lang])) : null,
    f.evidence?.length ? h("div", { class: "srf-ev" }, h("b", {}, T.evidence), h("pre", {}, f.evidence.join("\n"))) : null,
  ];
  const hasBody = body.some(Boolean);
  const head = h("span", { class: "srf-item-head" },
    h("span", { class: "srf-badge", "data-status": f.status, "data-sev": f.sev }, badge),
    h("span", { class: "srf-item-title" }, f.title[lang]),
  );
  if (!hasBody) return h("li", { class: "srf-item", "data-status": f.status }, head);
  const d = h("details", open ? { open: "" } : {}, h("summary", {}, head), h("div", { class: "srf-item-body" }, ...body));
  return h("li", { class: "srf-item", "data-status": f.status }, d);
}
