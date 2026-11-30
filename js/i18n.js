/*
 * LMI Simulator — Localization & Safe Math Subscript/Superscript Renderer
 * Локализация по языку системы (RU / EN) и безопасный DOM-рендерер индексов (sub/sup)
 */
"use strict";

function detectSystemLocale() {
  const langs = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language || navigator.userLanguage || "en"];
  const primary = String(langs[0] || "en").toLowerCase();
  return primary.startsWith("ru") ? "ru" : "en";
}

const ACTIVE_LOCALE_CODE = detectSystemLocale();
const ACTIVE_DICT = (window.LMI_LOCALES && window.LMI_LOCALES[ACTIVE_LOCALE_CODE])
  || (window.LMI_LOCALES && window.LMI_LOCALES.en)
  || {};

document.documentElement.lang = ACTIVE_LOCALE_CODE;

// Lookup localized string and interpolate {placeholder} parameters
// Поиск локализованной строки с подстановкой параметров {ключ}
function t(key, params) {
  let str = Object.prototype.hasOwnProperty.call(ACTIVE_DICT, key)
    ? ACTIVE_DICT[key]
    : (window.LMI_LOCALES && window.LMI_LOCALES.en && window.LMI_LOCALES.en[key]) || key;
  if (params) {
    str = str.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => (
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    ));
  }
  return str;
}

// Convert LaTeX-like _{sub}, ^{sup}, and newline tokens into safe DOM nodes (DOM API only)
// Преобразование разметки _{индекс}, ^{степень} и переносов \n в безопасные DOM-узлы <sub>/<sup>/<br>
function buildMathFragment(rawText) {
  const frag = document.createDocumentFragment();
  const re = /_\{([^}]+)\}|\^\{([^}]+)\}|\n/g;
  let lastIdx = 0;
  let m;
  while ((m = re.exec(rawText)) !== null) {
    if (m.index > lastIdx) {
      frag.appendChild(document.createTextNode(rawText.slice(lastIdx, m.index)));
    }
    if (m[0] === "\n") {
      frag.appendChild(document.createElement("br"));
    } else {
      const tag = m[1] !== undefined ? "sub" : "sup";
      const node = document.createElement(tag);
      node.textContent = m[1] !== undefined ? m[1] : m[2];
      frag.appendChild(node);
    }
    lastIdx = re.lastIndex;
  }
  if (lastIdx < rawText.length) {
    frag.appendChild(document.createTextNode(rawText.slice(lastIdx)));
  }
  return frag;
}

// Render math-formatted string into element with change caching for 60 FPS updates
// Отрисовка текста с индексами в DOM-элемент с кэшированием для работы на 60 FPS
function setMathText(el, rawText) {
  if (!el) return;
  const text = String(rawText);
  if (el.dataset.mathCache === text) return;
  el.dataset.mathCache = text;
  el.replaceChildren(buildMathFragment(text));
}

function setPlainText(el, rawText) {
  if (!el) return;
  const text = String(rawText);
  if (el.textContent !== text) {
    el.textContent = text;
  }
}

// Populate all static data-i18n* attributes in index.html on startup
// Заполнение всех статических подписей интерфейса по атрибутам data-i18n* при старте
function applyStaticTranslations() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });

  document.querySelectorAll("[data-i18n-math]").forEach((el) => {
    const key = el.getAttribute("data-i18n-math");
    if (key) setMathText(el, t(key));
  });

  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (key) el.setAttribute("title", t(key));
  });

  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (key) el.setAttribute("aria-label", t(key));
  });
}

function getCraneDisplayName(classId, safetySystem) {
  if (safetySystem === "LICCON" && CRANE_CLASSES[classId] && CRANE_CLASSES[classId].workZoneDeg < 360) {
    const licconKey = `crane.${classId}.liccon`;
    if (Object.prototype.hasOwnProperty.call(ACTIVE_DICT, licconKey)) {
      return t(licconKey);
    }
  }
  return t(`crane.${classId}`);
}
