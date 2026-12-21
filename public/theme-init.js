/*
 * Mode jour/nuit, chargé en tête de <head> (fichier externe : la CSP interdit les scripts en ligne).
 * Pose data-theme sur <html> avant le premier rendu : pas d'éclair blanc en mode nuit.
 * Choix mémorisé (localStorage) prioritaire, sinon préférence système, suivie en direct.
 * Le routeur client d'Astro remplace les attributs de <html> à chaque navigation : on les repose.
 */
(function () {
  var KEY = "theme";
  var root = document.documentElement;
  var media = window.matchMedia("(prefers-color-scheme: dark)");
  var stored = function () {
    try { var v = localStorage.getItem(KEY); return v === "dark" || v === "light" ? v : null; } catch (e) { return null; }
  };
  var current = function () { return stored() || (media.matches ? "dark" : "light"); };
  var apply = function (theme) {
    root.setAttribute("data-theme", theme);
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", String(theme === "dark"));
  };
  window.__setTheme = function (theme) {
    try { localStorage.setItem(KEY, theme); } catch (e) {}
    root.setAttribute("data-theme-switching", "");
    apply(theme);
    setTimeout(function () { root.removeAttribute("data-theme-switching"); }, 400);
    document.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
  };
  apply(current());
  media.addEventListener("change", function () {
    if (stored()) return;
    apply(current());
    document.dispatchEvent(new CustomEvent("themechange", { detail: current() }));
  });
  // Nouvelle page via le routeur client : avant la permutation (pas d'éclair), puis boutons à jour.
  document.addEventListener("astro:before-swap", function (e) { e.newDocument.documentElement.setAttribute("data-theme", current()); });
  document.addEventListener("astro:after-swap", function () { apply(current()); });
  document.addEventListener("DOMContentLoaded", function () { apply(current()); });
})();
