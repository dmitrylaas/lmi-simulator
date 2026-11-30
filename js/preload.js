/*
 * LMI Simulator — Synchronous Preload (Theme, System Locale & Scroll Reset before First Paint)
 * Синхронная предзагрузка темы, языка системы и сброса прокрутки до первой отрисовки страницы
 */
"use strict";

(function () {
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }
  var dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  var primaryLang = (Array.isArray(navigator.languages) && navigator.languages[0]) || navigator.language || "en";
  document.documentElement.lang = String(primaryLang).toLowerCase().indexOf("ru") === 0 ? "ru" : "en";
})();
