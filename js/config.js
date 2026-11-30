/*
 * LMI Simulator — Configuration, Physical Constants & Crane Specifications
 * Конфигурация сайта, физические константы, паспортные данные кранов и таблицы нормативов
 */
"use strict";

const SITE_CONFIG = {
  startYear: 2026,
  minDesktopWidth: 768
};

// Hydraulic cylinder efficiency (GOST 16514-96) and aerodynamic constants (GOST 1451-77)
// КПД гидроцилиндра (ГОСТ 16514-96) и аэродинамические константы ветра (ГОСТ 1451-77)
const HYDRAULIC_ETA = 0.93;
const AIR_DENSITY_GOST = 1.225;
const CX_BOOM_GOST = 1.4;
const CX_CARGO_GOST = 1.2;
const GRAVITY = 9.81;

// Physical cargo, sling, and hook block dimensions (m) — 1:1 with 2D schematic rendering
// Физические габариты груза, строп и крюковой подвески (м) — масштаб 1:1 со схемой
const CARGO_WIDTH_M = 0.90;
const CARGO_HALF_W_M = 0.45;
const SLING_H_M = 0.75;
const CARGO_BOX_H_M = 0.55;
const CARGO_HEIGHT_M = SLING_H_M + CARGO_BOX_H_M;
const HOOK_W_M = 0.28;
const HOOK_H_M = 0.45;

// Reference windward cargo area [mass (t), area (m^2)] per GOST 1451-77, Table 6
// Расчётная наветренная площадь груза [масса (т), площадь (м²)] по ГОСТ 1451-77, Табл. 6
const GOST_CARGO_AREA_TABLE = [
  [0.05, 0.5], [0.10, 0.8], [0.20, 1.0], [0.25, 1.4], [0.32, 1.6],
  [0.40, 1.8], [0.50, 2.0], [0.63, 2.2], [0.80, 2.5], [1.00, 2.8],
  [1.25, 3.2], [1.60, 3.6], [2.00, 4.0], [2.50, 5.0], [3.20, 5.6],
  [4.00, 6.3], [5.00, 7.1], [6.30, 8.0], [8.00, 9.0], [10.0, 10.0],
  [12.5, 12.0], [16.0, 14.0], [20.0, 16.0], [25.0, 18.0], [32.0, 20.0],
  [40.0, 22.0], [50.0, 25.0], [63.0, 28.0], [80.0, 32.0], [100.0, 36.0]
];

// Manufacturer specifications for all 5 mobile crane classes (UMG SDM, GAKZ, Liebherr)
// Паспортные данные 5 классов автокранов (УМГ СДМ, ГАКЗ «Галичанин», Liebherr)
const CRANE_CLASSES = {
  "16": {
    axles: 3,
    sections: 3,
    teleMode: "sync",
    teleStrokes: [5.3, 4.7],
    workZoneDeg: 240,
    Qmax: 16.0,
    Mnom: 470.9,
    Lmin: 8.0,
    Lmax: 18.0,
    Ldef: 11.0,
    Qdef: 5.0,
    qHook: 0.18,
    mboom: 2.1,
    a0: 0.45,
    h0: 2.25,
    boomWidth: 0.42,
    D: 0.20,
    d: 0.160,
    Pmax: 25.0,
    cylBaseX: 0.60,
    cylBaseY: 1.45,
    cylAttachM: 3.25,
    cDefl: 0.016,
    ropeLenM: 135,
    ropeDiaMm: 15,
    linePullT: 2.7,
    reevings: [6],
    drumReserveM: 4.0,
    winchOffsetM: 1.5,
    chassisLeft: -5.40,
    chassisRight: 2.30,
    cabLen: 1.85,
    deckH: 1.25,
    wheelR: 0.52,
    axleXs: [-3.95, -0.35, 1.05],
    outriggerFrontX: -2.15,
    outriggerRearX: 1.85,
    platLeft: -1.65,
    platRight: 1.00,
    cwLeft: -2.15
  },
  "25": {
    axles: 3,
    sections: 4,
    teleMode: "seq-sync",
    teleStrokes: [6.6, 6.2, 5.7],
    workZoneDeg: 240,
    Qmax: 25.0,
    Mnom: 833.9,
    Lmin: 9.5,
    Lmax: 28.0,
    Ldef: 14.0,
    Qdef: 7.5,
    qHook: 0.25,
    mboom: 4.2,
    a0: 0.50,
    h0: 2.40,
    boomWidth: 0.50,
    D: 0.20,
    d: 0.160,
    Pmax: 32.0,
    cylBaseX: 0.65,
    cylBaseY: 1.55,
    cylAttachM: 3.60,
    cDefl: 0.012,
    ropeLenM: 180,
    ropeDiaMm: 15,
    linePullT: 4.25,
    reevings: [6],
    drumReserveM: 4.0,
    winchOffsetM: 1.8,
    chassisLeft: -5.80,
    chassisRight: 2.50,
    cabLen: 1.90,
    deckH: 1.30,
    wheelR: 0.54,
    axleXs: [-4.30, -0.30, 1.10],
    outriggerFrontX: -2.75,
    outriggerRearX: 2.15,
    platLeft: -1.80,
    platRight: 1.10,
    cwLeft: -2.40
  },
  "32": {
    axles: 3,
    sections: 4,
    teleMode: "seq-sync",
    teleStrokes: [7.6, 7.1, 6.6],
    workZoneDeg: 240,
    Qmax: 32.0,
    Mnom: 1004.5,
    Lmin: 9.7,
    Lmax: 31.0,
    Ldef: 15.0,
    Qdef: 8.5,
    qHook: 0.32,
    mboom: 4.9,
    a0: 0.55,
    h0: 2.50,
    boomWidth: 0.56,
    D: 0.24,
    d: 0.170,
    Pmax: 28.0,
    cylBaseX: 0.72,
    cylBaseY: 1.60,
    cylAttachM: 3.90,
    cDefl: 0.0095,
    ropeLenM: 180,
    ropeDiaMm: 15,
    linePullT: 4.1,
    reevings: [6, 8],
    drumReserveM: 4.0,
    winchOffsetM: 2.0,
    chassisLeft: -6.20,
    chassisRight: 2.65,
    cabLen: 1.95,
    deckH: 1.35,
    wheelR: 0.56,
    axleXs: [-4.60, -0.25, 1.20],
    outriggerFrontX: -3.15,
    outriggerRearX: 2.30,
    platLeft: -1.95,
    platRight: 1.15,
    cwLeft: -2.60
  },
  "50": {
    axles: 4,
    sections: 4,
    teleMode: "seq-sync",
    teleStrokes: [8.1, 7.5, 7.0],
    workZoneDeg: 360,
    Qmax: 50.0,
    Mnom: 1716.8,
    Lmin: 11.5,
    Lmax: 34.1,
    Ldef: 18.0,
    Qdef: 11.0,
    qHook: 0.45,
    mboom: 6.5,
    a0: 0.65,
    h0: 2.70,
    boomWidth: 0.68,
    D: 0.28,
    d: 0.220,
    Pmax: 32.0,
    cylBaseX: 0.85,
    cylBaseY: 1.70,
    cylAttachM: 4.50,
    cDefl: 0.0055,
    ropeLenM: 210,
    ropeDiaMm: 18,
    linePullT: 4.5,
    reevings: [4, 6, 8, 12],
    drumReserveM: 5.0,
    winchOffsetM: 2.2,
    chassisLeft: -7.10,
    chassisRight: 3.35,
    cabLen: 2.15,
    deckH: 1.45,
    wheelR: 0.60,
    axleXs: [-5.30, -3.65, 0.35, 2.00],
    outriggerFrontX: -2.15,
    outriggerRearX: 3.00,
    platLeft: -2.25,
    platRight: 1.30,
    cwLeft: -3.10
  },
  "100": {
    axles: 5,
    sections: 6,
    teleMode: "seq",
    teleStrokes: [8.8, 8.5, 8.2, 7.8, 7.2],
    workZoneDeg: 360,
    Qmax: 100.0,
    Mnom: 3139.2,
    Lmin: 11.5,
    Lmax: 52.0,
    Ldef: 22.0,
    Qdef: 18.0,
    qHook: 0.75,
    mboom: 11.5,
    a0: 0.80,
    h0: 3.00,
    boomWidth: 0.88,
    D: 0.36,
    d: 0.260,
    Pmax: 35.0,
    cylBaseX: 1.05,
    cylBaseY: 1.85,
    cylAttachM: 5.40,
    cDefl: 0.0018,
    ropeLenM: 200,
    ropeDiaMm: 21,
    linePullT: 8.97,
    reevings: [2, 4, 6, 8, 10, 12],
    drumReserveM: 6.0,
    winchOffsetM: 2.5,
    chassisLeft: -7.80,
    chassisRight: 3.80,
    cabLen: 2.30,
    deckH: 1.60,
    wheelR: 0.68,
    axleXs: [-5.75, -4.10, -1.65, 0.70, 2.35],
    outriggerFrontX: -2.87,
    outriggerRearX: 3.42,
    platLeft: -2.65,
    platRight: 1.45,
    cwLeft: -3.84
  }
};

// Minimum safe crane clearance to overhead power lines (m) — FNP 461, Table 3
// Минимально допустимые расстояния до проводов ВЛ (м) — ФНП № 461, Таблица 3
const POWER_LINE_CLEARANCE = {
  "0.4": 1.5,
  "10": 2.0,
  "35": 2.0,
  "110": 3.0,
  "220": 4.0,
  "330": 5.0,
  "500": 9.0
};

// Minimum vertical wire clearance above ground in populated areas (m) — PUE-7, §2.4.56 & Table 2.5.22
// Минимальный габарит нижнего провода до земли в населённой местности (м) — ПУЭ-7, п. 2.4.56 и Табл. 2.5.22
const POWER_LINE_HEIGHT = {
  "0.4": 6.0,
  "10": 7.0,
  "35": 7.0,
  "110": 7.0,
  "220": 8.0,
  "330": 11.0,
  "500": 15.5
};

// Power line protection zone width (m) — RF Government Decree No. 160
// Охранная зона воздушных линий электропередачи (м) — ПП РФ № 160
const POWER_LINE_PROTECT_ZONE = {
  "0.4": 2.0,
  "10": 10.0,
  "35": 15.0,
  "110": 20.0,
  "220": 25.0,
  "330": 30.0,
  "500": 30.0
};

// Physical air breakdown / contact thresholds (m) — POTEE Order No. 903n (0.4 kV: direct contact only)
// Дистанции контакта / воздушного пробоя по классам напряжения (м) — ПОТЭЭ № 903н (0.4 кВ — только контакт)
const POWER_LINE_ARC_DIST = {
  "0.4": 0.03,
  "10": 0.04,
  "35": 0.08,
  "110": 0.25,
  "220": 0.50,
  "330": 0.75,
  "500": 1.15
};

// Stepper input ranges, steps, and formatting precision
// Диапазоны, шаги и точность всех 10 переключателей-степперов
const STEPPER_CONFIGS = {
  Q: { numId: "numQ", decId: "decQ", incId: "incQ", min: 0, max: 20.0, step: 0.1, decimals: 1 },
  L: { numId: "numL", decId: "decL", incId: "incL", min: 8.0, max: 18.0, step: 0.1, decimals: 1 },
  alpha: { numId: "numAlpha", decId: "decAlpha", incId: "incAlpha", min: 15, max: 75, step: 0.5, decimals: 1 },
  phi: { numId: "numPhi", decId: "decPhi", incId: "incPhi", min: 0, max: 360, step: 1, decimals: 0 },
  lrope: { numId: "numRope", decId: "decRope", incId: "incRope", min: 0.05, max: 10.30, step: 0.05, decimals: 2 },
  theta: { numId: "numTheta", decId: "decTheta", incId: "incTheta", min: 0, max: 4.0, step: 0.1, decimals: 1 },
  windV: { numId: "numWind", decId: "decWind", incId: "incWind", min: 0, max: 24.0, step: 0.5, decimals: 1 },
  lepX: { numId: "numLepX", decId: "decLepX", incId: "incLepX", min: 8.0, max: 42.0, step: 0.5, decimals: 1 },
  wallX: { numId: "numWallX", decId: "decWallX", incId: "incWallX", min: 5.0, max: 50.0, step: 0.5, decimals: 1 },
  ceilY: { numId: "numCeilY", decId: "decCeilY", incId: "incCeilY", min: 8.0, max: 55.0, step: 0.5, decimals: 1 }
};

const LOCKABLE_CONTROL_IDS = [
  "selectCraneClass", "selectSafetySystem", "selectOutriggers", "selectPowerLine",
  "vbRL", "vbFL", "vbFR", "vbRR",
  "numQ", "numL", "numAlpha", "numPhi", "numRope",
  "numTheta", "numWind", "numLepX", "numWallX", "numCeilY",
  "btnCoordToggle", "btnResetParams", "btnShockImpulse", "btnOverrideKey"
];
