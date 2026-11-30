/*
 * LMI Simulator — Canvas 2D Renderers (Crane Schematic, Outrigger Mini-Map, Recorder & Load Chart)
 * Отрисовка 2D-схемы крана, мини-карты опор, самописца регистратора параметров и кривой Q(R)
 */
"use strict";

function cacheThemePalette() {
  const styles = getComputedStyle(document.documentElement);
  const readVar = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  state.palette = {
    bgCard: readVar("--bg-card", "#FFFFFF"),
    bgCell: readVar("--bg-cell", "#F8FAFC"),
    borderCol: readVar("--border-color", "#D1D5DB"),
    textPrim: readVar("--text-primary", "#0A0A0A"),
    textSec: readVar("--text-secondary", "#4B5563"),
    strokeMain: readVar("--crane-stroke", "#0A0A0A"),
    fillMain: readVar("--crane-fill", "#FFFFFF"),
    hatchColor: readVar("--crane-hatch", "#E5E7EB"),
    gridDot: readVar("--canvas-grid", "rgba(0,0,0,0.15)"),
    gridSub: readVar("--canvas-subgrid", "rgba(0,0,0,0.07)"),
    okCol: readVar("--status-ok", "#16A34A"),
    warnCol: readVar("--status-warn", "#D97706"),
    errCol: readVar("--status-err", "#D71921"),
    blueCol: readVar("--accent-blue", "#4A6B8A"),
    fontSans: readVar("--font-sans", "Inter, sans-serif"),
    fontMono: readVar("--font-mono", "JetBrains Mono, monospace")
  };
}

function getPalette() {
  if (!state.palette || !state.palette.strokeMain) {
    cacheThemePalette();
  }
  return state.palette;
}

// Match backing canvas resolution to devicePixelRatio * uiZoom for crisp lines at any zoom
// Синхронизация буфера canvas с devicePixelRatio * uiZoom для чётких линий на любом масштабе
function syncCanvasResolution(canvas) {
  const w = canvas.offsetWidth || 300;
  const h = canvas.offsetHeight || 200;
  const dpr = Math.min(3, (window.devicePixelRatio || 1) * state.uiZoom);
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawLabelPill(ctx, text, cx, cy, textColor, bgColor, borderColor, fontSpec) {
  ctx.save();
  ctx.font = fontSpec;
  const tw = ctx.measureText(text).width;
  const padX = 5;
  const boxH = 16;
  const boxW = tw + padX * 2;
  const x0 = cx - boxW / 2;
  const y0 = cy - boxH / 2;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x0, y0, boxW, boxH, 4);
  } else {
    ctx.rect(x0, y0, boxW, boxH);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawArrowHead(ctx, tipX, tipY, dirAngle, size, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(dirAngle - 0.42), tipY - size * Math.sin(dirAngle - 0.42));
  ctx.lineTo(tipX - size * Math.cos(dirAngle + 0.42), tipY - size * Math.sin(dirAngle + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Unified 1:1 CAD hook block + J-hook with safety latch (shared between Q = 0 and Q > 0)
// Единая CAD-подвеска с обоймой, шкивом, J-крюком и защёлкой (масштаб 1:1 для Q = 0 и Q > 0)
function drawHookAssembly(ctx, bw, totalH, outlineCol, sheaveCol, fillCol, latchCol) {
  const blockH = totalH * 0.46;
  const shankY = blockH + (totalH - blockH) * 0.22;
  const hookLw = Math.max(1.4, Math.min(2.6, bw * 0.14));
  const hookR = Math.max(2.2, Math.min(bw * 0.38, (totalH - shankY - hookLw * 0.6) * 0.52));
  const hookCy = totalH - hookR - hookLw * 0.55;

  ctx.fillStyle = fillCol;
  ctx.strokeStyle = outlineCol;
  ctx.lineWidth = Math.max(1.3, Math.min(1.8, bw * 0.08));
  ctx.beginPath();
  ctx.moveTo(-bw * 0.38, 0);
  ctx.lineTo(bw * 0.38, 0);
  ctx.lineTo(bw * 0.50, blockH * 0.78);
  ctx.lineTo(bw * 0.32, blockH);
  ctx.lineTo(-bw * 0.32, blockH);
  ctx.lineTo(-bw * 0.50, blockH * 0.78);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (blockH >= 5.5) {
    const shR = Math.max(1.5, Math.min(bw * 0.26, blockH * 0.31));
    ctx.strokeStyle = sheaveCol;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(0, blockH * 0.48, shR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = sheaveCol;
    ctx.beginPath();
    ctx.arc(0, blockH * 0.48, Math.max(0.8, shR * 0.30), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = outlineCol;
  ctx.lineWidth = hookLw;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, blockH);
  ctx.lineTo(0, shankY);
  ctx.arc(0, hookCy, hookR, -Math.PI * 0.42, Math.PI * 0.92, false);
  ctx.stroke();

  ctx.strokeStyle = latchCol;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(0, shankY + 0.4);
  ctx.lineTo(-hookR * 0.90, hookCy + hookR * 0.24);
  ctx.stroke();

  return hookCy + hookR;
}

// Top-down outrigger & slew azimuth mini-map overlay (240° over-cab forbidden sector + VarioBase)
// Вид сверху: мини-карта опорного контура, азимута φ и запретного сектора над кабиной
function drawOutriggerMiniMap(ctx, w, h, topY, c, pal) {
  const boxW = 148;
  const boxH = 128;
  if (w < 380 || topY + boxH + 46 > h) return;

  const x0 = 10;
  const y0 = topY;
  const cx = x0 + boxW * 0.5;
  const cy = y0 + boxH * 0.5 + 3;
  const maxR = 38;

  ctx.save();
  ctx.fillStyle = pal.bgCard;
  ctx.globalAlpha = 0.94;
  ctx.strokeStyle = pal.borderCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x0, y0, boxW, boxH, 6);
  } else {
    ctx.rect(x0, y0, boxW, boxH);
  }
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.font = "700 9px " + pal.fontMono;
  ctx.fillStyle = pal.textSec;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const modeLbl = isVarioBaseActive()
    ? t("canvas.mmVario")
    : state.outriggerMode === "0"
      ? t("canvas.mmTires")
      : t("canvas.mmOutriggers", { pct: state.outriggerMode });
  ctx.fillText(modeLbl, x0 + 7, y0 + 6);

  ctx.textAlign = "right";
  ctx.fillStyle = c.forbiddenSectorTripped ? pal.errCol : c.kop < 0.99 ? pal.warnCol : pal.okCol;
  ctx.fillText(`k = ${c.kop.toFixed(2)}`, x0 + boxW - 7, y0 + 6);

  const hasZone240 = state.safetySystem !== "LICCON" && c.crane.workZoneDeg < 360;
  if (hasZone240) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR + 4, (120 * Math.PI) / 180, (240 * Math.PI) / 180);
    ctx.closePath();
    ctx.fillStyle = c.forbiddenSectorTripped ? "rgba(215, 25, 33, 0.28)" : "rgba(215, 25, 33, 0.12)";
    ctx.fill();
    ctx.strokeStyle = pal.errCol;
    ctx.lineWidth = 0.8;
    ctx.setLineDash([3, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.strokeStyle = pal.gridSub;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.stroke();

  const onWheels = state.outriggerMode === "0";
  const getLegRadius = (legKey) => {
    if (onWheels) return 0.28;
    if (isVarioBaseActive()) return mapOutriggerExtensionToRadius(state.varioLegs[legKey]);
    return state.outriggerMode === "50" ? 0.62 : 1.00;
  };

  const legs = [
    { key: "RL", lbl: t("canvas.mmRL"), ang: 45, r: getLegRadius("RL") },
    { key: "FL", lbl: t("canvas.mmFL"), ang: 135, r: getLegRadius("FL") },
    { key: "FR", lbl: t("canvas.mmFR"), ang: 225, r: getLegRadius("FR") },
    { key: "RR", lbl: t("canvas.mmRR"), ang: 315, r: getLegRadius("RR") }
  ];

  const legPts = legs.map((lg) => {
    const rad = (lg.ang * Math.PI) / 180;
    const dist = lg.r * maxR;
    return {
      ...lg,
      x: cx + Math.cos(rad) * dist,
      y: cy + Math.sin(rad) * dist,
      lx: cx + Math.cos(rad) * (maxR + 12),
      ly: cy + Math.sin(rad) * (maxR + 11)
    };
  });

  ctx.beginPath();
  legPts.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
  ctx.fillStyle = onWheels ? "rgba(217, 119, 6, 0.16)" : "rgba(74, 107, 138, 0.16)";
  ctx.fill();
  ctx.strokeStyle = onWheels ? pal.warnCol : pal.blueCol;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = pal.fillMain;
  ctx.strokeStyle = pal.strokeMain;
  ctx.lineWidth = 1.2;
  ctx.fillRect(cx - 17, cy - 7, 34, 14);
  ctx.strokeRect(cx - 17, cy - 7, 34, 14);

  ctx.fillStyle = pal.hatchColor;
  ctx.fillRect(cx - 22, cy - 6, 6, 12);
  ctx.strokeRect(cx - 22, cy - 6, 6, 12);

  legPts.forEach((pt) => {
    if (!onWheels) {
      ctx.strokeStyle = pal.strokeMain;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();

      ctx.fillStyle = pt.r < 0.99 ? pal.warnCol : pal.okCol;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = "600 8px " + pal.fontMono;
    ctx.fillStyle = pal.textSec;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pt.lbl, pt.lx, pt.ly);
  });

  const phiRad = (state.phi * Math.PI) / 180;
  const arrowLen = maxR + 2;
  const tipX = cx + Math.cos(phiRad) * arrowLen;
  const tipY = cy + Math.sin(phiRad) * arrowLen;
  const boomCol = c.forbiddenSectorTripped ? pal.errCol : pal.strokeMain;

  ctx.strokeStyle = boomCol;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  drawArrowHead(ctx, tipX, tipY, phiRad, 5.5, boomCol);

  ctx.fillStyle = pal.bgCard;
  ctx.strokeStyle = boomCol;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.font = "700 9px " + pal.fontMono;
  ctx.fillStyle = pal.textSec;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(`φ = ${Math.round(state.phi)}°`, x0 + 7, y0 + boxH - 4);

  ctx.textAlign = "right";
  ctx.fillStyle = hasZone240 ? pal.errCol : pal.okCol;
  ctx.fillText(hasZone240 ? "240°" : "360°", x0 + boxW - 7, y0 + boxH - 4);

  ctx.restore();
}

// Main 2D side-elevation crane kinematic schematic with interactive camera & force vectors
// Основная 2D-схема автокрана с камерой, упругой стрелой, CAD-гидроцилиндром, ЛЭП и векторами сил
function drawCraneSchematic() {
  const canvas = document.getElementById("craneCanvas");
  if (!canvas) return;
  const { ctx, w, h } = syncCanvasResolution(canvas);
  const c = state.calc;
  if (!c || !c.crane) return;

  const pal = getPalette();
  const {
    bgCard,
    bgCell,
    borderCol,
    strokeMain,
    fillMain,
    hatchColor,
    textSec,
    gridDot,
    okCol,
    warnCol,
    errCol,
    blueCol,
    fontMono
  } = pal;

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = gridDot;
  const dotStep = 22;
  for (let gx = 12; gx < w; gx += dotStep) {
    for (let gy = 12; gy < h; gy += dotStep) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  if (state.windV > 0.1) {
    ctx.save();
    ctx.strokeStyle = state.windV > 14.0 ? warnCol : blueCol;
    ctx.globalAlpha = Math.min(0.55, 0.12 + (state.windV / 24.0) * 0.42);
    ctx.lineWidth = state.windV > 14.0 ? 1.6 : 1.15;
    for (let i = 0; i < state.windParticles.length; i++) {
      const p = state.windParticles[i];
      const px = p.x * w;
      const py = 36 + p.y * (h - 90);
      const lineLen = p.len * (0.6 + (state.windV / 16.0) * 0.8);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + lineLen, py);
      ctx.lineTo(px + lineLen - 4, py - 2.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Adaptive viewport bounds & ground-anchored camera transform
  // Адаптивные границы кадра и привязка камеры к уровню грунта
  const minWorldX = c.crane.chassisLeft - 1.4;
  const focusRightM = Math.max(c.R_boom_stat, c.R, c.crane.chassisRight + 1.5);
  const maxWorldX =
    state.cameraMode === "focus"
      ? Math.max(focusRightM + 3.6, c.crane.chassisRight + 6.5)
      : Math.max(focusRightM + 3.8, state.lepX + c.safeDistLep + 2.8);
  const minWorldY = 0;
  const boomTopMargin = Math.max(2.4, c.H_boom_stat * 0.08);
  const lepInFocusView = state.cameraMode === "focus" && (state.lepX - c.safeDistLep < maxWorldX);
  const maxWorldY =
    state.cameraMode === "focus"
      ? Math.max(c.H_boom_stat + boomTopMargin, lepInFocusView ? (state.lepY + 2.6) : 10.5, 10.5)
      : Math.max(c.H_boom_stat + boomTopMargin, state.lepY + c.safeDistLep + 2.8, 11.5);

  const padLeft = 30;
  const padRight = 64;
  const padTop = 52;
  const padBottom = 72;
  const availW = Math.max(120, w - padLeft - padRight);
  const availH = Math.max(120, h - padTop - padBottom);

  const baseScale = Math.min(availW / (maxWorldX - minWorldX), availH / (maxWorldY - minWorldY));
  const scale = baseScale * state.camZoom;
  const sceneW = (maxWorldX - minWorldX) * scale;
  const sceneH = (maxWorldY - minWorldY) * scale;
  const maxPanX = Math.max(availW * 0.90, sceneW * 0.60 + availW * 0.45);
  const maxPanYPos = Math.max(availH * 0.90, sceneH + availH * 0.35);
  const maxPanYNeg = Math.max(availH * 0.85, availH * 0.65 + sceneH * 0.25);
  state.camPanX = Math.max(-maxPanX, Math.min(maxPanX, state.camPanX));
  state.camPanY = Math.max(-maxPanYNeg, Math.min(maxPanYPos, state.camPanY));

  const worldCenterX = (minWorldX + maxWorldX) / 2;
  const screenCenterX = padLeft + availW / 2 + state.camPanX;
  const groundBaseY = padTop + availH;
  state.camView = {
    padLeft,
    padTop,
    availW,
    availH,
    groundBaseY,
    centerScreenX: padLeft + availW / 2,
    centerScreenY: padTop + availH / 2
  };

  const toX = (xm) => screenCenterX + (xm - worldCenterX) * scale;
  const toY = (ym) => groundBaseY + state.camPanY - (ym - minWorldY) * scale;
  const m2px = (m) => m * scale;

  const yGround = toY(0);
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(0, yGround);
  ctx.lineTo(w, yGround);
  ctx.stroke();

  ctx.strokeStyle = textSec;
  ctx.lineWidth = 1;
  for (let hx = 0; hx < w; hx += 14) {
    ctx.beginPath();
    ctx.moveTo(hx, yGround);
    ctx.lineTo(hx - 7, yGround + 8);
    ctx.stroke();
  }

  const xAxis0 = toX(0);
  const coordPills = [];

  if (state.coordEnabled) {
    const xWallPx = toX(state.wallX);
    const yCeilPx = toY(state.ceilY);
    const labelFont = "700 10px " + fontMono;

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = c.coordWallTripped ? errCol : blueCol;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(xWallPx, 0);
    ctx.lineTo(xWallPx, yGround);
    ctx.stroke();

    ctx.strokeStyle = c.coordCeilTripped ? errCol : blueCol;
    ctx.beginPath();
    ctx.moveTo(0, yCeilPx);
    ctx.lineTo(w, yCeilPx);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = labelFont;
    const wallText = t("canvas.wallX", { x: state.wallX.toFixed(1) });
    const ceilText = t("canvas.ceilY", { y: state.ceilY.toFixed(1) });
    const wallHalfW = ctx.measureText(wallText).width * 0.5 + 6;
    const ceilHalfW = ctx.measureText(ceilText).width * 0.5 + 6;
    ctx.restore();

    let wallPill = null;
    if (xWallPx > 12 && xWallPx < w - 12 && yGround > padTop + 26) {
      const wallLabelX = Math.max(170 + wallHalfW, Math.min(w - wallHalfW - 8, xWallPx));
      const wallLabelY = padTop + 14;
      wallPill = { x: wallLabelX, y: wallLabelY, hw: wallHalfW };
      coordPills.push(wallPill);
      drawLabelPill(
        ctx,
        wallText,
        wallLabelX,
        wallLabelY,
        c.coordWallTripped ? errCol : blueCol,
        bgCard,
        c.coordWallTripped ? errCol : borderCol,
        labelFont
      );
    }

    if (yCeilPx > padTop && yCeilPx < yGround - 10) {
      let ceilLabelX = Math.max(170 + ceilHalfW, w - ceilHalfW - 8);
      let ceilLabelY = Math.max(padTop + 14, yCeilPx - 12);

      // Avoid overlap between Wall X and Ceiling Y label pills
      // Разведение плашек «Стена X» и «Потолок Y» при сближении в верхней части холста
      if (
        wallPill &&
        Math.abs(ceilLabelX - wallPill.x) < wallPill.hw + ceilHalfW + 8 &&
        Math.abs(ceilLabelY - wallPill.y) < 20
      ) {
        const belowCeilY = yCeilPx + 13;
        const leftCeilX = wallPill.x - wallPill.hw - ceilHalfW - 8;
        if (belowCeilY < yGround - 12 && Math.abs(belowCeilY - wallPill.y) >= 20) {
          ceilLabelY = belowCeilY;
        } else if (leftCeilX - ceilHalfW >= 168) {
          ceilLabelX = leftCeilX;
        } else {
          ceilLabelY = Math.min(yGround - 12, wallPill.y + 21);
        }
      }

      coordPills.push({ x: ceilLabelX, y: ceilLabelY, hw: ceilHalfW });
      drawLabelPill(
        ctx,
        ceilText,
        ceilLabelX,
        ceilLabelY,
        c.coordCeilTripped ? errCol : blueCol,
        bgCard,
        c.coordCeilTripped ? errCol : borderCol,
        labelFont
      );
    }
  }

  const xLepPx = toX(state.lepX);
  const yLepPx = toY(state.lepY);
  const rSafePx = c.safeDistLep * scale;

  ctx.save();
  if (c.lepOverheadTripped) {
    const corridorH = Math.max(0, yLepPx);
    if (corridorH > 1) {
      const topY = Math.min(0, yLepPx - rSafePx - 2);
      const grad = ctx.createLinearGradient(0, yLepPx, 0, 0);
      grad.addColorStop(0, "rgba(215, 25, 33, 0.13)");
      grad.addColorStop(0.85, "rgba(215, 25, 33, 0.09)");
      grad.addColorStop(1, "rgba(215, 25, 33, 0.02)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xLepPx - rSafePx, topY);
      ctx.lineTo(xLepPx - rSafePx, yLepPx);
      ctx.arc(xLepPx, yLepPx, rSafePx, Math.PI, 0, false);
      ctx.lineTo(xLepPx + rSafePx, topY);
      ctx.closePath();
      ctx.fill();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = errCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(xLepPx - rSafePx, yLepPx);
      ctx.lineTo(xLepPx - rSafePx, 0);
      ctx.moveTo(xLepPx + rSafePx, yLepPx);
      ctx.lineTo(xLepPx + rSafePx, 0);
      ctx.stroke();
    }
  }

  ctx.beginPath();
  ctx.arc(xLepPx, yLepPx, rSafePx, 0, Math.PI * 2);
  ctx.fillStyle = c.lepTripped ? "rgba(215, 25, 33, 0.18)" : "rgba(217, 119, 6, 0.08)";
  ctx.fill();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = c.lepTripped ? errCol : warnCol;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xLepPx - 0.9 * scale, yGround);
  ctx.lineTo(xLepPx - 0.25 * scale, yLepPx);
  ctx.lineTo(xLepPx + 0.25 * scale, yLepPx);
  ctx.lineTo(xLepPx + 0.9 * scale, yGround);
  ctx.moveTo(xLepPx - 1.1 * scale, yLepPx + 0.4 * scale);
  ctx.lineTo(xLepPx + 1.1 * scale, yLepPx + 0.4 * scale);
  ctx.stroke();

  ctx.fillStyle = c.lepTripped ? errCol : warnCol;
  ctx.beginPath();
  ctx.arc(xLepPx, yLepPx, 5, 0, Math.PI * 2);
  ctx.fill();

  const thetaRad = (state.theta * Math.PI) / 180;
  const alphaRad = (state.alpha * Math.PI) / 180;

  const { onOutriggers, outSpanLeft, outSpanRight, beamLeftM, beamRightM } = c.supportGeom;
  let headR = Math.max(4.5, m2px(0.26));
  let ropeHalfGap = 2.0;
  let sheaveShiftPx = 3.5;

  ctx.save();
  ctx.translate(toX(0), toY(c.tiltLiftM));
  ctx.rotate(thetaRad);

  if (onOutriggers) {
    const beamY = -m2px(0.55);
    const beamLeft = m2px(beamLeftM);
    const beamRight = m2px(beamRightM);

    ctx.strokeStyle = strokeMain;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(beamLeft, beamY);
    ctx.lineTo(beamRight, beamY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(beamLeft, beamY);
    ctx.lineTo(beamLeft, -m2px(0.06));
    ctx.stroke();
    ctx.fillStyle = isVarioBaseActive() && outSpanLeft < 0.99 ? warnCol : strokeMain;
    ctx.fillRect(beamLeft - m2px(0.35), -m2px(0.09), m2px(0.7), m2px(0.09));

    ctx.beginPath();
    ctx.moveTo(beamRight, beamY);
    ctx.lineTo(beamRight, -m2px(0.06));
    ctx.stroke();
    ctx.fillStyle = isVarioBaseActive() && outSpanRight < 0.99 ? warnCol : strokeMain;
    ctx.fillRect(beamRight - m2px(0.35), -m2px(0.09), m2px(0.7), m2px(0.09));
  }

  ctx.fillStyle = fillMain;
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 1.8;
  const chLeft = m2px(c.crane.chassisLeft);
  const chRight = m2px(c.crane.chassisRight);
  const chW = chRight - chLeft;
  const deckH = c.crane.deckH;
  const chTop = -m2px(deckH);
  const frameThick = m2px(Math.min(0.68, deckH * 0.50));
  ctx.fillRect(chLeft, chTop, chW, frameThick);
  ctx.strokeRect(chLeft, chTop, chW, frameThick);

  const cabLenPx = m2px(c.crane.cabLen);
  const cabH = m2px(0.92);
  ctx.beginPath();
  ctx.moveTo(chLeft, chTop);
  ctx.lineTo(chLeft + m2px(0.32), chTop - cabH);
  ctx.lineTo(chLeft + cabLenPx, chTop - cabH);
  ctx.lineTo(chLeft + cabLenPx, chTop);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const wheelR = m2px(c.crane.wheelR);
  const wheelY = -wheelR - (onOutriggers ? m2px(0.12) : 0);
  for (let i = 0; i < c.crane.axleXs.length; i++) {
    const wx = m2px(c.crane.axleXs[i]);
    ctx.fillStyle = fillMain;
    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  }

  const opuTopH = deckH + 0.22;
  const opuHalfW = m2px(Math.min(1.05, 0.72 + (c.crane.Qmax / 100) * 0.30));
  ctx.fillStyle = hatchColor;
  ctx.fillRect(-opuHalfW, -m2px(opuTopH), opuHalfW * 2, m2px(0.22));
  ctx.strokeRect(-opuHalfW, -m2px(opuTopH), opuHalfW * 2, m2px(0.22));

  const platTopH = Math.max(opuTopH + 1.05, c.h0 + 0.24);
  const platTop = -m2px(platTopH);
  const platLeftPx = m2px(c.crane.platLeft);
  const platRightPx = m2px(c.crane.platRight);
  ctx.fillStyle = fillMain;
  ctx.beginPath();
  ctx.moveTo(platLeftPx, -m2px(opuTopH));
  ctx.lineTo(platLeftPx, platTop);
  ctx.lineTo(platRightPx, platTop);
  ctx.lineTo(platRightPx + m2px(0.25), -m2px(opuTopH));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const cwLeftPx = m2px(c.crane.cwLeft);
  const cwW = Math.max(m2px(0.45), platLeftPx - cwLeftPx + m2px(0.15));
  const cwH = Math.max(m2px(0.85), (platTopH - opuTopH) * scale * 0.82);
  ctx.fillStyle = hatchColor;
  ctx.fillRect(cwLeftPx, platTop + m2px(0.08), cwW, cwH);
  ctx.strokeRect(cwLeftPx, platTop + m2px(0.08), cwW, cwH);

  // Align boom sheave outer tangent with worldHeadX = toX(R_boom) for 0.00 m visual/physics sync
  // Совмещение касательной шкива оголовка с worldHeadX = toX(R_boom) для точного 1:1 совпадения
  const rootThickness = Math.max(3.2, m2px(c.crane.boomWidth));
  const tipThickness = Math.max(3.2, m2px(getBoomTipWidthM(c.crane)));
  const pivR = Math.max(4.5, rootThickness * 0.5 + 1.2);
  headR = Math.max(4.5, tipThickness * 0.5 + 1.5);
  ropeHalfGap = Math.min(2.6, Math.max(1.5, headR * 0.26));
  sheaveShiftPx = Math.max(2.0, headR - ropeHalfGap);
  const shiftLocX = -sheaveShiftPx * Math.cos(thetaRad);
  const shiftLocY = sheaveShiftPx * Math.sin(thetaRad);

  const pivX = -m2px(c.a0);
  const pivY = -m2px(c.h0);

  const rigidX = m2px(c.R0) + shiftLocX;
  const rigidY = -m2px(c.H0) + shiftLocY;
  const headX = m2px(c.R0 + c.dR) + shiftLocX;
  const headY = -m2px(c.H0 - c.dH_bend) + shiftLocY;

  const ctrlX = (pivX + rigidX) * 0.5;
  const ctrlY = (pivY + rigidY) * 0.5;

  const boomPointAt = (tParam) => {
    const mt = 1 - tParam;
    return {
      x: mt * mt * pivX + 2 * mt * tParam * ctrlX + tParam * tParam * headX,
      y: mt * mt * pivY + 2 * mt * tParam * ctrlY + tParam * tParam * headY
    };
  };

  const boomSubCtrl = (t0, t1) => {
    const mt0 = 1 - t0;
    const mt1 = 1 - t1;
    return {
      x: mt0 * mt1 * pivX + (t0 * mt1 + t1 * mt0) * ctrlX + t0 * t1 * headX,
      y: mt0 * mt1 * pivY + (t0 * mt1 + t1 * mt0) * ctrlY + t0 * t1 * headY
    };
  };

  const boomLayout = computeBoomSectionLayout(c.crane, state.L);
  const totalSections = boomLayout.totalSections;
  const tRootDraw = boomLayout.tRootDraw;

  const cylBaseX = m2px(c.crane.cylBaseX);
  const cylBaseY = -m2px(c.crane.cylBaseY);
  const tAttach = Math.min(tRootDraw * 0.92, c.crane.cylAttachM / state.L);
  const attachPt = boomPointAt(tAttach);

  const cylDx = attachPt.x - cylBaseX;
  const cylDy = attachPt.y - cylBaseY;
  const cylTotalPx = Math.max(1, Math.hypot(cylDx, cylDy));
  const barrelPx = Math.min(cylTotalPx * 0.88, m2px(c.crane.cylAttachM * 0.62));
  const cylAngle = Math.atan2(cylDy, cylDx);
  const barrelW = Math.max(5.2, m2px(c.crane.D * 1.15));
  const rodW = Math.max(2.6, Math.min(barrelW - 2.2, m2px(c.crane.d)));
  const glandLen = Math.max(3.5, Math.min(8.5, barrelPx * 0.14));
  const glandW = barrelW + Math.max(2.0, m2px(0.05));
  const cylStroke = c.hydPressureTripped ? errCol : strokeMain;
  const rodStroke = (c.hydPressureTripped || c.K > c.limitPct) ? errCol : strokeMain;
  const pinR = Math.max(2.6, Math.min(5.2, barrelW * 0.36));

  ctx.save();
  ctx.translate(cylBaseX, cylBaseY);
  ctx.rotate(cylAngle);

  ctx.fillStyle = hatchColor;
  ctx.strokeStyle = rodStroke;
  ctx.lineWidth = 1.25;
  ctx.fillRect(barrelPx - 1, -rodW * 0.5, Math.max(1, cylTotalPx - barrelPx + 1), rodW);
  ctx.strokeRect(barrelPx - 1, -rodW * 0.5, Math.max(1, cylTotalPx - barrelPx + 1), rodW);

  ctx.fillStyle = fillMain;
  ctx.strokeStyle = cylStroke;
  ctx.lineWidth = 1.6;
  ctx.fillRect(0, -barrelW * 0.5, barrelPx, barrelW);
  ctx.strokeRect(0, -barrelW * 0.5, barrelPx, barrelW);

  ctx.fillStyle = hatchColor;
  ctx.strokeStyle = cylStroke;
  ctx.lineWidth = 1.35;
  ctx.fillRect(barrelPx - glandLen, -glandW * 0.5, glandLen, glandW);
  ctx.strokeRect(barrelPx - glandLen, -glandW * 0.5, glandLen, glandW);

  [0, cylTotalPx].forEach((pxPin) => {
    ctx.fillStyle = fillMain;
    ctx.strokeStyle = cylStroke;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.arc(pxPin, 0, pinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = cylStroke;
    ctx.beginPath();
    ctx.arc(pxPin, 0, Math.max(1.0, pinR * 0.35), 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();

  const boomSegments = boomLayout.segments;

  const drawSectionCap = (tParam, fullWidthPx) => {
    const pt = boomPointAt(tParam);
    const tx = 2 * (1 - tParam) * (ctrlX - pivX) + 2 * tParam * (headX - ctrlX);
    const ty = 2 * (1 - tParam) * (ctrlY - pivY) + 2 * tParam * (headY - ctrlY);
    const tLen = Math.max(1e-6, Math.hypot(tx, ty));
    const nx = -ty / tLen;
    const ny = tx / tLen;
    const halfW = fullWidthPx * 0.5;
    ctx.strokeStyle = strokeMain;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * halfW, pt.y - ny * halfW);
    ctx.lineTo(pt.x + nx * halfW, pt.y + ny * halfW);
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = "butt";
  for (let s = 0; s < boomSegments.length; s++) {
    const seg = boomSegments[s];
    const p0 = boomPointAt(seg.t0);
    const pCtrl = boomSubCtrl(seg.t0, seg.t1);
    const p1 = boomPointAt(seg.t1);

    const widthScale = 1 - (seg.idx / totalSections) * 0.55;
    const thickness = Math.max(3.2, m2px(c.crane.boomWidth * widthScale));

    ctx.strokeStyle = strokeMain;
    ctx.lineWidth = thickness + 2.4;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(pCtrl.x, pCtrl.y, p1.x, p1.y);
    ctx.stroke();

    ctx.strokeStyle = seg.idx === 0 ? fillMain : hatchColor;
    ctx.lineWidth = Math.max(1.5, thickness - 1.5);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(pCtrl.x, pCtrl.y, p1.x, p1.y);
    ctx.stroke();

    if (s === 0) {
      drawSectionCap(0, thickness + 2.4);
    }
    drawSectionCap(seg.t1, thickness + 2.4);
  }
  ctx.restore();

  [[pivX, pivY, pivR], [headX, headY, headR]].forEach(([px, py, rad]) => {
    ctx.fillStyle = fillMain;
    ctx.strokeStyle = strokeMain;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(1.8, rad * 0.4), 0, Math.PI * 2);
    ctx.stroke();
  });

  const anemBaseY = headY - headR;
  const anemY = anemBaseY - Math.max(8, m2px(0.35));
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(headX, anemBaseY);
  ctx.lineTo(headX, anemY);
  ctx.stroke();
  for (let arm = 0; arm < 3; arm++) {
    const ang = state.anemAngle + (arm * Math.PI * 2) / 3;
    const cupX = headX + Math.cos(ang) * 7;
    const cupY = anemY + Math.sin(ang) * 3.5;
    ctx.beginPath();
    ctx.moveTo(headX, anemY);
    ctx.lineTo(cupX, cupY);
    ctx.stroke();
    ctx.fillStyle = state.windV > 14.0 ? errCol : strokeMain;
    ctx.beginPath();
    ctx.arc(cupX, cupY, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.setLineDash([7, 3, 2, 3]);
  ctx.strokeStyle = blueCol;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(0, m2px(0.12));
  ctx.lineTo(0, platTop - m2px(0.35));
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  const worldHeadX = toX(c.R_boom);
  const worldHeadY = toY(c.H_boom);

  const isLoaded = state.Q > 0.05;
  const hookW = Math.max(7, m2px(HOOK_W_M));
  const hookH = Math.max(11, m2px(HOOK_H_M));
  const cargoSize = isLoaded ? Math.max(12, m2px(CARGO_WIDTH_M)) : hookW;
  const slingPx = isLoaded ? Math.max(hookH + 4, m2px(SLING_H_M)) : 0;
  const cargoBoxH = isLoaded ? Math.max(8, m2px(CARGO_BOX_H_M)) : hookH;
  const cargoH = slingPx + cargoBoxH;
  const cosPsi = Math.cos(state.pendAngle);

  const ropeOriginX = worldHeadX;
  const ropeOriginY = worldHeadY;

  const ySurfacePx = toY(c.supportSurfaceY);
  const a2bSwitchDrop = Math.max(headR + 5, Math.min(headR + 12, m2px(0.25)));
  const minVisualRope = c.a2bTripped ? Math.max(headR + 3, a2bSwitchDrop - 2) : Math.max(headR + 8, a2bSwitchDrop + 3);
  const freeSpacePx = Math.max(0, ySurfacePx - ropeOriginY - cargoH - 1.0);
  let drawnRopePx;
  if (c.cargoTouchingGround) {
    drawnRopePx = freeSpacePx;
  } else {
    const groundFrac = c.lMaxGround > 0.05 ? Math.max(0, Math.min(1, c.l_rope_world / c.lMaxGround)) : 1;
    const rawRopePx = Math.max(Math.min(minVisualRope, freeSpacePx), groundFrac * freeSpacePx);
    drawnRopePx = rawRopePx * cosPsi > freeSpacePx ? freeSpacePx / Math.max(0.25, cosPsi) : rawRopePx;
  }

  const hookX = toX(c.R);
  const hookY = c.cargoTouchingGround
    ? (ySurfacePx - cargoH - 1.0)
    : c.cargoPylonClamped
      ? Math.max(ropeOriginY + 2, toY(c.H_cargo_bottom) - cargoH - 0.8)
      : (ropeOriginY + drawnRopePx * cosPsi);
  const ropeDx = hookX - ropeOriginX;
  const ropeDy = Math.max(1, hookY - ropeOriginY);
  const visRopeLen = Math.hypot(ropeDx, ropeDy);
  const visPsi = Math.atan2(ropeDx, ropeDy);
  const sinVis = ropeDx / visRopeLen;
  const cosVis = ropeDy / visRopeLen;

  const sheaveCx = worldHeadX - sheaveShiftPx;
  const sheaveCy = worldHeadY;
  const rimR = headR + 0.4;
  const clipRopeStart = (sx, sy) => {
    const ox = sx - sheaveCx;
    const oy = sy - sheaveCy;
    const cVal = ox * ox + oy * oy - rimR * rimR;
    if (cVal < 0) {
      const bVal = ox * sinVis + oy * cosVis;
      const tExit = Math.min(Math.max(0, visRopeLen - 1), -bVal + Math.sqrt(Math.max(0, bVal * bVal - cVal)));
      return [sx + tExit * sinVis, sy + tExit * cosVis];
    }
    return [sx, sy];
  };
  const perpX = cosVis * ropeHalfGap;
  const perpY = -sinVis * ropeHalfGap;
  const [lStartX, lStartY] = clipRopeStart(ropeOriginX - perpX, ropeOriginY - perpY);
  const [rStartX, rStartY] = clipRopeStart(ropeOriginX + perpX, ropeOriginY + perpY);
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(lStartX, lStartY);
  ctx.lineTo(hookX - perpX, hookY - perpY);
  ctx.moveTo(rStartX, rStartY);
  ctx.lineTo(hookX + perpX, hookY + perpY);
  ctx.stroke();

  const a2bPos = Math.min(a2bSwitchDrop, Math.max(headR + 3, visRopeLen - 2));
  ctx.save();
  ctx.translate(ropeOriginX + a2bPos * sinVis, ropeOriginY + a2bPos * cosVis);
  ctx.rotate(-visPsi);
  ctx.fillStyle = c.a2bTripped ? errCol : okCol;
  ctx.fillRect(-7, -3, 14, 6);
  ctx.restore();

  const cargoColor = (c.K > c.limitPct || c.lepTripped || c.a2bTripped || c.coordTripped)
    ? errCol
    : (c.K >= 90 || c.r_lep <= c.safeDistLep * 1.35)
      ? warnCol
      : okCol;

  ctx.save();
  ctx.translate(hookX, hookY);
  ctx.rotate(-visPsi * 0.65);
  if (isLoaded) {
    const slingAttachY = drawHookAssembly(ctx, hookW, hookH, strokeMain, textSec, fillMain, textSec);

    ctx.strokeStyle = textSec;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, slingAttachY);
    ctx.lineTo(-cargoSize * 0.36, slingPx);
    ctx.moveTo(0, slingAttachY);
    ctx.lineTo(cargoSize * 0.36, slingPx);
    ctx.stroke();

    ctx.fillStyle = fillMain;
    ctx.strokeStyle = cargoColor;
    ctx.lineWidth = 2.2;
    ctx.fillRect(-cargoSize / 2, slingPx, cargoSize, cargoBoxH);
    ctx.strokeRect(-cargoSize / 2, slingPx, cargoSize, cargoBoxH);
  } else {
    drawHookAssembly(ctx, hookW, hookH, cargoColor, strokeMain, fillMain, textSec);
  }
  ctx.restore();

  const cargoBottomY = hookY + cargoH;
  const cargoMidY = hookY + slingPx + cargoBoxH * 0.5;
  const spaceAboveSurface = ySurfacePx - cargoBottomY;
  if (isLoaded && !c.cargoOnGround && spaceAboveSurface > 10) {
    const vecLen = Math.min(24, spaceAboveSurface - 3);
    const vecEndY = cargoBottomY + vecLen;
    ctx.strokeStyle = cargoColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hookX, cargoBottomY);
    ctx.lineTo(hookX, vecEndY);
    ctx.stroke();
    drawArrowHead(ctx, hookX, vecEndY, Math.PI / 2, 6, cargoColor);
  }

  if (!c.cargoOnGround && state.windV >= 1.0) {
    const windVecLen = Math.min(46, 12 + (state.windV / 24.0) * 32);
    const wy = cargoMidY;
    const wx1 = hookX - cargoSize / 2 - 4;
    const wCol = state.windV > 14.0 ? errCol : blueCol;
    ctx.strokeStyle = wCol;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(wx1 - windVecLen, wy);
    ctx.lineTo(wx1, wy);
    ctx.stroke();
    drawArrowHead(ctx, wx1, wy, 0, 5.5, wCol);
  }

  const qLabelText = !isLoaded
    ? (c.cargoOnChassis ? t("canvas.hookChassis") : c.cargoOnGround ? t("canvas.hookGround") : t("canvas.hookEmpty"))
    : c.cargoOnChassis
      ? t("canvas.qChassis")
      : c.cargoOnGround
        ? t("canvas.qGround")
        : c.cargoTouchingGround
          ? t("canvas.qUnload", { q: c.Q_eff.toFixed(1) })
          : t("canvas.qNormal", { q: state.Q.toFixed(1) });
  ctx.save();
  ctx.font = "700 10px " + fontMono;
  const qHalfW = ctx.measureText(qLabelText).width * 0.5 + 6;
  ctx.restore();
  const cargoVisible =
    hookX + cargoSize * 0.5 >= 0 &&
    hookX - cargoSize * 0.5 <= w &&
    cargoBottomY >= 0 &&
    hookY <= h &&
    cargoMidY >= 8 &&
    cargoMidY <= h - 8;
  const rawQLabelX = hookX + cargoSize / 2 + qHalfW + 6;
  const qLabelX = rawQLabelX + qHalfW > w - 6
    ? Math.max(qHalfW + 6, hookX - cargoSize / 2 - qHalfW - 6)
    : Math.max(qHalfW + 6, rawQLabelX);
  if (cargoVisible) {
    drawLabelPill(
      ctx,
      qLabelText,
      qLabelX,
      cargoMidY,
      cargoColor,
      bgCard,
      cargoColor,
      "700 10px " + fontMono
    );
  }

  ctx.save();
  ctx.strokeStyle = textSec;
  ctx.lineWidth = 1.1;

  const dimRY = yGround + 18;
  const dimEndX = hookX;
  const extStartY = Math.min(dimRY - 4, Math.max(yGround, cargoBottomY + 4));

  if (dimRY > padTop + 12 && dimRY < h - 46 && Math.max(xAxis0, dimEndX) >= 0 && Math.min(xAxis0, dimEndX) <= w) {
    ctx.beginPath();
    ctx.moveTo(xAxis0, yGround - 4);
    ctx.lineTo(xAxis0, dimRY + 5);
    ctx.moveTo(dimEndX, extStartY);
    ctx.lineTo(dimEndX, dimRY + 5);
    ctx.moveTo(xAxis0, dimRY);
    ctx.lineTo(dimEndX, dimRY);
    ctx.stroke();

    if (Math.abs(dimEndX - xAxis0) > 24) {
      const rDir = dimEndX >= xAxis0 ? 1 : -1;
      drawArrowHead(ctx, xAxis0, dimRY, rDir > 0 ? Math.PI : 0, 5.5, textSec);
      drawArrowHead(ctx, dimEndX, dimRY, rDir > 0 ? 0 : Math.PI, 5.5, textSec);
    }
    const rText = t("canvas.rLabel", { r: c.R.toFixed(2) });
    ctx.save();
    ctx.font = "700 10px " + fontMono;
    const rHalfW = ctx.measureText(rText).width * 0.5 + 6;
    ctx.restore();
    const rCenterX = (xAxis0 + dimEndX) * 0.5;
    if (rCenterX + rHalfW >= 0 && rCenterX - rHalfW <= w) {
      drawLabelPill(
        ctx,
        rText,
        rCenterX,
        dimRY,
        strokeMain,
        bgCell,
        borderCol,
        "700 10px " + fontMono
      );
    }
    const opuLblX = Math.min(xAxis0 - 20, rCenterX - rHalfW - 22);
    if (opuLblX > 24 && opuLblX < w - 24 && xAxis0 >= -10 && xAxis0 <= w + 10) {
      drawLabelPill(
        ctx,
        t("canvas.opu"),
        opuLblX,
        dimRY,
        blueCol,
        bgCard,
        blueCol,
        "700 9px " + fontMono
      );
    }
  }

  const cargoRightEdgePx = Math.max(worldHeadX, hookX) + cargoSize * 0.5;
  const dimHX = Math.min(w - 36, Math.max(worldHeadX + 34, cargoRightEdgePx + 32));
  if (dimHX >= cargoRightEdgePx + 10 && dimHX > 24 && worldHeadX <= w + 24 && worldHeadY <= h - 10) {
    ctx.beginPath();
    ctx.moveTo(worldHeadX + ropeHalfGap + 3, worldHeadY);
    ctx.lineTo(dimHX + 5, worldHeadY);
    ctx.moveTo(dimHX, worldHeadY);
    ctx.lineTo(dimHX, yGround);
    ctx.stroke();
    if (yGround - worldHeadY > 28) {
      drawArrowHead(ctx, dimHX, worldHeadY, -Math.PI / 2, 5.5, textSec);
      drawArrowHead(ctx, dimHX, yGround, Math.PI / 2, 5.5, textSec);
    }
    const qLabelY = cargoMidY;
    const hVisTop = Math.max(padTop + 16, worldHeadY + 14);
    const hVisBot = Math.min(h - 52, yGround - 14);
    let hLabelY = (worldHeadY + yGround) * 0.5;
    if (hVisBot > hVisTop) {
      hLabelY = Math.max(hVisTop, Math.min(hVisBot, hLabelY));
      if (cargoVisible && Math.abs(dimHX - qLabelX) < (qHalfW + 30) && Math.abs(hLabelY - qLabelY) < 22) {
        const upperY = Math.max(hVisTop, qLabelY - 26);
        const lowerY = Math.min(hVisBot, qLabelY + 26);
        hLabelY = Math.abs(upperY - qLabelY) >= Math.abs(lowerY - qLabelY) ? upperY : lowerY;
      }
    }
    drawLabelPill(
      ctx,
      t("canvas.hLabel", { h: c.H.toFixed(1) }),
      dimHX,
      hLabelY,
      strokeMain,
      bgCell,
      borderCol,
      "700 10px " + fontMono
    );
  }

  const wPivX = toX(c.pivWorldX);
  const wPivY = toY(c.pivWorldY);
  const arcR = Math.max(22, Math.min(54, m2px(1.85)));
  const pivVisible = wPivX >= -arcR && wPivX <= w + arcR && wPivY >= -arcR && wPivY <= h + arcR;
  if (pivVisible) {
    const refRayLen = arcR + 14;
    const startAng = thetaRad - alphaRad;
    const endAng = thetaRad;
    const arcLenPx = arcR * alphaRad;

    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = textSec;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(wPivX, wPivY);
    ctx.lineTo(wPivX + refRayLen * Math.cos(endAng), wPivY + refRayLen * Math.sin(endAng));
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = blueCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (arcLenPx >= 24) {
      ctx.arc(wPivX, wPivY, arcR, startAng, endAng);
      ctx.stroke();
      drawArrowHead(ctx, wPivX + arcR * Math.cos(startAng), wPivY + arcR * Math.sin(startAng), startAng - Math.PI / 2, 5, blueCol);
      drawArrowHead(ctx, wPivX + arcR * Math.cos(endAng), wPivY + arcR * Math.sin(endAng), endAng + Math.PI / 2, 5, blueCol);

      const midAng = (startAng + endAng) * 0.5;
      drawLabelPill(
        ctx,
        `α = ${state.alpha.toFixed(1)}°`,
        wPivX + (arcR + 26) * Math.cos(midAng),
        wPivY + (arcR + 26) * Math.sin(midAng),
        strokeMain,
        bgCard,
        blueCol,
        "700 10px " + fontMono
      );
    } else {
      const extAng = 0.22;
      ctx.arc(wPivX, wPivY, arcR, startAng - extAng, endAng + extAng);
      ctx.stroke();
      drawArrowHead(ctx, wPivX + arcR * Math.cos(startAng), wPivY + arcR * Math.sin(startAng), startAng + Math.PI / 2, 5, blueCol);
      drawArrowHead(ctx, wPivX + arcR * Math.cos(endAng), wPivY + arcR * Math.sin(endAng), endAng - Math.PI / 2, 5, blueCol);

      const anchorAngBot = endAng + extAng;
      const anchorBotX = wPivX + arcR * Math.cos(anchorAngBot);
      const anchorBotY = wPivY + arcR * Math.sin(anchorAngBot);

      if (yGround - anchorBotY >= 24) {
        const shelfX = anchorBotX + 12;
        const lblY = anchorBotY + 14;
        const lblX = shelfX + 30;

        ctx.strokeStyle = blueCol;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(anchorBotX, anchorBotY);
        ctx.lineTo(shelfX, lblY);
        ctx.lineTo(lblX - 26, lblY);
        ctx.stroke();

        drawLabelPill(
          ctx,
          `α = ${state.alpha.toFixed(1)}°`,
          lblX,
          lblY,
          strokeMain,
          bgCard,
          blueCol,
          "700 10px " + fontMono
        );
      } else {
        const anchorAngTop = startAng - extAng;
        const anchorTopX = wPivX + arcR * Math.cos(anchorAngTop);
        const anchorTopY = wPivY + arcR * Math.sin(anchorAngTop);
        const shelfX = anchorTopX + 10;
        const lblX = shelfX + 30;
        const boomYAtLbl = wPivY + (lblX - wPivX) * Math.tan(startAng);
        const lblY = Math.max(padTop + 16, Math.min(anchorTopY - 12, boomYAtLbl - 18));

        ctx.strokeStyle = blueCol;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(anchorTopX, anchorTopY);
        ctx.lineTo(shelfX, lblY);
        ctx.lineTo(lblX - 26, lblY);
        ctx.stroke();

        drawLabelPill(
          ctx,
          `α = ${state.alpha.toFixed(1)}°`,
          lblX,
          lblY,
          strokeMain,
          bgCard,
          blueCol,
          "700 10px " + fontMono
        );
      }
    }
  }

  ctx.restore();

  // Show power line badge only while the power line conductor itself is inside the camera viewport
  // Плашка ЛЭП отображается только пока точка провода находится в видимой области камеры
  const lepWireVisible = xLepPx >= -12 && xLepPx <= w + 12 && yLepPx >= 8 && yLepPx <= h - 16;
  if (lepWireVisible) {
    const lepPillText = c.lepContactTripped
      ? (c.U_kv < 1.0 ? t("canvas.lepContact", { kv: state.powerLineKv }) : t("canvas.lepArc", { kv: state.powerLineKv }))
      : (c.r_lep <= c.safeDistLep && c.lepOverheadTripped)
        ? t("canvas.lepZoneOvr", { kv: state.powerLineKv })
        : c.lepOverheadTripped
          ? t("canvas.lepOvr", { kv: state.powerLineKv })
          : t("canvas.lepBase", { kv: state.powerLineKv });
    ctx.save();
    ctx.font = "700 10px " + fontMono;
    const lepHalfW = ctx.measureText(lepPillText).width * 0.5 + 6;
    ctx.restore();
    const lepPillX = Math.max(lepHalfW + 8, Math.min(w - lepHalfW - 8, xLepPx));
    let lepPillY = Math.max(12, yLepPx - 16);
    const hitsCargoBox =
      cargoVisible &&
      Math.abs(lepPillX - hookX) < (lepHalfW + cargoSize * 0.5 + 6) &&
      lepPillY + 9 > hookY + slingPx - 2 &&
      lepPillY - 9 < cargoBottomY + 2;
    const hitsQPill =
      cargoVisible &&
      Math.abs(lepPillX - qLabelX) < (lepHalfW + qHalfW + 6) &&
      Math.abs(lepPillY - cargoMidY) < 19;
    const hitsCoordPill = coordPills.some(
      (cp) => Math.abs(lepPillX - cp.x) < (lepHalfW + cp.hw + 6) && Math.abs(lepPillY - cp.y) < 19
    );
    if (hitsCargoBox || hitsQPill || hitsCoordPill) {
      const belowY = yLepPx + 20;
      const aboveY = Math.min(hookY + slingPx - 14, yLepPx - 16);
      if (belowY < Math.min(yGround - 12, h - 16) && Math.abs(belowY - cargoMidY) >= 19) {
        lepPillY = belowY;
      } else if (aboveY > 12) {
        lepPillY = aboveY;
      } else {
        lepPillY = Math.min(h - 16, yLepPx + 20);
      }
    }
    drawLabelPill(
      ctx,
      lepPillText,
      lepPillX,
      lepPillY,
      c.lepTripped ? errCol : strokeMain,
      bgCard,
      c.lepTripped ? errCol : borderCol,
      "700 10px " + fontMono
    );
  }

  const toolbarEl = document.querySelector("#craneCanvasWrapper .camera-toolbar");
  const toolbarBottom = toolbarEl ? (toolbarEl.offsetTop + toolbarEl.offsetHeight) : 44;
  drawOutriggerMiniMap(ctx, w, h, toolbarBottom + 8, c, pal);
}

// Real-time dual-axis parameter recorder chart: utilization K(t) [%] and cylinder pressure Pp(t) [MPa]
// Самописец регистратора параметров в реальном времени: загрузка K(t) [%] и давление ГЦ P_п(t) [МПа]
function drawParameterRecorder() {
  const canvas = document.getElementById("oscCanvas");
  if (!canvas) return;
  const { ctx, w, h } = syncCanvasResolution(canvas);
  const c = state.calc;
  if (!c || !c.crane) return;

  const pal = getPalette();
  const { gridSub, borderCol, textSec, warnCol, errCol, blueCol, fontMono } = pal;

  ctx.clearRect(0, 0, w, h);

  const padLeft = 40;
  const padRight = 56;
  const padTop = 14;
  const padBottom = 22;
  const plotW = Math.max(50, w - padLeft - padRight);
  const plotH = Math.max(50, h - padTop - padBottom);

  const maxPct = 135;
  const pScaleMax = Math.max(30, Math.ceil(c.crane.Pmax / 10) * 10 + 10);
  const yForPct = (pct) => padTop + plotH * (1 - pct / maxPct);
  const yForP = (pVal) => padTop + plotH * (1 - Math.min(pScaleMax, Math.max(0, pVal)) / pScaleMax);

  ctx.strokeStyle = gridSub;
  ctx.lineWidth = 1;
  [0, 50, 100].forEach((p) => {
    const py = yForPct(p);
    ctx.beginPath();
    ctx.moveTo(padLeft, py);
    ctx.lineTo(padLeft + plotW, py);
    ctx.stroke();
  });

  const verticalStep = plotW / 6;
  for (let i = 1; i < 6; i++) {
    const x = padLeft + i * verticalStep;
    ctx.beginPath();
    ctx.moveTo(x, padTop);
    ctx.lineTo(x, padTop + plotH);
    ctx.stroke();
  }

  ctx.strokeStyle = borderCol;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop);
  ctx.lineTo(padLeft, padTop + plotH);
  ctx.lineTo(padLeft + plotW, padTop + plotH);
  ctx.moveTo(padLeft + plotW, padTop);
  ctx.lineTo(padLeft + plotW, padTop + plotH);
  ctx.stroke();

  const mainFont = "600 10px " + fontMono;
  ctx.fillStyle = textSec;
  ctx.font = mainFont;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  [0, 50, 100, 125].forEach((p) => {
    ctx.fillText(`${p}%`, padLeft - 5, yForPct(p));
  });

  const unitMpa = t("unit.MPa");
  ctx.fillStyle = blueCol;
  ctx.textAlign = "left";
  [0, pScaleMax * 0.5, pScaleMax].forEach((pVal) => {
    ctx.fillText(`${pVal.toFixed(0)} ${unitMpa}`, padLeft + plotW + 5, yForP(pVal));
  });

  const unitSec = t("unit.s");
  ctx.fillStyle = textSec;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(`−12 ${unitSec}`, padLeft, padTop + plotH + 5);
  ctx.textAlign = "center";
  ctx.fillText(`−6 ${unitSec}`, padLeft + plotW * 0.5, padTop + plotH + 5);
  ctx.textAlign = "right";
  ctx.fillText(`0 ${unitSec}`, padLeft + plotW, padTop + plotH + 5);

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = warnCol;
  ctx.lineWidth = 1.1;
  const y90 = yForPct(90);
  ctx.beginPath();
  ctx.moveTo(padLeft, y90);
  ctx.lineTo(padLeft + plotW, y90);
  ctx.stroke();

  ctx.setLineDash([5, 3]);
  ctx.strokeStyle = errCol;
  ctx.lineWidth = 1.3;
  const yLim = yForPct(c.limitPct);
  ctx.beginPath();
  ctx.moveTo(padLeft, yLim);
  ctx.lineTo(padLeft + plotW, yLim);
  ctx.stroke();

  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = blueCol;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.1;
  const yPmax = yForP(c.crane.Pmax);
  ctx.beginPath();
  ctx.moveTo(padLeft, yPmax);
  ctx.lineTo(padLeft + plotW, yPmax);
  ctx.stroke();
  ctx.restore();

  if (state.oscBuffer.length >= 2) {
    const offsetIdx = state.maxOscPoints - state.oscBuffer.length;

    ctx.strokeStyle = blueCol;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    state.oscBuffer.forEach((pt, idx) => {
      const x = padLeft + ((offsetIdx + idx) / (state.maxOscPoints - 1)) * plotW;
      const y = yForP(pt.Pp);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.strokeStyle = errCol;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    state.oscBuffer.forEach((pt, idx) => {
      const x = padLeft + ((offsetIdx + idx) / (state.maxOscPoints - 1)) * plotW;
      const y = yForPct(Math.min(maxPct, Math.max(0, pt.K)));
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // Draw both threshold labels (105%/110% and P_max) above curves with identical solid background plaques
  // Отрисовка обеих подписей порогов (105%/110% и P_макс) поверх кривых с одинаковыми плашками подложки
  ctx.save();
  const limText = `${c.limitPct.toFixed(0)}%`;
  ctx.font = mainFont;
  const wLim = ctx.measureText(limText).width;
  ctx.fillStyle = pal.bgCell;
  ctx.fillRect(padLeft + 2, yLim - 13, wLim + 4, 12);
  ctx.fillStyle = errCol;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(limText, padLeft + 4, yLim - 2);

  // Smart placement above or below yPmax so P_max plaque never overlaps 90%/105% dashed lines
  // Умное размещение выше или ниже yPmax, чтобы плашка P_макс не касалась пунктира 90%/105%
  const y50 = yForPct(50);
  let clearAbove = yPmax - padTop;
  let clearBelow = (padTop + plotH) - yPmax;
  [y90, yLim, y50].forEach((yl) => {
    if (yl < yPmax - 0.5) clearAbove = Math.min(clearAbove, yPmax - yl);
    if (yl > yPmax + 0.5) clearBelow = Math.min(clearBelow, yl - yPmax);
  });
  const placeBelow = clearAbove < 13 && clearBelow > clearAbove;

  const pSubText = t("canvas.oscPmaxSub");
  const pNumText = ` = ${c.crane.Pmax.toFixed(0)}`;
  const subFont = "600 7.5px " + fontMono;
  ctx.font = mainFont;
  const wP = ctx.measureText("P").width;
  const wNum = ctx.measureText(pNumText).width;
  ctx.font = subFont;
  const wSub = ctx.measureText(pSubText).width;
  const totalW = wP + wSub + wNum;
  const xEnd = padLeft + plotW - 4;
  const xStart = xEnd - totalW;
  const lblH = 12;
  const lblTop = placeBelow ? (yPmax + 2) : (yPmax - lblH - 1);
  const baseLineY = placeBelow ? (yPmax + 11.5) : (yPmax - 3);

  ctx.fillStyle = pal.bgCell;
  ctx.fillRect(xStart - 2, lblTop, totalW + 4, lblH);

  ctx.fillStyle = blueCol;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.font = mainFont;
  ctx.fillText("P", xStart, baseLineY);
  ctx.font = subFont;
  ctx.fillText(pSubText, xStart + wP, baseLineY + 1.5);
  ctx.font = mainFont;
  ctx.fillText(pNumText, xStart + wP + wSub, baseLineY);
  ctx.restore();
}

// Crane rated capacity curve Q_allow(R), full boom envelope, and static/dynamic operating points
// Грузовая характеристика Q_доп(R), огибающая по всем длинам и статическая/динамическая рабочая точка
function drawLoadCurveChart() {
  const canvas = document.getElementById("curveCanvas");
  if (!canvas) return;
  const { ctx, w, h } = syncCanvasResolution(canvas);
  const c = state.calc;
  if (!c || !c.crane) return;

  const pal = getPalette();
  const { strokeMain, gridSub, borderCol, textSec, okCol, warnCol, errCol, fontMono } = pal;

  ctx.clearRect(0, 0, w, h);

  const padLeft = 46;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 24;
  const plotW = Math.max(50, w - padLeft - padRight);
  const plotH = Math.max(50, h - padTop - padBottom);

  const cos15 = Math.cos((15 * Math.PI) / 180);
  const cos75 = Math.cos((75 * Math.PI) / 180);
  const curveMaxR = c.crane.Lmax * cos15 - c.a0;
  const axisMaxR = Math.ceil(curveMaxR * 1.12);
  const maxQ = c.crane.Qmax * 1.25;

  const xForR = (r) => padLeft + (Math.min(axisMaxR, Math.max(0, r)) / axisMaxR) * plotW;
  const yForQ = (q) => padTop + plotH * (1 - Math.min(maxQ, Math.max(0, q)) / maxQ);

  ctx.strokeStyle = gridSub;
  ctx.lineWidth = 1;
  [0, 0.5, 1.0].forEach((f) => {
    const py = padTop + plotH * f;
    ctx.beginPath();
    ctx.moveTo(padLeft, py);
    ctx.lineTo(padLeft + plotW, py);
    ctx.stroke();
  });

  ctx.strokeStyle = borderCol;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop);
  ctx.lineTo(padLeft, padTop + plotH);
  ctx.lineTo(padLeft + plotW, padTop + plotH);
  ctx.stroke();

  const unitT = t("unit.t");
  const unitM = t("unit.m");
  const fmtQ = (val) => (Math.abs(val - Math.round(val)) < 0.05 ? val.toFixed(0) : val.toFixed(1));
  ctx.fillStyle = textSec;
  ctx.font = "600 10px " + fontMono;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  [0, c.crane.Qmax * 0.5, c.crane.Qmax].forEach((qVal) => {
    ctx.fillText(`${fmtQ(qVal)} ${unitT}`, padLeft - 5, yForQ(qVal));
  });

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const midTickR = Math.round(curveMaxR * 0.5);
  [2, midTickR, Math.round(curveMaxR)].forEach((rVal) => {
    ctx.fillText(`${rVal} ${unitM}`, xForR(rVal), padTop + plotH + 5);
  });

  const evalQAllow = (r) => {
    const boomCgR = -c.a0 + c.boomCgFrac * (r + c.a0);
    const mSelfBoomR = c.crane.mboom * GRAVITY * Math.max(0, boomCgR);
    const mSelfHookR = c.isGrossMode ? 0 : c.crane.qHook * GRAVITY * r;
    const mSelfExcessR = c.kop < 0.999 ? (1 - c.kop) * (mSelfBoomR + mSelfHookR) : 0;
    const mCapCargoR = Math.max(0, c.crane.Mnom * c.kL * c.kop - mSelfExcessR);
    return Math.min(c.crane.Qmax * c.kL * c.kop, mCapCargoR / (GRAVITY * r));
  };

  const evalQEnv = (r) => {
    const lReq = Math.min(c.crane.Lmax, Math.max(c.crane.Lmin, (r + c.a0) / cos15));
    const kLEnv = 1 - 0.0075 * (lReq - c.crane.Lmin);
    const extFracEnv = c.crane.Lmax > c.crane.Lmin
      ? Math.max(0, Math.min(1, (lReq - c.crane.Lmin) / (c.crane.Lmax - c.crane.Lmin)))
      : 0;
    const boomCgFracEnv = 0.46 - 0.07 * extFracEnv;
    const boomCgR = -c.a0 + boomCgFracEnv * (r + c.a0);
    const mSelfBoomR = c.crane.mboom * GRAVITY * Math.max(0, boomCgR);
    const mSelfHookR = c.isGrossMode ? 0 : c.crane.qHook * GRAVITY * r;
    const mSelfExcessR = c.kop < 0.999 ? (1 - c.kop) * (mSelfBoomR + mSelfHookR) : 0;
    const mCapCargoR = Math.max(0, c.crane.Mnom * kLEnv * c.kop - mSelfExcessR);
    return Math.min(c.crane.Qmax * kLEnv * c.kop, mCapCargoR / (GRAVITY * r));
  };

  // Analytic knee and zero-capacity intercept points for exact piecewise curve corners
  // Аналитические точки перелома и обнуления грузоподъёмности для точных изломов кривой
  const kSelf = c.kop < 0.999 ? (1 - c.kop) : 0;
  const selfSlopeMass = kSelf * (c.crane.mboom * c.boomCgFrac + (c.isGrossMode ? 0 : c.crane.qHook));
  const mConst = c.crane.Mnom * c.kL * c.kop + kSelf * c.crane.mboom * GRAVITY * c.a0 * (1 - c.boomCgFrac);
  const rKnee = (c.Q_cap_struct + selfSlopeMass) > 1e-6
    ? mConst / (GRAVITY * (c.Q_cap_struct + selfSlopeMass))
    : 1.5;
  const rZero = selfSlopeMass > 1e-6
    ? mConst / (GRAVITY * selfSlopeMass)
    : Infinity;

  const selfSlopeEnv = kSelf * (c.crane.mboom * 0.46 + (c.isGrossMode ? 0 : c.crane.qHook));
  const mConstEnv = c.crane.Mnom * c.kop + kSelf * c.crane.mboom * GRAVITY * c.a0 * 0.54;
  const rKneeEnv = (c.crane.Qmax * c.kop + selfSlopeEnv) > 1e-6
    ? mConstEnv / (GRAVITY * (c.crane.Qmax * c.kop + selfSlopeEnv))
    : 1.5;

  let rZeroEnv = Infinity;
  if (evalQEnv(curveMaxR) <= 1e-6 && evalQEnv(1.5) > 0) {
    let lo = 1.5;
    let hi = curveMaxR;
    for (let it = 0; it < 18; it++) {
      const mid = (lo + hi) * 0.5;
      if (evalQEnv(mid) > 1e-6) lo = mid;
      else hi = mid;
    }
    rZeroEnv = hi;
  }

  const buildCurveSamples = (rStart, rEnd, extraPts) => {
    const pts = [rStart, rEnd];
    for (let r = rStart + 0.25; r < rEnd; r += 0.25) {
      pts.push(r);
    }
    extraPts.forEach((p) => {
      if (Number.isFinite(p) && p > rStart && p < rEnd) pts.push(p);
    });
    pts.sort((a, b) => a - b);
    return pts;
  };

  const fullSamples = buildCurveSamples(1.5, curveMaxR, [rKneeEnv, rZeroEnv, c.crane.Lmin * cos15 - c.a0]);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = textSec;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  fullSamples.forEach((r, idx) => {
    const px = xForR(r);
    const py = yForQ(evalQEnv(r));
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();

  const rWorkMinBase = Math.max(1.5, state.L * cos75 - c.a0);
  const rWorkMaxBase = state.L * cos15 - c.a0 + Math.max(0, c.dR + c.dR_theta);
  const rWorkMin = Math.max(1.5, Math.min(rWorkMinBase, c.R));
  const rWorkMax = Math.min(axisMaxR, Math.max(rWorkMin + 0.2, rWorkMaxBase, c.R));
  const activeSamples = buildCurveSamples(rWorkMin, rWorkMax, [rKnee, rZero]);

  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  activeSamples.forEach((r, idx) => {
    const px = xForR(r);
    const py = yForQ(evalQAllow(r));
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  const ptX = xForR(c.R);
  const ptYStat = yForQ(c.Qtotal);
  const ptYDyn = yForQ(c.Qdyn);
  const ptColor = c.K > c.limitPct ? errCol : c.K >= 90 ? warnCol : okCol;

  const swatchEl = document.getElementById("swatchWorkPt");
  if (swatchEl) swatchEl.style.backgroundColor = ptColor;

  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = ptColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(ptX, padTop + plotH);
  ctx.lineTo(ptX, ptYStat);
  ctx.lineTo(padLeft, ptYStat);
  ctx.stroke();
  ctx.restore();

  if (c.dynRatio > 0.01 && Math.abs(ptYStat - ptYDyn) >= 4 && c.Qdyn > c.Qtotal + 0.05) {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = errCol;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ptX, ptYStat);
    ctx.lineTo(ptX, ptYDyn);
    ctx.stroke();
    ctx.restore();

    drawArrowHead(ctx, ptX, ptYDyn, -Math.PI / 2, 6, errCol);

    ctx.strokeStyle = errCol;
    ctx.fillStyle = pal.bgCard;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ptX, ptYDyn, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = ptColor;
  ctx.beginPath();
  ctx.arc(ptX, ptYStat, 5.2, 0, Math.PI * 2);
  ctx.fill();
}
