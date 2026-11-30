/*
 * LMI Simulator — Physics, Kinematics, Hydraulics, Collisions & Safety Logic
 * Расчётное ядро: кинематика, упругий прогиб, динамика, моменты, гидравлика ГЦ, ветер, коллизии и ОГП
 */
"use strict";

// Global simulation state shared across physics.js, renderer.js, and main.js
// Глобальное состояние симуляции, общее для physics.js, renderer.js и main.js
const state = {
  theme: document.documentElement.getAttribute("data-theme") || ((window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light"),
  userThemeOverridden: false,
  palette: {},
  uiZoom: 1.0,
  soundEnabled: true,
  isPaused: false,
  isMobileBlocked: false,
  renderDirty: true,
  simTimeSec: 0,
  oscSampleAccum: 0,

  craneClassId: "16",
  safetySystem: "ONK160",
  outriggerMode: "100",
  powerLineKv: "0.4",

  varioLegs: {
    RL: 1.0,
    FL: 1.0,
    FR: 1.0,
    RR: 1.0
  },

  Q: 5.0,
  L: 11.0,
  alpha: 55.0,
  phi: 45.0,
  lrope: 2.50,
  theta: 0.3,
  windV: 6.0,
  lepX: 9.5,
  lepY: 6.0,
  wallX: 15.0,
  ceilY: 19.0,
  coordEnabled: false,

  overrideActive: false,

  shockActive: false,
  shockStartSimSec: 0,
  prevOverloadLocked: false,

  windExceedTime: 0,
  windTripped: false,

  pendAngle: 0.0,
  pendVel: 0.0,
  boomVibPos: 0.0,
  boomVibVel: 0.0,
  prevHeadX: null,
  prevHeadVel: 0.0,
  prevPhi: null,
  prevOmegaPhi: 0.0,
  anemAngle: 0.0,
  windParticles: Array.from({ length: 28 }, () => ({
    x: Math.random(),
    y: Math.random(),
    len: 14 + Math.random() * 22,
    speedMul: 0.8 + Math.random() * 0.45
  })),

  cameraMode: "focus",
  camZoom: 1.0,
  camPanX: 0,
  camPanY: 0,
  isDragging: false,
  dragStartX: 0,
  dragStartY: 0,
  camView: null,

  calc: {},

  oscBuffer: [],
  maxOscPoints: 240,

  eventLog: [],
  lastEventSignature: ""
};

// Wind height pressure factor k(H) per GOST 1451-77, Table 2
// Коэффициент изменения ветрового давления по высоте k(H) по ГОСТ 1451-77, Табл. 2
function getWindHeightFactor(heightM) {
  if (heightM <= 10.0) return 1.00;
  if (heightM <= 20.0) return 1.00 + 0.25 * ((heightM - 10.0) / 10.0);
  if (heightM <= 40.0) return 1.25 + 0.30 * ((heightM - 20.0) / 20.0);
  if (heightM <= 60.0) return 1.55 + 0.20 * ((heightM - 40.0) / 20.0);
  return 1.75;
}

// Piece-wise linear interpolation of cargo windward area A_cargo (GOST 1451-77, Table 6)
// Кусочно-линейная интерполяция наветренной площади груза A_гр (ГОСТ 1451-77, Табл. 6)
function getGostCargoArea(massT) {
  if (massT <= 0.001) return 0.35;
  if (massT <= GOST_CARGO_AREA_TABLE[0][0]) {
    return 0.35 + (GOST_CARGO_AREA_TABLE[0][1] - 0.35) * (massT / GOST_CARGO_AREA_TABLE[0][0]);
  }
  for (let i = 1; i < GOST_CARGO_AREA_TABLE.length; i++) {
    const [m1, a1] = GOST_CARGO_AREA_TABLE[i - 1];
    const [m2, a2] = GOST_CARGO_AREA_TABLE[i];
    if (massT <= m2) {
      return a1 + ((massT - m1) / (m2 - m1)) * (a2 - a1);
    }
  }
  const last = GOST_CARGO_AREA_TABLE[GOST_CARGO_AREA_TABLE.length - 1];
  return last[1] + 0.2 * (massT - last[0]);
}

// LICCON counts hook block mass into rated capacity (gross); ONK/OGM rate net payload
// LICCON учитывает массу крюковой обоймы в грузоподъёмности (брутто); ОНК/ОГМ — нетто
function isGrossLoadMode() {
  return state.safetySystem === "LICCON";
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointToRectDist(px, py, xMin, yMin, xMax, yMax) {
  const dx = px < xMin ? (xMin - px) : (px > xMax ? (px - xMax) : 0);
  const dy = py < yMin ? (yMin - py) : (py > yMax ? (py - yMax) : 0);
  return Math.hypot(dx, dy);
}

// Luffing cylinder lever arm r_c(alpha) and length via law of cosines in turntable frame
// Плечо гидроцилиндра подъёма стрелы r_ц(α) и его длина по теореме косинусов в осях платформы
function computeCylLeverArm(crane, alphaRad) {
  const dxOA = crane.cylBaseX - (-crane.a0);
  const dyOA = crane.cylBaseY - crane.h0;
  const l1 = Math.hypot(dxOA, dyOA);
  const l2 = crane.cylAttachM;
  const gamma0 = Math.atan2(-dyOA, dxOA);
  const angleAOB = alphaRad + gamma0;
  const cylLenSq = l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(angleAOB);
  const cylLen = Math.sqrt(Math.max(0.25, cylLenSq));
  const rc = Math.max(0.35, (l1 * l2 * Math.sin(angleAOB)) / cylLen);
  return { rc, cylLen, l1, l2 };
}

// Rigid vertical jacks at VarioBase 0% yield k = 0.38 (vs k = 0.28 free on rubber tires)
// Жёсткие вертикальные домкраты при VarioBase 0% дают k = 0.38 (против k = 0.28 на колёсах)
function mapOutriggerExtensionToRadius(u) {
  if (u >= 0.5) {
    return 0.62 + (u - 0.5) * 0.76;
  }
  return 0.38 + u * 0.48;
}

function isVarioBaseActive() {
  return state.safetySystem === "LICCON" && state.outriggerMode !== "0";
}

function getSupportGeometry() {
  const crane = CRANE_CLASSES[state.craneClassId];
  const onOutriggers = state.outriggerMode !== "0";
  let outSpanLeft = 0;
  let outSpanRight = 0;
  if (isVarioBaseActive()) {
    outSpanLeft = (state.varioLegs.FL + state.varioLegs.FR) * 0.5;
    outSpanRight = (state.varioLegs.RL + state.varioLegs.RR) * 0.5;
  } else if (onOutriggers) {
    const baseSpan = state.outriggerMode === "50" ? 0.62 : 1.0;
    outSpanLeft = baseSpan;
    outSpanRight = baseSpan;
  }
  const beamLeftM = crane.outriggerFrontX;
  const beamRightM = crane.outriggerRearX;
  const rearAxleM = crane.axleXs[crane.axleXs.length - 1];
  const rightSupportM = onOutriggers ? crane.outriggerRearX : rearAxleM;
  return { onOutriggers, outSpanLeft, outSpanRight, beamLeftM, beamRightM, rightSupportM };
}

// Azimuth-dependent outrigger support factor k_out(phi) for Liebherr VarioBase polygon
// Азимутальный коэффициент опорного контура k_оп(φ) по 4-точечному полигону Liebherr VarioBase
function computeVarioBaseKop(phiDeg) {
  if (!isVarioBaseActive()) {
    if (state.outriggerMode === "100") return 1.00;
    if (state.outriggerMode === "50") return 0.62;
    return 0.28;
  }

  const rRL = mapOutriggerExtensionToRadius(state.varioLegs.RL);
  const rFL = mapOutriggerExtensionToRadius(state.varioLegs.FL);
  const rFR = mapOutriggerExtensionToRadius(state.varioLegs.FR);
  const rRR = mapOutriggerExtensionToRadius(state.varioLegs.RR);

  const normPhi = ((phiDeg % 360) + 360) % 360;

  let th1 = 315;
  let r1 = rRR;
  let r2 = rRL;

  if (normPhi >= 45 && normPhi < 135) {
    th1 = 45;
    r1 = rRL;
    r2 = rFL;
  } else if (normPhi >= 135 && normPhi < 225) {
    th1 = 135;
    r1 = rFL;
    r2 = rFR;
  } else if (normPhi >= 225 && normPhi < 315) {
    th1 = 225;
    r1 = rFR;
    r2 = rRR;
  }

  const d1Deg = (normPhi - th1 + 360) % 360;
  const d1 = (d1Deg * Math.PI) / 180;
  const d2 = Math.PI / 2 - d1;
  const sin1 = Math.sin(d1);
  const sin2 = Math.sin(d2);
  const denom = r1 * sin1 + r2 * sin2;

  if (denom < 1e-6) return Math.min(r1, r2);
  const kop = (r1 * r2 * (sin1 + sin2)) / denom;
  return Math.max(0.38, Math.min(1.00, kop));
}

// 240-deg truck cranes forbid over-cab slewing (120..240 deg) unless 360-deg LICCON is active
// Краны с рабочей зоной 240° запрещают работу над кабиной (120°..240°), кроме режима LICCON 360°
function isInForbiddenSector(crane, phiDeg) {
  if (state.safetySystem === "LICCON") return false;
  if (crane.workZoneDeg >= 360) return false;
  const normPhi = ((phiDeg % 360) + 360) % 360;
  return normPhi > 120 && normPhi < 240;
}

// Static boom tip world coordinates (R, H) accounting for elastic bending and chassis tilt theta
// Статические мировые координаты оголовка (R, H) с учётом упругого прогиба и крена шасси θ
function computeStaticBoomTip(L, alphaDeg, thetaDeg, Q) {
  const crane = CRANE_CLASSES[state.craneClassId];
  const alphaRad = (alphaDeg * Math.PI) / 180;
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const cosAlpha = Math.cos(alphaRad);
  const sinAlpha = Math.sin(alphaRad);
  const cosTheta = Math.cos(thetaRad);
  const sinTheta = Math.sin(thetaRad);
  const cosAlphaWorld = Math.cos(Math.max(0, alphaRad - thetaRad));
  const Qphys = Q + crane.qHook;
  const R0 = L * cosAlpha - crane.a0;
  const H0 = crane.h0 + L * sinAlpha;
  const f_stat = Math.min(0.08 * L, crane.cDefl * Qphys * Math.pow(L / 10, 3) * cosAlphaWorld);
  const supportGeom = getSupportGeometry();
  const tiltLiftM = thetaDeg > 0 ? supportGeom.rightSupportM * sinTheta : 0;
  const xStatLoc = R0 + f_stat * sinAlpha;
  const yStatLoc = H0 - f_stat * cosAlpha;
  return {
    R: xStatLoc * cosTheta + yStatLoc * sinTheta,
    H: Math.max(1.0, tiltLiftM - xStatLoc * sinTheta + yStatLoc * cosTheta),
    tiltLiftM
  };
}

function getBoomTipWidthM(crane) {
  const totalSec = Math.max(2, crane.sections || 3);
  return crane.boomWidth * (1 - ((totalSec - 1) / totalSec) * 0.55);
}

// Telescoping section layout per manufacturer kinematics: sync (16t), seq-sync (25/32/50t), seq (100t)
// Раскладка секций телескопирования по заводским схемам: sync (16 т), seq-sync (25/32/50 т), seq (100 т)
function computeBoomSectionLayout(crane, L) {
  const totalSections = Math.max(2, crane.sections || 3);
  const teleCount = totalSections - 1;
  const noseLenM = 0.35;
  const rootLenM = Math.max(1.0, crane.Lmin - noseLenM);
  const strokes = Array.isArray(crane.teleStrokes) && crane.teleStrokes.length === teleCount
    ? crane.teleStrokes
    : Array.from({ length: teleCount }, () => Math.max(0.1, (crane.Lmax - crane.Lmin) / teleCount));
  const totalStroke = strokes.reduce((acc, v) => acc + v, 0);
  const dExt = Math.max(0, Math.min(totalStroke, L - crane.Lmin));
  const ext = new Array(teleCount).fill(0);
  const mode = crane.teleMode || "sync";

  if (mode === "seq") {
    let rem = dExt;
    for (let k = 0; k < teleCount; k++) {
      ext[k] = Math.min(rem, strokes[k]);
      rem = Math.max(0, rem - ext[k]);
    }
  } else if (mode === "seq-sync" && teleCount >= 2) {
    ext[0] = Math.min(dExt, strokes[0]);
    const rem = Math.max(0, dExt - strokes[0]);
    let remSum = 0;
    for (let k = 1; k < teleCount; k++) remSum += strokes[k];
    for (let k = 1; k < teleCount; k++) {
      ext[k] = remSum > 1e-6 ? strokes[k] * (rem / remSum) : 0;
    }
  } else {
    const frac = totalStroke > 1e-6 ? dExt / totalStroke : 0;
    for (let k = 0; k < teleCount; k++) {
      ext[k] = strokes[k] * frac;
    }
  }

  const safeL = Math.max(crane.Lmin, L);
  const tRootDraw = Math.min(1, rootLenM / safeL);
  const segments = [{ t0: 0, t1: tRootDraw, s0: 0, s1: rootLenM, idx: 0 }];
  let cursorM = rootLenM;
  for (let k = 0; k < teleCount; k++) {
    const isLast = k === teleCount - 1;
    const segLenM = ext[k] + (isLast ? noseLenM : 0);
    if (segLenM > 0.005) {
      const nextM = isLast ? safeL : Math.min(safeL, cursorM + segLenM);
      segments.push({
        t0: cursorM / safeL,
        t1: nextM / safeL,
        s0: cursorM,
        s1: nextM,
        idx: k + 1
      });
      cursorM = nextM;
    }
  }
  return { totalSections, rootLenM, tRootDraw, segments };
}

function getBoomHalfWidthAtDistFromTip(crane, L, sFromTipM) {
  const layout = computeBoomSectionLayout(crane, L);
  const sFromPivot = L - Math.max(0, sFromTipM);
  for (let i = 0; i < layout.segments.length; i++) {
    const seg = layout.segments[i];
    if (sFromPivot <= seg.s1 + 1e-6 || i === layout.segments.length - 1) {
      return 0.5 * crane.boomWidth * (1 - (seg.idx / layout.totalSections) * 0.55);
    }
  }
  return getBoomTipWidthM(crane) * 0.5;
}

function getHeadSheaveOffsetM(crane) {
  return getBoomTipWidthM(crane) * 0.5;
}

function getCargoHalfWidthM(loadT) {
  return loadT > 0.05 ? CARGO_HALF_W_M : HOOK_W_M * 0.5;
}

function getCargoHeightM(loadT) {
  return loadT > 0.05 ? CARGO_HEIGHT_M : HOOK_H_M;
}

// Piece-wise rigid body contour of turntable roof, sloped rear trapezoid, and carrier deck
// Кусочно-линейный твёрдый контур крыши платформы, наклонной трапеции и палубы шасси
function getChassisRearBounds(crane, thetaDeg) {
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const cosTheta = Math.cos(thetaRad);
  const sinTheta = Math.sin(thetaRad);
  const supportGeom = getSupportGeometry();
  const tiltLiftM = thetaDeg > 0 ? supportGeom.rightSupportM * sinTheta : 0;
  const toW = (xl, yl) => ({
    x: xl * cosTheta + yl * sinTheta,
    y: Math.max(0.5, tiltLiftM - xl * sinTheta + yl * cosTheta)
  });
  const opuTopH = crane.deckH + 0.22;
  const platTopH = Math.max(opuTopH + 1.05, crane.h0 + 0.24);
  const platRightBase = crane.platRight + 0.25;
  const roofRight = toW(crane.platRight, platTopH);
  const slopeBot = toW(platRightBase, opuTopH);
  const rearEdge = toW(crane.chassisRight, crane.deckH);
  return {
    cosTheta,
    sinTheta,
    tiltLiftM,
    platTopH,
    opuTopH,
    roofRightX: roofRight.x,
    roofRightY: roofRight.y,
    slopeBotX: slopeBot.x,
    slopeBotY: slopeBot.y,
    rearEdgeX: rearEdge.x,
    deckTopY: rearEdge.y,
    platWallWorldX: slopeBot.x,
    platTopWorldY: roofRight.y
  };
}

function getVehicleWallXAtY(bounds, yVal) {
  if (yVal >= bounds.roofRightY - 0.01) {
    return -Infinity;
  }
  if (yVal >= bounds.slopeBotY - 0.01) {
    const spanY = Math.max(0.05, bounds.roofRightY - bounds.slopeBotY);
    const frac = Math.max(0, Math.min(1, (bounds.roofRightY - yVal) / spanY));
    return bounds.roofRightX + frac * (bounds.slopeBotX - bounds.roofRightX);
  }
  if (yVal >= bounds.deckTopY - 0.01) {
    return bounds.slopeBotX;
  }
  return bounds.rearEdgeX;
}

function getSurfaceUnderCargo(crane, cargoX, halfW, thetaDeg) {
  const bounds = getChassisRearBounds(crane, thetaDeg);
  const xLeft = cargoX - halfW;
  const tanTheta = bounds.sinTheta / Math.max(0.1, bounds.cosTheta);
  if (xLeft <= bounds.roofRightX) {
    const yRoof = Math.max(0.5, bounds.tiltLiftM - xLeft * tanTheta + bounds.platTopH / bounds.cosTheta);
    return { surfaceY: yRoof, onChassis: true, onTurntable: true, ...bounds };
  }
  if (xLeft <= bounds.slopeBotX) {
    const spanX = Math.max(1e-4, bounds.slopeBotX - bounds.roofRightX);
    const tSlope = Math.max(0, Math.min(1, (xLeft - bounds.roofRightX) / spanX));
    const ySlope = bounds.roofRightY + tSlope * (bounds.slopeBotY - bounds.roofRightY);
    return { surfaceY: ySlope, onChassis: true, onTurntable: true, ...bounds };
  }
  if (xLeft <= bounds.rearEdgeX) {
    const yDeck = Math.max(0.5, bounds.tiltLiftM - xLeft * tanTheta + crane.deckH / bounds.cosTheta);
    return { surfaceY: yDeck, onChassis: true, onTurntable: false, ...bounds };
  }
  return { surfaceY: 0, onChassis: false, onTurntable: false, ...bounds };
}

// Power line pylon solid geometry: tapered steel tower + horizontal crossarm at lepY - 0.40 m
// Твёрдая геометрия опоры ЛЭП: конусная стальная трапеция стойки + траверса на высоте lepY − 0.40 м
function getPylonSupportYAtX(cargoX, halfW, lepX, lepY) {
  const dx = Math.abs(cargoX - lepX);
  if (dx <= 0.25 + halfW - 0.01) {
    return lepY;
  }
  if (dx <= 1.10 + halfW - 0.01) {
    const yCross = Math.max(0, lepY - 0.40);
    const edgeX = dx - halfW;
    const yLeg = edgeX < 0.90 ? Math.min(lepY, Math.max(0, lepY * (0.90 - edgeX) / 0.65)) : 0;
    return Math.max(yCross, yLeg);
  }
  return null;
}

function getPylonTowerHalfWidth(yBottom, yTop, lepY) {
  if (yBottom >= lepY - 0.02 || yTop < -0.05) return 0;
  const y0 = Math.max(0, Math.min(lepY, yBottom));
  return 0.90 - 0.65 * (y0 / Math.max(1.0, lepY));
}

function getPylonMaxHalfWidthInBand(yBottom, yTop, lepY) {
  let hw = getPylonTowerHalfWidth(yBottom, yTop, lepY);
  if (yBottom < lepY - 0.405 && yTop > lepY - 0.435) {
    hw = Math.max(hw, 1.10);
  }
  return hw;
}

function hitsLepPylon(cargoX, cargoBottomY, cargoTopY, lepX, lepY, loadT) {
  if (cargoBottomY >= lepY - 0.02 || cargoTopY < -0.05) return false;
  const halfW = getCargoHalfWidthM(loadT);
  const hw = getPylonMaxHalfWidthInBand(cargoBottomY, cargoTopY, lepY);
  if (hw <= 0.01) return false;
  return Math.abs(cargoX - lepX) < hw + halfW - 0.02;
}

// Minimum hoist rope drop preventing cargo box collision with underside of boom at steep angles
// Минимальный свес каната, исключающий удар корпуса груза о нижнюю грань стрелы на крутых углах
function getMinRopeForBoomClearance(crane, L, alphaDeg, thetaDeg, loadT) {
  if (loadT <= 0.05) return 0.05;
  const betaRad = Math.max(0.12, ((alphaDeg - thetaDeg) * Math.PI) / 180);
  const sinBeta = Math.sin(betaRad);
  const tanBeta = Math.tan(betaRad);
  const headOffM = getHeadSheaveOffsetM(crane);
  let dy = 0.50;
  for (let it = 0; it < 3; it++) {
    const localHalfW = getBoomHalfWidthAtDistFromTip(crane, L, dy / sinBeta);
    dy = (CARGO_HALF_W_M - headOffM + localHalfW / sinBeta + 0.05) * tanBeta;
  }
  return Math.max(0.05, dy - SLING_H_M);
}

function snapRopeUp(valM) {
  return Math.max(0.05, Number((Math.ceil((valM - 1e-6) / 0.05) * 0.05).toFixed(2)));
}

function segmentOverheadHitY(x1, y1, x2, y2, lepX, lepY, halfW) {
  if (y1 < lepY && y2 < lepY) return null;
  let t0 = 0;
  let t1 = 1;
  const dy = y2 - y1;
  if (Math.abs(dy) > 1e-9) {
    const tCross = (lepY - y1) / dy;
    if (y1 < lepY) t0 = Math.max(0, Math.min(1, tCross));
    else if (y2 < lepY) t1 = Math.max(0, Math.min(1, tCross));
  }
  const dx = x2 - x1;
  const xa = x1 + t0 * dx;
  const xb = x1 + t1 * dx;
  if (Math.max(xa, xb) < lepX - halfW || Math.min(xa, xb) > lepX + halfW) {
    return null;
  }
  if (Math.abs(dx) < 1e-9) {
    return Math.max(y1 + t0 * dy, y1 + t1 * dy);
  }
  const ta = Math.max(t0, Math.min(t1, (lepX - halfW - x1) / dx));
  const tb = Math.max(t0, Math.min(t1, (lepX + halfW - x1) / dx));
  return Math.max(y1 + ta * dy, y1 + tb * dy);
}

function computeSafeLepX(crane, kv, refBoomR) {
  const oz = POWER_LINE_PROTECT_ZONE[kv] || 10.0;
  const safe = POWER_LINE_CLEARANCE[kv] || 2.0;
  const refEdge = Math.max(crane.chassisRight, Math.max(0, refBoomR));
  const raw = refEdge + oz + safe;
  const maxAllowed = STEPPER_CONFIGS.lepX ? STEPPER_CONFIGS.lepX.max : 95.0;
  return Math.min(maxAllowed, Math.ceil(raw * 2) / 2);
}

// Working hoist reeving n and drum rope limit (minimum 1.5 dead wraps on drum per FNP 461)
// Рабочая кратность полиспаста n и ограничение сматывания ОСК (≥ 1.5 витка на барабане по ФНП № 461)
function getWorkingReeving(crane, loadT) {
  const targetT = Math.max(0.1, loadT + crane.qHook);
  const list = crane.reevings || [6];
  for (let i = 0; i < list.length; i++) {
    if (list[i] * crane.linePullT >= targetT - 1e-6) {
      return list[i];
    }
  }
  return list[list.length - 1];
}

function computeDrumRopeMax(crane, L, loadT) {
  const n = getWorkingReeving(crane, loadT);
  const usable = crane.ropeLenM - crane.drumReserveM - (L + crane.winchOffsetM);
  return {
    reeving: n,
    lMaxDrum: Math.max(0.20, usable / n)
  };
}

function snapRopeDown(valM) {
  return Math.max(0.05, Number((Math.floor((valM + 1e-6) / 0.05) * 0.05).toFixed(2)));
}

function getSnappedRopeMax(L, alphaDeg, thetaDeg, loadT) {
  const crane = CRANE_CLASSES[state.craneClassId];
  const halfW = getCargoHalfWidthM(loadT);
  const cargoH = getCargoHeightM(loadT);
  const tipLoaded = computeStaticBoomTip(L, alphaDeg, thetaDeg, loadT);
  const tipEmpty = computeStaticBoomTip(L, alphaDeg, thetaDeg, 0);
  const rCheck = Math.min(tipEmpty.R, tipLoaded.R);
  const surf = getSurfaceUnderCargo(crane, rCheck, halfW, thetaDeg);
  let lLimit = Math.max(0.05, tipEmpty.H - surf.surfaceY - cargoH);
  const pylonTopY = getPylonSupportYAtX(tipLoaded.R, halfW, state.lepX, state.lepY);
  const curBottomEst = tipLoaded.H - state.lrope - cargoH;
  if (pylonTopY !== null) {
    if (curBottomEst >= pylonTopY - 0.25) {
      const lAbovePylon = tipLoaded.H - pylonTopY - cargoH;
      if (lAbovePylon >= 0.05) {
        lLimit = Math.min(lLimit, lAbovePylon);
      }
    } else {
      const dxPylon = Math.abs(tipLoaded.R - state.lepX);
      if (dxPylon < 0.90 + halfW - 0.02) {
        const yLegHit = state.lepY * Math.max(0, (0.90 + halfW - dxPylon) / 0.65);
        if (curBottomEst >= yLegHit - 0.25) {
          const lAboveLeg = tipLoaded.H - yLegHit - cargoH;
          if (lAboveLeg >= 0.05) {
            lLimit = Math.min(lLimit, lAboveLeg);
          }
        }
      }
    }
  }
  const { lMaxDrum } = computeDrumRopeMax(crane, L, loadT);
  return snapRopeDown(Math.min(lLimit, lMaxDrum));
}

// Enforce rigid-body constraints (ground, carrier, turntable, boom underside, pylon & crossarm)
// Жёсткие геометрические ограничения управления (грунт, шасси, трапеция, балка стрелы, опора и траверса ЛЭП)
function clampControlForGround(key, targetVal, step, decimals) {
  const eps = 1e-5;
  const crane = CRANE_CLASSES[state.craneClassId];
  const reeving = getWorkingReeving(crane, state.Q);
  const halfW = getCargoHalfWidthM(state.Q);
  const cargoH = getCargoHeightM(state.Q);
  const boxH = state.Q > 0.05 ? CARGO_BOX_H_M : HOOK_H_M;
  const curTip = computeStaticBoomTip(state.L, state.alpha, state.theta, state.Q);
  const curTipEmpty = computeStaticBoomTip(state.L, state.alpha, state.theta, 0);
  const curSurf = getSurfaceUnderCargo(crane, Math.min(curTipEmpty.R, curTip.R), halfW, state.theta);
  const topOffsetM = state.Q > 0.05 ? SLING_H_M : 0.0;
  const curBottom = Math.max(curSurf.surfaceY, curTip.H - state.lrope - cargoH);
  const curTop = Math.max(curSurf.surfaceY + boxH, curTip.H - state.lrope - topOffsetM);
  const curBelowDeck = !curSurf.onChassis && curBottom < curSurf.deckTopY - 0.02;
  const curTowerHW = getPylonTowerHalfWidth(curBottom, curTop, state.lepY);
  const curHitsTower = curTowerHW > 0.01 && Math.abs(curTip.R - state.lepX) < curTowerHW + halfW - 0.02;
  const curHitsPylon = hitsLepPylon(curTip.R, curBottom, curTop, state.lepX, state.lepY, state.Q);
  const curUnderCrossarm =
    Math.abs(curTip.R - state.lepX) < 1.10 + halfW - 0.02 &&
    curTop <= state.lepY - 0.405;
  const curMinBoomRope = getMinRopeForBoomClearance(crane, state.L, state.alpha, state.theta, state.Q);

  if (key === "lrope") {
    const maxR = getSnappedRopeMax(state.L, state.alpha, state.theta, state.Q);
    let minRaw = curMinBoomRope;
    if (curUnderCrossarm) {
      const minCross = curTip.H - (state.lepY - 0.435) - topOffsetM;
      if (minCross > minRaw) minRaw = minCross;
    }
    const minR = snapRopeUp(minRaw);
    return Math.max(Math.min(minR, maxR), Math.min(targetVal, maxR));
  }

  const isConfigValid = (L, alphaDeg, thetaDeg, lepXVal) => {
    const tipLoaded = computeStaticBoomTip(L, alphaDeg, thetaDeg, state.Q);
    const tipEmpty = computeStaticBoomTip(L, alphaDeg, thetaDeg, 0);
    const rCheck = Math.min(tipEmpty.R, tipLoaded.R);
    const surf = getSurfaceUnderCargo(crane, rCheck, halfW, thetaDeg);
    const projRope = Math.max(0.05, state.lrope - (L - state.L) / reeving);
    const maxFit = snapRopeDown(Math.max(0.05, tipEmpty.H - surf.surfaceY - cargoH));
    if (maxFit < projRope - eps) return false;

    const nextBottom = Math.max(surf.surfaceY, tipLoaded.H - projRope - cargoH);
    const nextTop = Math.max(surf.surfaceY + boxH, tipLoaded.H - projRope - topOffsetM);

    if (curBelowDeck && (surf.onChassis || rCheck - halfW < surf.rearEdgeX - 0.01)) {
      return false;
    }
    const nextWallX = getVehicleWallXAtY(surf, nextBottom);
    if (Number.isFinite(nextWallX) && rCheck - halfW < nextWallX - 0.015) {
      return false;
    }
    const nextMinBoomRope = getMinRopeForBoomClearance(crane, L, alphaDeg, thetaDeg, state.Q);
    if (state.Q > 0.05 && projRope < nextMinBoomRope - 0.015) {
      const curClearance = state.lrope - curMinBoomRope;
      const nextClearance = projRope - nextMinBoomRope;
      if (nextClearance < curClearance - 1e-4) {
        return false;
      }
    }
    const nextTowerHW = getPylonTowerHalfWidth(nextBottom, nextTop, state.lepY);
    if (!curHitsTower && nextTowerHW > 0.01 && Math.abs(tipLoaded.R - lepXVal) < nextTowerHW + halfW - 0.02) {
      return false;
    }
    if (!curHitsPylon && hitsLepPylon(tipLoaded.R, nextBottom, nextTop, lepXVal, state.lepY, state.Q)) {
      return false;
    }
    const nextPylonTopY = getPylonSupportYAtX(tipLoaded.R, halfW, lepXVal, state.lepY);
    if (
      nextPylonTopY !== null &&
      curBottom >= nextPylonTopY - 0.18 &&
      nextBottom < nextPylonTopY - 0.01
    ) {
      return false;
    }
    if (
      curUnderCrossarm &&
      Math.abs(tipLoaded.R - lepXVal) < 1.10 + halfW - 0.02 &&
      nextTop > state.lepY - 0.435
    ) {
      return false;
    }
    return true;
  };

  if (key === "alpha" && targetVal !== state.alpha) {
    if (isConfigValid(state.L, targetVal, state.theta, state.lepX)) {
      return targetVal;
    }
    const dir = targetVal > state.alpha ? 1 : -1;
    let candidate = state.alpha;
    const steps = Math.max(1, Math.round(Math.abs(targetVal - state.alpha) / step));
    for (let i = 1; i <= steps; i++) {
      const nextVal = Number((state.alpha + dir * i * step).toFixed(decimals));
      if (isConfigValid(state.L, nextVal, state.theta, state.lepX)) {
        candidate = nextVal;
      } else {
        break;
      }
    }
    return candidate;
  }

  if (key === "L" && targetVal !== state.L) {
    if (isConfigValid(targetVal, state.alpha, state.theta, state.lepX)) {
      return targetVal;
    }
    const dir = targetVal > state.L ? 1 : -1;
    let candidate = state.L;
    const steps = Math.max(1, Math.round(Math.abs(targetVal - state.L) / step));
    for (let i = 1; i <= steps; i++) {
      const nextVal = Number((state.L + dir * i * step).toFixed(decimals));
      if (isConfigValid(nextVal, state.alpha, state.theta, state.lepX)) {
        candidate = nextVal;
      } else {
        break;
      }
    }
    return candidate;
  }

  if (key === "theta" && targetVal !== state.theta) {
    if (isConfigValid(state.L, state.alpha, targetVal, state.lepX)) {
      return targetVal;
    }
    const dir = targetVal > state.theta ? 1 : -1;
    let candidate = state.theta;
    const steps = Math.max(1, Math.round(Math.abs(targetVal - state.theta) / step));
    for (let i = 1; i <= steps; i++) {
      const nextVal = Number((state.theta + dir * i * step).toFixed(decimals));
      if (isConfigValid(state.L, state.alpha, nextVal, state.lepX)) {
        candidate = nextVal;
      } else {
        break;
      }
    }
    return candidate;
  }

  if (key === "lepX" && targetVal !== state.lepX) {
    if (isConfigValid(state.L, state.alpha, state.theta, targetVal)) {
      return targetVal;
    }
    const dir = targetVal > state.lepX ? 1 : -1;
    let candidate = state.lepX;
    const steps = Math.max(1, Math.round(Math.abs(targetVal - state.lepX) / step));
    for (let i = 1; i <= steps; i++) {
      const nextVal = Number((state.lepX + dir * i * step).toFixed(decimals));
      if (isConfigValid(state.L, state.alpha, state.theta, nextVal)) {
        candidate = nextVal;
      } else {
        break;
      }
    }
    return candidate;
  }

  return targetVal;
}

// Build localized event signature and reason list for the black-box parameter recorder
// Формирование сигнатуры и локализованного описания состояния для журнала событий
function buildSafetyEventMeta(c) {
  const errTags = [];
  const errNotes = [];

  if (c.overloadTripped) {
    errTags.push("OVL");
    errNotes.push(t("ev.ovl", { lim: c.limitPct.toFixed(0) }));
  }
  if (c.hydPressureTripped) {
    errTags.push("HYD");
    errNotes.push(t("ev.hyd", { pmax: c.crane.Pmax.toFixed(0) }));
  }
  if (c.lepTripped) {
    if (c.lepContactTripped) {
      errTags.push("LEP_ARC");
      if (c.U_kv < 1.0) {
        errNotes.push(t("ev.lepContact"));
      } else {
        errNotes.push(t("ev.lepArc", { arc: c.arcDistLep.toFixed(2) }));
      }
    } else if (c.r_lep <= c.safeDistLep && c.lepOverheadTripped) {
      errTags.push("LEP_ZONE_OVR");
      errNotes.push(t("ev.lepZoneOvr", { safe: c.safeDistLep.toFixed(1) }));
    } else if (c.lepOverheadTripped) {
      errTags.push("LEP_OVR");
      errNotes.push(t("ev.lepOvr"));
    } else {
      errTags.push("LEP_ZONE");
      errNotes.push(t("ev.lepZone", { safe: c.safeDistLep.toFixed(1) }));
    }
  }
  if (c.a2bTripped) {
    errTags.push("A2B");
    errNotes.push(t("ev.a2b"));
  }
  if (c.tiltTripped) {
    errTags.push("TILT");
    errNotes.push(t("ev.tilt"));
  }
  if (state.windTripped) {
    errTags.push("WIND");
    errNotes.push(t("ev.wind"));
  }
  if (c.forbiddenSectorTripped) {
    errTags.push("ZONE");
    errNotes.push(t("ev.zone"));
  }
  if (c.coordWallTripped) {
    errTags.push("WALL");
    errNotes.push(t("ev.wall"));
  }
  if (c.coordCeilTripped) {
    errTags.push("CEIL");
    errNotes.push(t("ev.ceil"));
  }

  if (errTags.length > 0) {
    return {
      signature: "ERR:" + errTags.join("+"),
      reason: errNotes.join(" · ")
    };
  }

  const warnTags = [];
  const warnNotes = [];

  if (c.K >= 90.0) {
    warnTags.push("W_OVL");
    warnNotes.push(t("ev.wOvl"));
  }
  if (c.Pp >= c.crane.Pmax * 0.90) {
    warnTags.push("W_HYD");
    warnNotes.push(t("ev.wHyd"));
  }
  if (state.windV > 14.0) {
    warnTags.push("W_WIND");
    warnNotes.push(t("ev.wWind"));
  }
  if (c.r_lep <= c.safeDistLep * 1.35) {
    warnTags.push("W_LEP");
    warnNotes.push(t("ev.wLep"));
  }
  if (state.overrideActive) {
    warnTags.push("W_OVR");
    warnNotes.push(t("ev.wOvr"));
  }
  if (c.drumLimitTripped) {
    warnTags.push("W_OSK");
    warnNotes.push(t("ev.wOsk"));
  }

  if (warnTags.length > 0) {
    return {
      signature: "WARN:" + warnTags.join("+"),
      reason: warnNotes.join(" · ")
    };
  }

  return {
    signature: "OK",
    reason: t("ev.ok")
  };
}

// Main real-time physics step: kinematics, wind, pendulum/boom dynamics, moments, hydraulics & LMI
// Основной шаг расчёта: кинематика, ветер, маятник и вибрация стрелы, моменты, гидравлика ГЦ и логика ОГП
function runPhysicsModel(dtSec) {
  const crane = CRANE_CLASSES[state.craneClassId];
  const g = GRAVITY;
  const a0 = crane.a0;
  const h0 = crane.h0;
  const isStep = dtSec > 0;

  if (isStep) {
    state.simTimeSec += dtSec;
  }
  const tSec = state.simTimeSec;

  const alphaRad = (state.alpha * Math.PI) / 180;
  const thetaRad = (state.theta * Math.PI) / 180;
  const cosAlpha = Math.cos(alphaRad);
  const sinAlpha = Math.sin(alphaRad);
  const cosTheta = Math.cos(thetaRad);
  const sinTheta = Math.sin(thetaRad);
  const alphaWorldRad = Math.max(0, alphaRad - thetaRad);
  const cosAlphaWorld = Math.cos(alphaWorldRad);

  // Turbulent wind gust synthesis for pendulum and elastic boom excitation
  // Синтез турбулентных порывов ветра для раскачки маятника и упругих колебаний стрелы
  let vGust = 0;
  if (state.windV > 0.01) {
    const turbRatio =
      0.16 * Math.sin(1.85 * tSec) +
      0.09 * Math.sin(4.3 * tSec + 1.2) +
      0.05 * Math.cos(7.9 * tSec + 0.5);
    vGust = Math.max(0, state.windV * (1 + turbRatio));
  }

  if (isStep) {
    state.anemAngle = (state.anemAngle + (vGust * 1.45 + 0.15) * dtSec) % (Math.PI * 2);
    if (state.windV > 0.05) {
      for (let i = 0; i < state.windParticles.length; i++) {
        const p = state.windParticles[i];
        p.x += (vGust / 28.0) * p.speedMul * dtSec;
        if (p.x > 1.08) {
          p.x = -0.08;
          p.y = 0.04 + Math.random() * 0.84;
        }
      }
    }
  }

  const grossMode = isGrossLoadMode();

  // Rigid boom tip coordinates relative to slew center (GOST 27555-87)
  // Координаты жёсткой стрелы относительно оси вращения ОПУ (ГОСТ 27555-87)
  const R0 = state.L * cosAlpha - a0;
  const H0 = h0 + state.L * sinAlpha;

  const supportGeom = getSupportGeometry();
  const tiltLiftM = state.theta > 0 ? supportGeom.rightSupportM * sinTheta : 0;

  const pivWorldX = -a0 * cosTheta + h0 * sinTheta;
  const pivWorldY = tiltLiftM + a0 * sinTheta + h0 * cosTheta;

  // Elastic boom deflection f_stat = c_defl * Q_phys * (L/10)^3 * cos(alpha - theta)
  // Упругий прогиб стрелы f_stat с учётом фактического мирового угла наклона (α − θ)
  const f_empty_stat = Math.min(0.08 * state.L, crane.cDefl * crane.qHook * Math.pow(state.L / 10, 3) * cosAlphaWorld);
  const f_loaded_stat = Math.min(0.08 * state.L, crane.cDefl * (state.Q + crane.qHook) * Math.pow(state.L / 10, 3) * cosAlphaWorld);

  const cargoHalfW = getCargoHalfWidthM(state.Q);
  const cargoHeightM = getCargoHeightM(state.Q);
  const R_boom_empty = (R0 + f_empty_stat * sinAlpha) * cosTheta + (H0 - f_empty_stat * cosAlpha) * sinTheta;
  const R_boom_loaded = (R0 + f_loaded_stat * sinAlpha) * cosTheta + (H0 - f_loaded_stat * cosAlpha) * sinTheta;
  const H_boom_empty = Math.max(1.0, tiltLiftM - (R0 + f_empty_stat * sinAlpha) * sinTheta + (H0 - f_empty_stat * cosAlpha) * cosTheta);
  const H_boom_loaded = Math.max(1.0, tiltLiftM - (R0 + f_loaded_stat * sinAlpha) * sinTheta + (H0 - f_loaded_stat * cosAlpha) * cosTheta);

  // Smooth elastic unloading when cargo touches ground or carrier deck (no 60 FPS chatter)
  // Плавная упругая разгрузка крана при посадке груза на грунт или раму шасси
  const surfInfo = getSurfaceUnderCargo(crane, Math.min(R_boom_empty, R_boom_loaded), cargoHalfW, state.theta);
  const supportSurfaceY = surfInfo.surfaceY;
  const cargoOverChassis = surfInfo.onChassis;

  const lFullGround = Math.max(0.05, H_boom_empty - supportSurfaceY - cargoHeightM);
  const lTouchGround = Math.max(0.05, Math.min(lFullGround, H_boom_loaded - supportSurfaceY - cargoHeightM));

  const { reeving, lMaxDrum } = computeDrumRopeMax(crane, state.L, state.Q);
  const lMaxPhys = Math.min(lFullGround, lMaxDrum);
  const ropeMaxSnapped = snapRopeDown(lMaxPhys);
  const ropeMaxGroundSnapped = snapRopeDown(lFullGround);
  if (state.lrope > ropeMaxSnapped) {
    state.lrope = ropeMaxSnapped;
  }

  const canReachGround = lMaxDrum >= lFullGround - 1e-4;
  const drumLimitSnapped = snapRopeDown(lMaxDrum);
  const drumLimitTripped = !canReachGround && state.lrope >= drumLimitSnapped - 1e-4;
  const ropeUsedM = state.L + crane.winchOffsetM + reeving * state.lrope;
  const drumRemainingM = Math.max(0, crane.ropeLenM - ropeUsedM);

  let suspendFrac = 1.0;
  if (canReachGround && state.lrope >= ropeMaxGroundSnapped - 1e-4) {
    suspendFrac = 0.0;
  } else if (state.lrope > lTouchGround) {
    const band = lFullGround - lTouchGround;
    suspendFrac = band > 0.005
      ? Math.max(0, Math.min(1, (lFullGround - state.lrope) / band))
      : 0.0;
  }

  const cargoOnGround = suspendFrac <= 0.001;
  const cargoTouchingGround = suspendFrac < 0.999;
  const cargoOnChassis = cargoOnGround && cargoOverChassis;

  const Q_eff = state.Q * suspendFrac;
  const qHook_eff = cargoOnGround ? 0 : crane.qHook;
  const Qphys = Q_eff + crane.qHook;
  const Qtotal = grossMode ? (Q_eff + qHook_eff) : Q_eff;

  const f_stat = Math.min(0.08 * state.L, crane.cDefl * Qphys * Math.pow(state.L / 10, 3) * cosAlphaWorld);

  const xStatLoc = R0 + f_stat * sinAlpha;
  const yStatLoc = H0 - f_stat * cosAlpha;
  const R_boom_stat = xStatLoc * cosTheta + yStatLoc * sinTheta;
  const H_boom_stat = Math.max(1.0, tiltLiftM - xStatLoc * sinTheta + yStatLoc * cosTheta);

  let headAccel = 0;
  let slewAccel = 0;
  if (isStep) {
    const smoothAlpha = 1 - Math.exp(-dtSec / 0.14);
    if (state.prevHeadX !== null) {
      const rawHeadVel = Math.max(-2.0, Math.min(2.0, (R_boom_stat - state.prevHeadX) / dtSec));
      const nextHeadVel = state.prevHeadVel + (rawHeadVel - state.prevHeadVel) * smoothAlpha;
      headAccel = Math.max(-2.2, Math.min(2.2, (nextHeadVel - state.prevHeadVel) / dtSec));
      state.prevHeadVel = nextHeadVel;
    } else {
      state.prevHeadVel = 0;
    }
    state.prevHeadX = R_boom_stat;

    if (state.prevPhi !== null) {
      let dPhi = state.phi - state.prevPhi;
      if (dPhi > 180) dPhi -= 360;
      if (dPhi < -180) dPhi += 360;
      const rawOmega = Math.max(-0.35, Math.min(0.35, ((dPhi * Math.PI) / 180) / dtSec));
      const nextOmega = state.prevOmegaPhi + (rawOmega - state.prevOmegaPhi) * smoothAlpha;
      slewAccel = Math.max(-2.0, Math.min(2.0, ((nextOmega - state.prevOmegaPhi) / dtSec) * R_boom_stat * 0.5));
      state.prevOmegaPhi = nextOmega;
    } else {
      state.prevOmegaPhi = 0;
    }
    state.prevPhi = state.phi;
  }

  // Wind loads on inclined boom and suspended cargo (GOST 1451-77)
  // Ветровые нагрузки на наклонную стрелу и подвешенный груз (ГОСТ 1451-77)
  const lMaxGroundStat = Math.max(0.05, H_boom_stat - supportSurfaceY - cargoHeightM);
  const maxFreeRope = Math.max(0.20, lMaxGroundStat);
  const l_eff = Math.max(0.20, Math.min(state.lrope, maxFreeRope));

  const H_boom_mid_stat = Math.max(1.0, 0.5 * (pivWorldY + H_boom_stat));
  const H_cargo_stat = cargoTouchingGround
    ? (supportSurfaceY + cargoHeightM)
    : Math.max(supportSurfaceY + cargoHeightM, H_boom_stat - l_eff * Math.cos(state.pendAngle));
  const kH_boom = getWindHeightFactor(H_boom_mid_stat);
  const kH_cargo = getWindHeightFactor(Math.max(cargoHeightM * 0.5, H_cargo_stat - cargoHeightM * 0.5));

  const cxBoomEff = Math.max(0.1 * CX_BOOM_GOST, CX_BOOM_GOST * Math.pow(Math.sin(alphaWorldRad), 3));
  const A_boom = crane.boomWidth * state.L;
  const A_cargo = getGostCargoArea(state.Q) * suspendFrac;

  const qDyn0 = 0.5 * AIR_DENSITY_GOST * Math.pow(state.windV, 2);
  const qDynGust0 = 0.5 * AIR_DENSITY_GOST * Math.pow(vGust, 2);

  const Fw_boom = qDyn0 * kH_boom * cxBoomEff * A_boom;
  const Fw_cargo = qDyn0 * kH_cargo * CX_CARGO_GOST * A_cargo;
  const Fw = Fw_boom + Fw_cargo;

  const Fw_boom_gust = qDynGust0 * kH_boom * cxBoomEff * A_boom;
  const Fw_cargo_gust = qDynGust0 * kH_cargo * CX_CARGO_GOST * A_cargo;

  // Coupled damped pendulum (load sway) and first-mode elastic boom oscillator
  // Связанные затухающие колебания маятника груза и первой изгибной моды стрелы
  const omega_p = Math.sqrt(g / l_eff);
  const zeta_p = 0.08;
  const m_cargo_kg = Qphys * 1000;

  const windAccel = (Fw_cargo_gust / m_cargo_kg) * Math.cos(state.pendAngle);
  const operatorImpulseAccel = (-headAccel + slewAccel) * Math.cos(state.pendAngle);
  const pendAccel =
    -(g / l_eff) * Math.sin(state.pendAngle) -
    2 * zeta_p * omega_p * state.pendVel +
    (windAccel + operatorImpulseAccel) / l_eff;

  const omega_b = Math.max(2.2, 24.0 / state.L);
  const zeta_b = 0.095;
  const f_boom_self = crane.cDefl * (0.35 * crane.mboom) * Math.pow(state.L / 10, 3) * cosAlphaWorld;
  const f_ref = Math.min(0.08 * state.L, f_stat + f_boom_self);
  const maxVibPos = Math.min(0.35, Math.max(0.025, 0.45 * f_ref + 0.015));
  const maxVibVel = Math.min(0.85, Math.max(0.18, maxVibPos * omega_b * 2.2));
  const shockBoomDv = Math.min(0.45, Math.max(0.035, 0.35 * f_ref * omega_b));
  const windBoomDefl = ((Fw_boom_gust - Fw_boom) / 1000) * crane.cDefl * 0.45;
  const pendCouplingDefl = Math.sin(state.pendAngle) * Qphys * crane.cDefl * 0.14;
  const boomAccel =
    -Math.pow(omega_b, 2) * state.boomVibPos -
    2 * zeta_b * omega_b * state.boomVibVel +
    (windBoomDefl + pendCouplingDefl) * Math.pow(omega_b, 2);

  if (isStep) {
    if (cargoTouchingGround) {
      state.pendAngle = 0;
      state.pendVel = 0;
    } else {
      state.pendVel = Math.max(-2.2, Math.min(2.2, state.pendVel + pendAccel * dtSec));
      state.pendAngle = Math.max(-0.42, Math.min(0.42, state.pendAngle + state.pendVel * dtSec));
    }

    state.boomVibVel = Math.max(-maxVibVel, Math.min(maxVibVel, state.boomVibVel + boomAccel * dtSec));
    const nextBoomVibPos = state.boomVibPos + state.boomVibVel * dtSec;
    if (nextBoomVibPos > maxVibPos) {
      state.boomVibPos = maxVibPos;
      if (state.boomVibVel > 0) state.boomVibVel = 0;
    } else if (nextBoomVibPos < -maxVibPos) {
      state.boomVibPos = -maxVibPos;
      if (state.boomVibVel < 0) state.boomVibVel = 0;
    } else {
      state.boomVibPos = nextBoomVibPos;
    }
  }

  const f_total = Math.max(0, f_stat + state.boomVibPos);
  const dR_bend = f_total * sinAlpha;
  const dH_bend = f_total * cosAlpha;

  const xTipLoc = R0 + dR_bend;
  const yTipLoc = H0 - dH_bend;

  const R_boom = xTipLoc * cosTheta + yTipLoc * sinTheta;
  const H_boom = Math.max(1.0, tiltLiftM - xTipLoc * sinTheta + yTipLoc * cosTheta);
  const dR_theta = R_boom - (R0 + dR_bend);

  // Dynamic pendulum & vertical collision clamping against vehicle, boom, and power line pylon
  // Динамическое ограничение маятника и высоты груза относительно шасси, стрелы и опоры ЛЭП
  const lMaxGround = Math.max(0.05, H_boom - supportSurfaceY - cargoHeightM);
  const l_rope_world = cargoTouchingGround ? lMaxGround : Math.max(0.05, Math.min(state.lrope, lMaxGround));
  if (cargoTouchingGround) {
    state.pendAngle = 0;
    state.pendVel = 0;
  }
  const cargoBottomCheck = H_boom - l_rope_world * Math.cos(state.pendAngle) - cargoHeightM;
  const cargoTopCheck = H_boom - l_rope_world * Math.cos(state.pendAngle) - (state.Q > 0.05 ? SLING_H_M : 0.0);
  let vehicleBlockX = 1.5;
  if (!cargoTouchingGround) {
    const wallX = getVehicleWallXAtY(surfInfo, cargoBottomCheck);
    if (Number.isFinite(wallX)) {
      vehicleBlockX = wallX + cargoHalfW;
    }
  }
  let boomBlockX = 1.5;
  if (state.Q > 0.05) {
    const betaWorld = Math.max(0.12, alphaRad - thetaRad);
    const dyTop = Math.max(0.10, H_boom - cargoTopCheck);
    const localHalfW = getBoomHalfWidthAtDistFromTip(crane, state.L, dyTop / Math.sin(betaWorld));
    const headOffM = getHeadSheaveOffsetM(crane);
    const boomFrontX = (R_boom - headOffM) + localHalfW / Math.sin(betaWorld) - dyTop / Math.tan(betaWorld);
    boomBlockX = boomFrontX + cargoHalfW + 0.05;
  }
  const minCargoX = Math.max(1.5, vehicleBlockX, boomBlockX);
  const minSinPsi = Math.max(-0.95, Math.min(0.95, (minCargoX - R_boom) / Math.max(0.20, l_rope_world)));
  const minPendAngle = Math.asin(minSinPsi);
  if (state.pendAngle < minPendAngle) {
    state.pendAngle = minPendAngle;
    if (state.pendVel < 0) state.pendVel = 0;
  }
  const pylonTopAtBoom = getPylonSupportYAtX(R_boom, cargoHalfW, state.lepX, state.lepY);
  const rawBottomStat = H_boom_stat - l_rope_world - cargoHeightM;
  const lPylonSnapped = pylonTopAtBoom !== null
    ? snapRopeDown(Math.max(0.05, H_boom_stat - pylonTopAtBoom - cargoHeightM))
    : Infinity;
  const cargoRestingOnPylon =
    !cargoTouchingGround &&
    pylonTopAtBoom !== null &&
    l_rope_world >= lPylonSnapped - 1e-4 &&
    rawBottomStat >= pylonTopAtBoom - 0.18 &&
    rawBottomStat <= pylonTopAtBoom + 0.055;
  if (cargoRestingOnPylon) {
    state.pendAngle = 0;
    state.pendVel = 0;
  }
  const overPylonCap = Math.abs(R_boom - state.lepX) <= 0.25 + cargoHalfW - 0.01;
  if (!cargoRestingOnPylon && !(overPylonCap && cargoBottomCheck >= state.lepY - 0.08)) {
    let pylonHW = getPylonTowerHalfWidth(cargoBottomCheck, cargoTopCheck, state.lepY);
    if (
      cargoBottomCheck < state.lepY - 0.405 &&
      cargoTopCheck > state.lepY - 0.435 &&
      Math.abs(R_boom - state.lepX) >= 1.10 + cargoHalfW - 0.04
    ) {
      pylonHW = Math.max(pylonHW, 1.10);
    }
    if (pylonHW > 0.01) {
      const clearanceX = pylonHW + cargoHalfW + 0.015;
      if (R_boom < state.lepX) {
        const maxCargoX = state.lepX - clearanceX;
        if (maxCargoX >= minCargoX) {
          const maxSinPsi = Math.max(-0.95, Math.min(0.95, (maxCargoX - R_boom) / Math.max(0.20, l_rope_world)));
          const maxPendAngle = Math.asin(maxSinPsi);
          if (state.pendAngle > maxPendAngle) {
            state.pendAngle = maxPendAngle;
            if (state.pendVel > 0) state.pendVel = 0;
          }
        }
      } else if (R_boom > state.lepX) {
        const minAfterPylonX = state.lepX + clearanceX;
        const minSinPylon = Math.max(-0.95, Math.min(0.95, (minAfterPylonX - R_boom) / Math.max(0.20, l_rope_world)));
        const minPendPylon = Math.asin(minSinPylon);
        if (state.pendAngle < minPendPylon) {
          state.pendAngle = minPendPylon;
          if (state.pendVel < 0) state.pendVel = 0;
        }
      }
    }
  }
  const dR_pend_raw = l_rope_world * Math.sin(state.pendAngle);
  const R_cargo = Math.max(minCargoX, R_boom + dR_pend_raw);
  const dR_pend = R_cargo - R_boom;
  const H_cargo_raw = Math.max(supportSurfaceY + cargoHeightM, H_boom - l_rope_world * Math.cos(state.pendAngle));
  const H_bottom_raw = H_cargo_raw - cargoHeightM;
  const pylonTopAtCargo = getPylonSupportYAtX(R_cargo, cargoHalfW, state.lepX, state.lepY);
  const pylonDynFloorHit =
    !cargoTouchingGround &&
    pylonTopAtCargo !== null &&
    rawBottomStat >= pylonTopAtCargo - 0.18 &&
    H_bottom_raw <= pylonTopAtCargo + 0.005;
  const topOffsetM = state.Q > 0.05 ? SLING_H_M : 0.0;
  const boxH_m = state.Q > 0.05 ? CARGO_BOX_H_M : HOOK_H_M;
  const rawTopStat = H_boom_stat - l_rope_world - topOffsetM;
  const pylonDynCeilHit =
    !cargoTouchingGround &&
    Math.abs(R_cargo - state.lepX) < 1.10 + cargoHalfW - 0.01 &&
    rawTopStat <= state.lepY - 0.405 &&
    H_cargo_raw - topOffsetM >= state.lepY - 0.435;
  const cargoPylonClamped = cargoRestingOnPylon || pylonDynFloorHit || pylonDynCeilHit;
  let H_cargo;
  let H_cargo_bottom;
  if (cargoTouchingGround) {
    H_cargo = supportSurfaceY + cargoHeightM;
    H_cargo_bottom = supportSurfaceY;
  } else if (cargoRestingOnPylon) {
    H_cargo = pylonTopAtBoom + cargoHeightM;
    H_cargo_bottom = pylonTopAtBoom;
  } else if (pylonDynFloorHit) {
    H_cargo = pylonTopAtCargo + cargoHeightM;
    H_cargo_bottom = pylonTopAtCargo;
  } else if (pylonDynCeilHit) {
    H_cargo_bottom = Math.max(supportSurfaceY, state.lepY - 0.435 - boxH_m);
    H_cargo = H_cargo_bottom + cargoHeightM;
  } else {
    H_cargo = H_cargo_raw;
    H_cargo_bottom = Math.max(supportSurfaceY, H_cargo - cargoHeightM);
  }

  // Telescoping boom center-of-gravity shift (root section stays heavy near pivot)
  // Смещение относительного центра тяжести телескопической стрелы (тяжёлая корневая секция у пяты)
  const extFrac = crane.Lmax > crane.Lmin
    ? Math.max(0, Math.min(1, (state.L - crane.Lmin) / (crane.Lmax - crane.Lmin)))
    : 0;
  const boomCgFrac = 0.46 - 0.07 * extFrac;
  const boomCgX = -a0 + boomCgFrac * state.L * cosAlpha;
  const boomCgY = h0 + boomCgFrac * state.L * sinAlpha;
  const boomCgWorldX = boomCgX * cosTheta + boomCgY * sinTheta;

  // Rated capacity Q_allow, load moment M_load, and LMI utilization K (GOST 32575.5-2022)
  // Допустимая грузоподъёмность Q_доп, грузовой момент M_гр и коэффициент загрузки K_з (ГОСТ 32575.5-2022)
  const kL = 1 - 0.0075 * (state.L - crane.Lmin);
  const kop = computeVarioBaseKop(state.phi);

  const M_self_boom = crane.mboom * g * Math.max(0, boomCgWorldX);
  const M_self_hook = grossMode ? 0 : qHook_eff * g * R_cargo;
  const M_self_excess = kop < 0.999 ? (1 - kop) * (M_self_boom + M_self_hook) : 0;
  const M_self_hook_cap = grossMode ? 0 : crane.qHook * g * R_cargo;
  const M_self_excess_cap = kop < 0.999 ? (1 - kop) * (M_self_boom + M_self_hook_cap) : 0;

  const Q_cap_struct = crane.Qmax * kL * kop;
  const M_cap_moment = crane.Mnom * kL * kop;
  const M_cap_cargo = Math.max(0, M_cap_moment - M_self_excess_cap);
  const Q_cap_moment = M_cap_cargo / (g * R_cargo);
  const Qdop = Math.min(Q_cap_struct, Q_cap_moment);
  const Qdop_net = grossMode ? Math.max(0, Qdop - crane.qHook) : Qdop;
  const Mdop = M_cap_moment;

  const H_cargo_cg = Math.max(0.25, H_cargo - 0.5 * cargoHeightM);
  const Mw_boom_arm = Math.max(0, 0.5 * (pivWorldY + H_boom));
  const Mw = (Fw_boom * Mw_boom_arm + Fw_cargo * H_cargo_cg) / 1000;
  const Mw_piv_boom_arm = Math.max(0, 0.5 * (H_boom - pivWorldY));
  const Mw_piv_cargo_arm = H_cargo_cg - pivWorldY;
  const Mw_piv = (Fw_boom * Mw_piv_boom_arm + Fw_cargo * Mw_piv_cargo_arm) / 1000;

  const Mgr_stat = Qtotal * g * R_cargo + Mw + M_self_excess;
  const KQ_stat = Q_cap_struct > 0 ? (Qtotal / Q_cap_struct) * 100 : 0;
  const KM_stat = M_cap_moment > 0 ? (Mgr_stat / M_cap_moment) * 100 : 0;
  const K_stat = Math.max(KQ_stat, KM_stat);
  const limitPct = state.overrideActive ? 110.0 : 105.0;

  // Discrete ONK-160S cutoff valve induces a hydraulic shock spike upon overload trip
  // Дискретный клапан отсечки ОНК-160С вызывает гидроудар при резком перекрытии на перегрузе
  if (isStep) {
    if (state.safetySystem === "ONK160") {
      if (K_stat >= limitPct && !state.prevOverloadLocked && !state.shockActive) {
        state.shockActive = true;
        state.shockStartSimSec = state.simTimeSec;
        state.boomVibVel = Math.max(-maxVibVel, Math.min(maxVibVel, state.boomVibVel + shockBoomDv));
        if (!cargoTouchingGround) {
          state.pendVel = Math.max(-2.2, Math.min(2.2, state.pendVel + 0.35 / Math.max(0.5, l_rope_world)));
        }
        state.prevOverloadLocked = true;
      } else if (K_stat < limitPct - 3.0) {
        state.prevOverloadLocked = false;
      }
    } else {
      state.prevOverloadLocked = K_stat >= limitPct;
    }
  }

  let shockFactor = 0;
  if (state.shockActive) {
    const tShock = state.simTimeSec - state.shockStartSimSec;
    if (tShock >= 0 && tShock <= 4.5) {
      shockFactor = 0.25 * Math.exp(-1.2 * tShock) * Math.abs(Math.cos(3.5 * tShock));
    } else {
      state.shockActive = false;
    }
  }

  const pendTensionFactor = Math.min(0.45, Math.max(0, (l_rope_world / g) * Math.pow(state.pendVel, 2)));
  const boomDynFactor = Math.min(0.25, Math.max(0, (-boomAccel * cosAlphaWorld) / g));
  const dynRatio = cargoOnGround ? 0 : (shockFactor + pendTensionFactor + boomDynFactor);

  const dM_dyn = Qtotal * g * R_cargo * dynRatio;
  const Mgr = Mgr_stat + dM_dyn;
  const Q_dyn_hoist = Qtotal * (1 + dynRatio);

  const K_Q = Q_cap_struct > 0 ? (Q_dyn_hoist / Q_cap_struct) * 100 : 0;
  const K_M = M_cap_moment > 0 ? (Mgr / M_cap_moment) * 100 : 0;
  const K = Math.max(K_Q, K_M);
  const Qdyn = Q_dyn_hoist;

  // Luffing hydraulic cylinder force F_cyl and piston pressure P_p (GOST 16514-96)
  // Усилие на штоке F_ц и давление в поршневой полости ГЦ подъёма P_п (ГОСТ 16514-96)
  const Sp = (Math.PI * Math.pow(crane.D, 2)) / 4;
  const Sr = (Math.PI * (Math.pow(crane.D, 2) - Math.pow(crane.d, 2))) / 4;
  const cylGeom = computeCylLeverArm(crane, alphaRad);
  const rc = cylGeom.rc;

  const armBoomPiv = Math.max(0.1, boomCgWorldX - pivWorldX);
  const armCargoPiv = Math.max(0.5, R_cargo - pivWorldX);
  const boomShockMul = !cargoOnGround ? (1 + 0.5 * shockFactor) : 1.0;

  const Mpiv = (Qphys * (1 + dynRatio) * armCargoPiv + crane.mboom * boomShockMul * armBoomPiv) * g + Mw_piv;
  const Fcyl = Math.max(0, Mpiv / rc);
  const Pr = 1.80;
  const Pp = (Fcyl / HYDRAULIC_ETA + Pr * 1000 * Sr) / (Sp * 1000);
  const hydPressureTripped = Pp > crane.Pmax;

  // 3-second wind alarm delay above 14.0 m/s per crane operating rules (GOST 22827-2020)
  // Задержка 3 с при превышении скорости ветра 14.0 м/с (ГОСТ 22827-2020)
  if (isStep) {
    if (state.windV > 14.0) {
      state.windExceedTime = Math.min(3.0, state.windExceedTime + dtSec);
      if (state.windExceedTime >= 3.0) {
        state.windTripped = true;
      }
    } else {
      state.windExceedTime = 0;
      state.windTripped = false;
    }
  }

  // 6-segment Bezier boom, rope, and cargo-box distance check to power line (FNP 461, Table 3)
  // 6-сегментная Bezier-проверка расстояния стрелы, каната и корпуса груза до ЛЭП (ФНП № 461, Табл. 3)
  const ctrlLocX = 0.5 * (-a0 + R0);
  const ctrlLocY = 0.5 * (h0 + H0);
  const ctrlWorldX = ctrlLocX * cosTheta + ctrlLocY * sinTheta;
  const ctrlWorldY = tiltLiftM - ctrlLocX * sinTheta + ctrlLocY * cosTheta;
  const safeDistLep = POWER_LINE_CLEARANCE[state.powerLineKv] || 2.0;
  const protectZoneLep = POWER_LINE_PROTECT_ZONE[state.powerLineKv] || 10.0;

  let distLepBoom = Infinity;
  let lepOverheadY = null;
  let prevBx = pivWorldX;
  let prevBy = pivWorldY;
  for (let seg = 1; seg <= 6; seg++) {
    const tSeg = seg / 6;
    const mt = 1 - tSeg;
    const bx = mt * mt * pivWorldX + 2 * mt * tSeg * ctrlWorldX + tSeg * tSeg * R_boom;
    const by = mt * mt * pivWorldY + 2 * mt * tSeg * ctrlWorldY + tSeg * tSeg * H_boom;
    const dSeg = pointToSegmentDist(state.lepX, state.lepY, prevBx, prevBy, bx, by);
    if (dSeg < distLepBoom) distLepBoom = dSeg;
    const hitY = segmentOverheadHitY(prevBx, prevBy, bx, by, state.lepX, state.lepY, safeDistLep);
    if (hitY !== null && (lepOverheadY === null || hitY > lepOverheadY)) {
      lepOverheadY = hitY;
    }
    prevBx = bx;
    prevBy = by;
  }

  const distLepRope = pointToSegmentDist(state.lepX, state.lepY, R_boom, H_boom, R_cargo, H_cargo_bottom);
  const cargoBoxTopY = H_cargo - (state.Q > 0.05 ? SLING_H_M : 0);
  const distLepCargo = pointToRectDist(
    state.lepX,
    state.lepY,
    R_cargo - cargoHalfW,
    H_cargo_bottom,
    R_cargo + cargoHalfW,
    cargoBoxTopY
  );
  const hitRopeY = segmentOverheadHitY(R_boom, H_boom, R_cargo, H_cargo_bottom, state.lepX, state.lepY, safeDistLep);
  if (hitRopeY !== null && (lepOverheadY === null || hitRopeY > lepOverheadY)) {
    lepOverheadY = hitRopeY;
  }
  const hitCargoY = segmentOverheadHitY(
    R_cargo - cargoHalfW,
    cargoBoxTopY,
    R_cargo + cargoHalfW,
    cargoBoxTopY,
    state.lepX,
    state.lepY,
    safeDistLep
  );
  if (hitCargoY !== null && (lepOverheadY === null || hitCargoY > lepOverheadY)) {
    lepOverheadY = hitCargoY;
  }
  const r_lep = Math.min(distLepBoom, distLepRope, distLepCargo);
  const U_kv = parseFloat(state.powerLineKv);
  const U_lep = (18 * U_kv) / (r_lep + 0.5);
  const arcDistLep = POWER_LINE_ARC_DIST[state.powerLineKv] || 0.04;
  const lepContactTripped = r_lep <= arcDistLep;
  const lepOverheadTripped = lepOverheadY !== null;
  const lepTripped = r_lep <= safeDistLep || lepOverheadTripped;

  // Safety trip matrix & proportional PWM S-curve slowdown (90%..105%/110%)
  // Матрица аварийных блокировок и плавная S-кривая ШИМ-замедления (90%..105%/110%)
  const a2bTripped = state.lrope <= 0.20;
  const tiltTripped = state.theta > 1.5;
  const forbiddenSectorTripped = isInForbiddenSector(crane, state.phi);
  const coordWallTripped = state.coordEnabled && Math.max(R_boom, R_cargo) >= state.wallX;
  const coordCeilTripped = state.coordEnabled && H_boom >= state.ceilY;
  const coordTripped = coordWallTripped || coordCeilTripped;

  const overloadTripped = K > limitPct;
  const hardCutActive =
    overloadTripped ||
    hydPressureTripped ||
    lepTripped ||
    tiltTripped ||
    state.windTripped ||
    forbiddenSectorTripped;

  let pwmFactor = 1.0;
  if (hardCutActive) {
    pwmFactor = 0.0;
  } else if (state.safetySystem !== "ONK160") {
    if (K >= 90.0) {
      const u = Math.min(1, Math.max(0, (K - 90.0) / (limitPct - 90.0)));
      const sCurve = 1 - (3 * u * u - 2 * u * u * u);
      pwmFactor = Math.max(0.12, sCurve);
    }
    if (state.overrideActive) {
      pwmFactor = Math.min(pwmFactor, 0.25);
    }
  }

  const valveOpen = !hardCutActive;
  const Ipwm = state.safetySystem === "ONK160" ? (valveOpen ? 680 : 0) : Math.round(680 * pwmFactor);

  let overallStatus = "OK";
  if (hardCutActive || a2bTripped || coordTripped) {
    overallStatus = "ERR";
  } else if (
    K >= 90.0 ||
    Pp >= crane.Pmax * 0.90 ||
    state.windV > 14.0 ||
    r_lep <= safeDistLep * 1.35 ||
    state.overrideActive ||
    drumLimitTripped
  ) {
    overallStatus = "WARN";
  }

  state.calc = {
    crane,
    a0,
    h0,
    isGrossMode: grossMode,
    supportGeom,
    tiltLiftM,
    boomCgFrac,
    Q_eff,
    qHook_eff,
    suspendFrac,
    Qphys,
    Qtotal,
    Qdyn,
    dynRatio,
    R0,
    H0,
    f_stat,
    f_total,
    dR: dR_bend,
    dH_bend,
    dR_theta,
    dR_pend,
    R_boom_stat,
    H_boom_stat,
    R_boom,
    H_boom,
    R: R_cargo,
    H: H_boom,
    H_cargo,
    H_cargo_bottom,
    lMaxGround,
    lMaxGroundStat,
    lMaxDrum,
    drumRemainingM,
    reeving,
    drumLimitTripped,
    ropeMaxSnapped,
    supportSurfaceY,
    cargoOverChassis,
    cargoOnChassis,
    cargoOnGround,
    cargoTouchingGround,
    cargoRestingOnPylon,
    cargoPylonClamped,
    maxVibVel,
    shockBoomDv,
    l_rope_world,
    pivWorldX,
    pivWorldY,
    kL,
    kop,
    Q_cap_struct,
    M_cap_moment,
    M_cap_cargo,
    M_self_excess,
    M_self_excess_cap,
    Qdop,
    Qdop_net,
    Mdop,
    Mw,
    Mw_piv,
    dM_dyn,
    Mgr,
    K_Q,
    K_M,
    K,
    Sp,
    Sr,
    rc,
    cylLen: cylGeom.cylLen,
    Mpiv,
    Fcyl,
    Pr,
    Pp,
    hydPressureTripped,
    qDyn0,
    kH_boom,
    kH_cargo,
    cxBoomEff,
    A_boom,
    A_cargo,
    Fw_boom,
    Fw_cargo,
    Fw,
    r_lep,
    U_kv,
    U_lep,
    safeDistLep,
    arcDistLep,
    protectZoneLep,
    lepOverheadY,
    lepContactTripped,
    lepOverheadTripped,
    lepTripped,
    a2bTripped,
    tiltTripped,
    forbiddenSectorTripped,
    coordWallTripped,
    coordCeilTripped,
    coordTripped,
    limitPct,
    overloadTripped,
    hardCutActive,
    valveOpen,
    pwmFactor,
    Ipwm,
    overallStatus
  };

  if (isStep) {
    const evMeta = buildSafetyEventMeta(state.calc);
    if (evMeta.signature !== state.lastEventSignature) {
      if (typeof logTelemetryEvent === "function") {
        logTelemetryEvent(overallStatus, evMeta.reason);
      }
      state.lastEventSignature = evMeta.signature;
    }
  }
}
