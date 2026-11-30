/*
 * LMI Simulator — Main Application Controller (Audio, DOM UI, Controls & Simulation Loop)
 * Главный контроллер приложения: Web Audio сирена, обновление интерфейса, события и цикл симуляции
 */
"use strict";

let audioCtx = null;
let lastBeepTime = 0;
let lastBeepStatus = "OK";

function getAudioContext() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch (err) {
    return null;
  }
}

function playSynthTone(ctx, freq, startOffsetSec, durationSec, waveType, peakGain) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = waveType;
  osc.frequency.setValueAtTime(freq, now);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(2400, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.setValueAtTime(peakGain, now + Math.max(0.02, durationSec - 0.025));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

function triggerSafetyBeep(statusLevel, nowMs) {
  if (!state.soundEnabled) return;
  if (statusLevel === "OK") {
    lastBeepStatus = "OK";
    return;
  }

  const interval = statusLevel === "ERR" ? 1000 : 1100;
  const statusEscalated = statusLevel === "ERR" && lastBeepStatus !== "ERR";
  if (!statusEscalated && nowMs - lastBeepTime < interval) return;

  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  lastBeepTime = nowMs;
  lastBeepStatus = statusLevel;

  try {
    if (statusLevel === "WARN") {
      playSynthTone(ctx, 880, 0, 0.16, "triangle", 0.14);
    } else if (statusLevel === "ERR") {
      playSynthTone(ctx, 1320, 0, 0.14, "square", 0.09);
      playSynthTone(ctx, 990, 0.18, 0.18, "square", 0.09);
    }
  } catch (err) {}
}

function logTelemetryEvent(statusLevel, customNote) {
  const c = state.calc;
  if (!c || !c.crane) return;
  const timeStr = new Date().toTimeString().split(" ")[0];
  const reason = customNote || buildSafetyEventMeta(c).reason;

  state.eventLog.unshift({
    time: timeStr,
    status: statusLevel,
    reason,
    K: c.K.toFixed(1),
    Q: c.cargoOnChassis
      ? t("log.qChassis")
      : c.cargoOnGround
        ? t("log.qGround")
        : t("log.qVal", { q: c.Q_eff.toFixed(1) }),
    R: c.R.toFixed(2),
    Pp: c.Pp.toFixed(2)
  });

  if (state.eventLog.length > 30) {
    state.eventLog.pop();
  }
  renderEventLog();
}

function logConfigAction(actionText) {
  const evMeta = buildSafetyEventMeta(state.calc);
  state.lastEventSignature = evMeta.signature;
  const note = evMeta.signature !== "OK" ? `${actionText} → ${evMeta.reason}` : actionText;
  logTelemetryEvent(state.calc.overallStatus, note);
}

function renderEventLog() {
  const container = document.getElementById("telemetryLogList");
  if (!container) return;

  const frag = document.createDocumentFragment();
  for (let i = 0; i < state.eventLog.length; i++) {
    const item = state.eventLog[i];
    const entry = document.createElement("div");
    const cls = item.status === "ERR" ? "err" : item.status === "WARN" ? "warn" : "ok";
    entry.className = "log-entry " + cls;

    const headRow = document.createElement("div");
    headRow.className = "log-entry-head";

    const reasonEl = document.createElement("span");
    reasonEl.className = "log-entry-reason";
    setMathText(reasonEl, item.reason);

    const timeEl = document.createElement("span");
    timeEl.className = "log-entry-time";
    timeEl.textContent = `[${item.time}]`;

    headRow.appendChild(reasonEl);
    headRow.appendChild(timeEl);

    const metricsRow = document.createElement("div");
    metricsRow.className = "log-entry-metrics";
    [
      t("log.mK", { k: item.K }),
      t("log.mQ", { q: item.Q }),
      t("log.mR", { r: item.R }),
      t("log.mP", { pp: item.Pp })
    ].forEach((mStr) => {
      const mSpan = document.createElement("span");
      mSpan.className = "log-metric-item";
      setMathText(mSpan, mStr);
      metricsRow.appendChild(mSpan);
    });

    entry.appendChild(headRow);
    entry.appendChild(metricsRow);
    frag.appendChild(entry);
  }

  container.replaceChildren(frag);
}

function fmtSigned(val, decimals) {
  return val >= 0 ? `+ ${val.toFixed(decimals)}` : `− ${Math.abs(val).toFixed(decimals)}`;
}

function updateDriveCell(idSuffix, isBlocked, pwmFactor, isSafeRecovery, isDiscrete) {
  const cell = document.getElementById("drive" + idSuffix);
  const stateEl = document.getElementById("stateDrive" + idSuffix);
  const badgeEl = document.getElementById("badgeDrive" + idSuffix);
  if (!cell || !stateEl || !badgeEl) return;

  if (isBlocked) {
    cell.classList.add("locked");
    setPlainText(stateEl, t("drive.stateLocked"));
    setPlainText(badgeEl, t("drive.badgeLock"));
    badgeEl.className = "badge-capsule badge-err";
    return;
  }

  cell.classList.remove("locked");

  if (isSafeRecovery) {
    setPlainText(stateEl, t("drive.stateSafe"));
    setPlainText(badgeEl, t("drive.badgeSafe"));
    badgeEl.className = "badge-capsule badge-ok";
    return;
  }

  if (isDiscrete) {
    setPlainText(stateEl, t("drive.stateValveOpen"));
    setPlainText(badgeEl, t("drive.badgeOk"));
    badgeEl.className = "badge-capsule badge-ok";
    return;
  }

  if (pwmFactor < 0.99) {
    const pct = Math.round(pwmFactor * 100);
    setPlainText(stateEl, t("drive.statePwm", { pct }));
    setPlainText(badgeEl, t("drive.badgePwm", { pct }));
    badgeEl.className = "badge-capsule badge-warn";
  } else {
    setPlainText(stateEl, t("drive.stateAllowed"));
    setPlainText(badgeEl, t("drive.badgeOk"));
    badgeEl.className = "badge-capsule badge-ok";
  }
}

function syncManualInput(inputId, numVal, decimals) {
  const inp = document.getElementById(inputId);
  if (inp && document.activeElement !== inp) {
    inp.value = numVal.toFixed(decimals);
  }
}

function syncVarioBaseSelectors() {
  const mapIds = { RL: "vbRL", FL: "vbFL", FR: "vbFR", RR: "vbRR" };
  Object.entries(mapIds).forEach(([leg, id]) => {
    const el = document.getElementById(id);
    if (el) el.value = String(state.varioLegs[leg]);
  });

  const optVario = document.getElementById("optOutriggerVario");
  if (optVario) {
    const showVarioOpt = state.safetySystem === "LICCON" && state.outriggerMode === "vario";
    optVario.hidden = !showVarioOpt;
    const allZero =
      state.varioLegs.RL === 0 &&
      state.varioLegs.FL === 0 &&
      state.varioLegs.FR === 0 &&
      state.varioLegs.RR === 0;
    optVario.textContent = allZero ? t("outrigger.varioZero") : t("outrigger.varioAsym");
  }

  const outSel = document.getElementById("selectOutriggers");
  if (outSel) {
    outSel.value = state.outriggerMode;
  }
}

function syncStepperButtonsState() {
  const eps = 1e-5;
  Object.entries(STEPPER_CONFIGS).forEach(([key, cfg]) => {
    const decBtn = document.getElementById(cfg.decId);
    const incBtn = document.getElementById(cfg.incId);
    const curVal = state[key];
    const coordLocked = (key === "wallX" || key === "ceilY") && !state.coordEnabled;

    if (decBtn) {
      let decBlocked = state.isPaused || coordLocked || curVal <= cfg.min + eps;
      if (!decBlocked && (key === "alpha" || key === "L" || key === "theta" || key === "lrope" || key === "lepX")) {
        const nextDec = Math.max(cfg.min, Number((curVal - cfg.step).toFixed(cfg.decimals)));
        const clampedDec = clampControlForGround(key, nextDec, cfg.step, cfg.decimals);
        if (clampedDec >= curVal - eps) {
          decBlocked = true;
        }
      }
      decBtn.disabled = decBlocked;
    }

    if (incBtn) {
      let incBlocked = state.isPaused || coordLocked || curVal >= cfg.max - eps;
      if (!incBlocked && (key === "lrope" || key === "theta" || key === "alpha" || key === "L" || key === "lepX")) {
        const nextInc = Math.min(cfg.max, Number((curVal + cfg.step).toFixed(cfg.decimals)));
        const clampedInc = clampControlForGround(key, nextInc, cfg.step, cfg.decimals);
        if (clampedInc <= curVal + eps) {
          incBlocked = true;
        }
      }
      incBtn.disabled = incBlocked;
    }
  });
}

function syncControlsDisabledState() {
  LOCKABLE_CONTROL_IDS.forEach((ctrlId) => {
    const el = document.getElementById(ctrlId);
    if (!el) return;
    if (ctrlId === "vbRL" || ctrlId === "vbFL" || ctrlId === "vbFR" || ctrlId === "vbRR") {
      el.disabled = state.isPaused || !isVarioBaseActive();
    } else if (ctrlId === "numWallX" || ctrlId === "numCeilY") {
      el.disabled = state.isPaused || !state.coordEnabled;
    } else {
      el.disabled = state.isPaused;
    }
  });
  syncStepperButtonsState();
}

// Synchronize all KPI cards, drive interlocks, badges, and live LaTeX-style formulas
// Синхронизация KPI-карточек, блокировок приводов, индикаторов и формул с индексами
function updateDOMInterface() {
  const c = state.calc;
  if (!c || !c.crane) return;

  document.getElementById("tlDotOk").className = "tl-dot" + (c.overallStatus === "OK" ? " active-ok" : "");
  document.getElementById("tlDotWarn").className = "tl-dot" + (c.overallStatus === "WARN" ? " active-warn" : "");
  document.getElementById("tlDotErr").className = "tl-dot" + (c.overallStatus === "ERR" ? " active-err" : "");

  const tlText = document.getElementById("tlStatusText");
  if (c.overallStatus === "OK") {
    setPlainText(tlText, t("header.status.ok"));
  } else if (c.overallStatus === "WARN") {
    setPlainText(tlText, state.overrideActive ? t("header.status.warnOverride") : t("header.status.warn"));
  } else {
    setPlainText(tlText, t("header.status.err"));
  }

  const isDiscrete = state.safetySystem === "ONK160";
  const badgePwm = document.getElementById("badgePwmInfo");
  if (isDiscrete) {
    if (c.hardCutActive) {
      setMathText(badgePwm, t("pwm.valveCut"));
      badgePwm.className = "badge-capsule badge-err";
    } else if (c.a2bTripped || c.coordTripped) {
      setMathText(badgePwm, t("pwm.valveLimit"));
      badgePwm.className = "badge-capsule badge-err";
    } else if (state.overrideActive) {
      setMathText(badgePwm, t("pwm.valveKey"));
      badgePwm.className = "badge-capsule badge-warn";
    } else {
      setMathText(badgePwm, t("pwm.valveOpen"));
      badgePwm.className = "badge-capsule badge-ok";
    }
  } else {
    if (c.hardCutActive) {
      setMathText(badgePwm, t("pwm.currCut"));
      badgePwm.className = "badge-capsule badge-err";
    } else if (c.a2bTripped || c.coordTripped) {
      setMathText(badgePwm, t("pwm.currLimit", { ipwm: c.Ipwm }));
      badgePwm.className = "badge-capsule badge-err";
    } else if (c.pwmFactor < 0.99) {
      setMathText(badgePwm, t("pwm.currPct", { ipwm: c.Ipwm, pct: Math.round(c.pwmFactor * 100) }));
      badgePwm.className = "badge-capsule badge-warn";
    } else {
      setMathText(badgePwm, t("pwm.currPct", { ipwm: c.Ipwm, pct: 100 }));
      badgePwm.className = "badge-capsule badge-ok";
    }
  }

  setPlainText(
    document.getElementById("badgeCraneModel"),
    getCraneDisplayName(state.craneClassId, state.safetySystem)
  );

  setPlainText(
    document.getElementById("hudCamHint"),
    t("hud.camHint", { zoom: state.camZoom.toFixed(2) })
  );

  const pendDeg = ((state.pendAngle * 180) / Math.PI).toFixed(1);
  const hudTags = [];
  if (c.cargoOnChassis) {
    hudTags.push(t("hud.onChassis"));
  } else if (c.cargoOnGround) {
    hudTags.push(t("hud.onGround"));
  } else if (c.cargoTouchingGround) {
    hudTags.push(t("hud.unloading", { pct: Math.round((1 - c.suspendFrac) * 100) }));
  }
  if (c.drumLimitTripped) {
    hudTags.push(t("hud.osk", { n: c.reeving }));
  }
  const groundTag = hudTags.length > 0 ? " | " + hudTags.join(" | ") : "";
  setMathText(
    document.getElementById("hudDeflectionInfo"),
    t("hud.deflection", {
      dR: c.dR.toFixed(2),
      dRtheta: c.dR_theta.toFixed(2),
      psi: pendDeg
    }) + groundTag
  );

  const valLoadBig = document.getElementById("valLoadFactorBig");
  setPlainText(valLoadBig, `${c.K.toFixed(1)}%`);

  const loadTitleEl = document.getElementById("lblLoadBarTitle");
  if (loadTitleEl) {
    const limitByHoist = c.K_Q > c.K_M + 0.05;
    setPlainText(loadTitleEl, limitByHoist ? t("load.titleCapacity") : t("load.titleMoment"));
  }

  const fillEl = document.getElementById("loadBarFill");
  fillEl.style.width = `${Math.min(100, (c.K / c.limitPct) * 100)}%`;
  if (c.K > c.limitPct) {
    fillEl.style.backgroundColor = "var(--status-err)";
    valLoadBig.style.color = "var(--status-err)";
  } else if (c.K >= 90) {
    fillEl.style.backgroundColor = "var(--status-warn)";
    valLoadBig.style.color = "var(--status-warn)";
  } else {
    fillEl.style.backgroundColor = "var(--status-ok)";
    valLoadBig.style.color = "var(--text-primary)";
  }

  if (c.cargoOnGround) {
    setPlainText(
      document.getElementById("valKpiQ"),
      t("kpi.q.val", { q: "0.0", qAllow: (c.isGrossMode ? c.Qdop_net : c.Qdop).toFixed(1) })
    );
    const surfLbl = c.cargoOnChassis ? t("kpi.q.surfChassis") : t("kpi.q.surfGround");
    setMathText(
      document.getElementById("subKpiQ"),
      t("kpi.q.subGround", { surface: surfLbl, qSet: state.Q.toFixed(1) })
    );
  } else if (c.isGrossMode) {
    setPlainText(
      document.getElementById("valKpiQ"),
      t("kpi.q.val", { q: c.Q_eff.toFixed(1), qAllow: c.Qdop_net.toFixed(1) })
    );
    setMathText(
      document.getElementById("subKpiQ"),
      t("kpi.q.subGross", {
        qTot: c.Qtotal.toFixed(2),
        qAllow: c.Qdop.toFixed(1),
        qHook: c.crane.qHook.toFixed(2)
      })
    );
  } else {
    setPlainText(
      document.getElementById("valKpiQ"),
      t("kpi.q.val", { q: c.Q_eff.toFixed(1), qAllow: c.Qdop.toFixed(1) })
    );
    setMathText(
      document.getElementById("subKpiQ"),
      t("kpi.q.subNet", { qNom: c.crane.Qmax.toFixed(1), qHook: c.crane.qHook.toFixed(2) })
    );
  }

  setPlainText(
    document.getElementById("valKpiM"),
    t("kpi.m.val", { m: c.Mgr.toFixed(0), mAllow: c.Mdop.toFixed(0) })
  );
  setMathText(document.getElementById("subKpiM"), t("kpi.m.sub", { mPiv: c.Mpiv.toFixed(0) }));

  setPlainText(
    document.getElementById("valKpiRH"),
    t("kpi.rh.val", { r: c.R.toFixed(2), h: c.H.toFixed(1) })
  );
  setMathText(
    document.getElementById("subKpiRH"),
    t("kpi.rh.sub", { rBoom: c.R_boom.toFixed(2), r0: c.R0.toFixed(2) })
  );

  const kpiHydEl = document.getElementById("valKpiHyd");
  setPlainText(kpiHydEl, t("kpi.hyd.val", { pp: c.Pp.toFixed(2), pr: c.Pr.toFixed(2) }));
  kpiHydEl.style.color = c.hydPressureTripped
    ? "var(--status-err)"
    : c.Pp >= c.crane.Pmax * 0.90
      ? "var(--status-warn)"
      : "var(--text-primary)";
  setMathText(
    document.getElementById("subKpiHyd"),
    t("kpi.hyd.sub", { fCyl: c.Fcyl.toFixed(1), pMax: c.crane.Pmax.toFixed(0) })
  );

  setPlainText(document.getElementById("valKpiWind"), t("kpi.wind.val", { fw: c.Fw.toFixed(0) }));
  setPlainText(
    document.getElementById("subKpiWind"),
    t("kpi.wind.sub", {
      v: state.windV.toFixed(1),
      kb: c.kH_boom.toFixed(2),
      kc: c.kH_cargo.toFixed(2),
      t: state.windExceedTime.toFixed(1)
    })
  );

  setPlainText(document.getElementById("valKpiLep"), t("kpi.lep.val", { r: c.r_lep.toFixed(2) }));
  const subLepText = c.lepContactTripped
    ? (c.U_kv < 1.0
        ? t("kpi.lep.subContact", { u: c.U_lep.toFixed(1) })
        : t("kpi.lep.subArc", { arc: c.arcDistLep.toFixed(2) }))
    : (c.r_lep <= c.safeDistLep && c.lepOverheadTripped)
      ? t("kpi.lep.subZoneOvr", { safe: c.safeDistLep.toFixed(1) })
      : c.lepOverheadTripped
        ? t("kpi.lep.subOvr", { u: c.U_lep.toFixed(1) })
        : t("kpi.lep.subNorm", { u: c.U_lep.toFixed(1), safe: c.safeDistLep.toFixed(1) });
  setMathText(document.getElementById("subKpiLep"), subLepText);

  syncManualInput("numQ", state.Q, 1);
  syncManualInput("numL", state.L, 1);
  syncManualInput("numAlpha", state.alpha, 1);
  syncManualInput("numPhi", state.phi, 0);
  syncManualInput("numRope", state.lrope, 2);
  syncManualInput("numTheta", state.theta, 1);
  syncManualInput("numWind", state.windV, 1);
  syncManualInput("numLepX", state.lepX, 1);
  syncManualInput("numWallX", state.wallX, 1);
  syncManualInput("numCeilY", state.ceilY, 1);

  STEPPER_CONFIGS.lrope.max = c.ropeMaxSnapped;
  syncStepperButtonsState();

  const lblLepEl = document.getElementById("lblLepPos");
  if (lblLepEl) {
    setPlainText(
      lblLepEl,
      t("stepper.lepLabel", { y: state.lepY.toFixed(1), oz: c.protectZoneLep.toFixed(0) })
    );
  }

  const lblRopeEl = document.getElementById("lblRopeControl");
  if (lblRopeEl) {
    const ropeStr = c.drumLimitTripped
      ? t("stepper.ropeLabelOsk", {
          rem: c.drumRemainingM.toFixed(1),
          tot: c.crane.ropeLenM,
          n: c.reeving
        })
      : t("stepper.ropeLabel", {
          rem: c.drumRemainingM.toFixed(0),
          tot: c.crane.ropeLenM,
          n: c.reeving
        });
    setMathText(lblRopeEl, ropeStr);
  }

  const vbPanel = document.getElementById("variobasePanel");
  const badgeVario = document.getElementById("badgeVarioKop");
  if (state.safetySystem === "LICCON") {
    vbPanel.classList.add("visible");
    if (isVarioBaseActive()) {
      vbPanel.classList.remove("inactive");
      setMathText(badgeVario, t("vario.badgeActive", { phi: state.phi, kop: c.kop.toFixed(2) }));
      badgeVario.className = "badge-capsule " + (c.kop < 0.99 ? "badge-warn" : "badge-ok");
    } else {
      vbPanel.classList.add("inactive");
      setMathText(badgeVario, t("vario.badgeTires"));
      badgeVario.className = "badge-capsule badge-warn";
    }
  } else {
    vbPanel.classList.remove("visible", "inactive");
  }

  const btnCoord = document.getElementById("btnCoordToggle");
  if (btnCoord) {
    setPlainText(btnCoord, state.coordEnabled ? t("coord.btnOn") : t("coord.btnOff"));
    btnCoord.classList.toggle("btn-active", state.coordEnabled);
  }
  const coordGrid = document.getElementById("coordSteppersGrid");
  if (coordGrid) {
    coordGrid.classList.toggle("inactive", !state.coordEnabled);
  }
  const badgeCoord = document.getElementById("badgeCoordStatus");
  if (!state.coordEnabled) {
    setPlainText(badgeCoord, t("coord.statusOff"));
    badgeCoord.className = "badge-capsule badge-muted";
  } else if (c.coordTripped) {
    setPlainText(badgeCoord, t("coord.statusTrip"));
    badgeCoord.className = "badge-capsule badge-err";
  } else {
    setPlainText(badgeCoord, t("coord.statusOk"));
    badgeCoord.className = "badge-capsule badge-ok";
  }

  const boomUpBlocked =
    c.lepTripped ||
    c.tiltTripped ||
    c.forbiddenSectorTripped ||
    c.coordCeilTripped ||
    c.hydPressureTripped ||
    state.windTripped;

  updateDriveCell("HoistUp", c.hardCutActive || c.a2bTripped, c.pwmFactor, false, isDiscrete);
  updateDriveCell("BoomDown", c.hardCutActive || c.a2bTripped || c.coordWallTripped, c.pwmFactor, false, isDiscrete);
  updateDriveCell("TeleOut", c.hardCutActive || c.a2bTripped || c.coordTripped, c.pwmFactor, false, isDiscrete);
  updateDriveCell("BoomUp", boomUpBlocked, c.pwmFactor, !boomUpBlocked && c.overloadTripped, isDiscrete);
  updateDriveCell("Slew", c.hardCutActive, c.pwmFactor, false, isDiscrete);

  const hardSensors = [];
  if (c.a2bTripped) hardSensors.push(t("sensor.a2b"));
  if (c.tiltTripped) hardSensors.push(t("sensor.tilt"));
  if (state.windTripped) hardSensors.push(t("sensor.wind"));
  if (c.lepTripped) hardSensors.push(t("sensor.lep"));
  if (c.forbiddenSectorTripped) hardSensors.push(t("sensor.zone240"));
  if (c.hydPressureTripped) hardSensors.push(t("sensor.hydMax"));

  const driveSensorsEl = document.getElementById("driveSensors");
  const stateSensorsEl = document.getElementById("stateDriveSensors");
  const badgeSensorsEl = document.getElementById("badgeDriveSensors");
  if (hardSensors.length > 0) {
    const allTrips = c.drumLimitTripped ? [...hardSensors, t("sensor.osk")] : hardSensors;
    driveSensorsEl.classList.add("locked");
    driveSensorsEl.classList.remove("warned");
    setPlainText(stateSensorsEl, t("drive.sensorsTrip", { list: allTrips.join(", ") }));
    setPlainText(badgeSensorsEl, t("drive.badgeTrip"));
    badgeSensorsEl.className = "badge-capsule badge-err";
  } else if (c.drumLimitTripped) {
    driveSensorsEl.classList.remove("locked");
    driveSensorsEl.classList.add("warned");
    setPlainText(stateSensorsEl, t("drive.sensorsOsk", { n: c.reeving }));
    setPlainText(badgeSensorsEl, t("drive.badgeOsk"));
    badgeSensorsEl.className = "badge-capsule badge-warn";
  } else {
    driveSensorsEl.classList.remove("locked", "warned");
    setPlainText(stateSensorsEl, t("drive.sensorsNorm"));
    setPlainText(badgeSensorsEl, t("drive.badgeOk"));
    badgeSensorsEl.className = "badge-capsule badge-ok";
  }

  setPlainText(
    document.getElementById("f1Num"),
    `${state.L.toFixed(1)} · cos(${state.alpha.toFixed(1)}°) − ${c.a0.toFixed(2)} ${fmtSigned(c.dR, 2)} ${fmtSigned(c.dR_theta, 2)} ${fmtSigned(c.dR_pend, 2)}`
  );
  setMathText(
    document.getElementById("f1Res"),
    t("f1.res", { r: c.R.toFixed(2), rBoom: c.R_boom.toFixed(2), h: c.H.toFixed(2) })
  );

  const hasSelfMoment = c.M_self_excess > 0.05;
  const hasSelfMomentCap = c.M_self_excess_cap > 0.05;
  const f2SymKey = c.isGrossMode
    ? (hasSelfMomentCap ? "f2.symGrossSelf" : "f2.symGross")
    : (hasSelfMomentCap ? "f2.symNetSelf" : "f2.symNet");
  setMathText(document.getElementById("f2Sym"), t(f2SymKey));
  setPlainText(
    document.getElementById("f2Num"),
    hasSelfMomentCap
      ? `min(${c.crane.Qmax.toFixed(1)} · ${c.kL.toFixed(3)} · ${c.kop.toFixed(2)}, max(0, ${c.Mdop.toFixed(1)} − ${c.M_self_excess_cap.toFixed(1)}) / (9.81 · ${c.R.toFixed(2)}))`
      : `min(${c.crane.Qmax.toFixed(1)} · ${c.kL.toFixed(3)} · ${c.kop.toFixed(2)}, ${c.crane.Mnom.toFixed(1)} · ${c.kL.toFixed(3)} · ${c.kop.toFixed(2)} / (9.81 · ${c.R.toFixed(2)}))`
  );
  setMathText(
    document.getElementById("f2Res"),
    c.isGrossMode
      ? t("f2.resGross", { qdop: c.Qdop.toFixed(2), qnet: c.Qdop_net.toFixed(2), mdop: c.Mdop.toFixed(1) })
      : t("f2.resNet", { qdop: c.Qdop.toFixed(2), mdop: c.Mdop.toFixed(1) })
  );

  const f3SymKey = c.isGrossMode
    ? (hasSelfMoment ? "f3.symGrossSelf" : "f3.symGross")
    : (hasSelfMoment ? "f3.symNetSelf" : "f3.symNet");
  setMathText(document.getElementById("f3Sym"), t(f3SymKey));
  setPlainText(
    document.getElementById("f3Num"),
    c.isGrossMode
      ? `(${c.Q_eff.toFixed(1)} + ${c.qHook_eff.toFixed(2)}) · 9.81 · ${c.R.toFixed(2)} + ${c.dM_dyn.toFixed(1)} + ${c.Mw.toFixed(1)}` + (hasSelfMoment ? ` + ${c.M_self_excess.toFixed(1)}` : "")
      : `${c.Q_eff.toFixed(1)} · 9.81 · ${c.R.toFixed(2)} + ${c.dM_dyn.toFixed(1)} + ${c.Mw.toFixed(1)}` + (hasSelfMoment ? ` + ${c.M_self_excess.toFixed(1)}` : "")
  );
  setPlainText(document.getElementById("f3Res"), t("f3.res", { mgr: c.Mgr.toFixed(1) }));

  setPlainText(
    document.getElementById("f4Num"),
    `max(${c.Qdyn.toFixed(2)} / ${c.Q_cap_struct.toFixed(2)} = ${c.K_Q.toFixed(1)}%, ${c.Mgr.toFixed(1)} / ${c.Mdop.toFixed(1)} = ${c.K_M.toFixed(1)}%)`
  );
  setPlainText(
    document.getElementById("f4Res"),
    t("f4.res", { k: c.K.toFixed(1), lim: c.limitPct.toFixed(0) })
  );

  setMathText(
    document.getElementById("f5Num"),
    t("f5.num", {
      mpiv: c.Mpiv.toFixed(1),
      rc: c.rc.toFixed(2),
      fcyl: c.Fcyl.toFixed(1),
      sr: c.Sr.toFixed(4),
      sp: c.Sp.toFixed(4)
    })
  );
  setMathText(
    document.getElementById("f5Res"),
    c.hydPressureTripped
      ? t("f5.resOver", { fcyl: c.Fcyl.toFixed(1), pp: c.Pp.toFixed(2), pmax: c.crane.Pmax })
      : t("f5.res", { fcyl: c.Fcyl.toFixed(1), pp: c.Pp.toFixed(2) })
  );

  setMathText(
    document.getElementById("f6Num"),
    `${c.qDyn0.toFixed(1)} · (${c.kH_boom.toFixed(2)} · ${c.cxBoomEff.toFixed(2)} · ${c.A_boom.toFixed(2)} + ${c.kH_cargo.toFixed(2)} · 1.2 · ${c.A_cargo.toFixed(2)})\n18 · ${c.U_kv} / (${c.r_lep.toFixed(2)} + 0.5)`
  );
  setMathText(
    document.getElementById("f6Res"),
    t("f6.res", { fw: c.Fw.toFixed(1), ulep: c.U_lep.toFixed(1) })
  );

  setMathText(document.getElementById("legOscK"), t("chart.oscK", { k: c.K.toFixed(1) }));
  setMathText(document.getElementById("legOscP"), t("chart.oscP", { pp: c.Pp.toFixed(2) }));
  setMathText(
    document.getElementById("legWorkPt"),
    c.isGrossMode
      ? t("chart.workPtGross", { r: c.R.toFixed(1), q: c.Qtotal.toFixed(2) })
      : t("chart.workPtNet", { r: c.R.toFixed(1), q: c.Q_eff.toFixed(1) })
  );
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  setPlainText(
    document.getElementById("lblThemeBtn"),
    theme === "dark" ? t("header.themeDark") : t("header.themeLight")
  );
  cacheThemePalette();
  state.renderDirty = true;
}

function applyUiZoom(zoomVal) {
  const clamped = Math.max(0.75, Math.min(2.0, zoomVal));
  state.uiZoom = clamped;
  document.documentElement.style.setProperty("--ui-zoom", String(clamped));

  const selectEl = document.getElementById("selectUiZoom");
  if (selectEl) {
    let bestOpt = "1";
    let minDiff = 999;
    Array.from(selectEl.options).forEach((o) => {
      const diff = Math.abs(parseFloat(o.value) - clamped);
      if (diff < minDiff) {
        minDiff = diff;
        bestOpt = o.value;
      }
    });
    selectEl.value = bestOpt;
  }
  state.renderDirty = true;
}

function syncOverrideButtonUI() {
  const lbl = document.getElementById("lblBtnOverride");
  const btn = document.getElementById("btnOverrideKey");
  if (lbl) {
    setPlainText(lbl, state.overrideActive ? t("btn.overrideOn") : t("btn.overrideOff"));
  }
  if (btn) {
    btn.classList.toggle("btn-active", state.overrideActive);
  }
}

function seedOscBuffer() {
  if (!state.calc || !state.calc.crane) return;
  if (state.oscBuffer.length === 0) {
    state.oscBuffer.push({ K: state.calc.K, Pp: state.calc.Pp });
  }
}

function applyCraneDefaults(classId) {
  const crane = CRANE_CLASSES[classId];
  if (!crane) return;
  state.craneClassId = classId;

  const qMaxSnapped = Number((Math.ceil(crane.Qmax * 1.25 * 10) / 10).toFixed(1));
  STEPPER_CONFIGS.Q.max = qMaxSnapped;
  state.Q = crane.Qdef;

  STEPPER_CONFIGS.L.min = crane.Lmin;
  STEPPER_CONFIGS.L.max = crane.Lmax;
  state.L = crane.Ldef;

  const wallMax = Math.max(50.0, Math.ceil((crane.Lmax + 12) / 5) * 5);
  const ceilMax = Math.max(55.0, Math.ceil((crane.Lmax + 10) / 5) * 5);
  const lepMin = Math.ceil((crane.chassisRight + 2.0) * 2) / 2;
  const lepMax = Math.max(60.0, Math.ceil((crane.Lmax + 42) / 5) * 5);

  STEPPER_CONFIGS.wallX.max = wallMax;
  STEPPER_CONFIGS.ceilY.max = ceilMax;
  STEPPER_CONFIGS.lepX.min = lepMin;
  STEPPER_CONFIGS.lepX.max = lepMax;

  state.alpha = 55.0;
  state.phi = 45.0;
  state.lrope = 2.50;
  state.theta = 0.3;
  state.windV = 6.0;
  const defReachR = crane.Ldef * Math.cos((state.alpha * Math.PI) / 180) - crane.a0;
  const maxReachR = crane.Lmax * Math.cos((15 * Math.PI) / 180) - crane.a0;
  state.lepY = POWER_LINE_HEIGHT[state.powerLineKv] || 6.0;
  state.lepX = computeSafeLepX(crane, state.powerLineKv, defReachR);

  state.wallX = Math.min(wallMax, Math.max(8.0, Math.round(maxReachR - 1.5)));
  state.ceilY = Math.min(ceilMax, Math.round(crane.Lmax + 1));
  state.coordEnabled = false;

  state.camZoom = 1.0;
  state.camPanX = 0;
  state.camPanY = 0;

  STEPPER_CONFIGS.lrope.max = getSnappedRopeMax(state.L, state.alpha, state.theta, state.Q);

  state.overrideActive = false;
  syncOverrideButtonUI();

  state.shockActive = false;
  state.shockStartSimSec = 0;
  state.prevOverloadLocked = false;
  state.windExceedTime = 0;
  state.windTripped = false;
  state.pendAngle = 0.0;
  state.pendVel = 0.0;
  state.boomVibPos = 0.0;
  state.boomVibVel = 0.0;
  state.prevHeadX = null;
  state.prevHeadVel = 0.0;
  state.prevPhi = null;
  state.prevOmegaPhi = 0.0;
  state.oscBuffer = [];
  state.oscSampleAccum = 0;

  syncVarioBaseSelectors();
  syncControlsDisabledState();
  state.renderDirty = true;
}

let rafId = null;

function startSimulationLoop() {
  if (rafId !== null || state.isMobileBlocked) return;
  lastFrameMs = performance.now();
  rafId = requestAnimationFrame(simulationLoop);
}

function stopSimulationLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function checkViewportSupport() {
  const blocked = window.innerWidth < SITE_CONFIG.minDesktopWidth;
  if (blocked !== state.isMobileBlocked) {
    state.isMobileBlocked = blocked;
    if (blocked) {
      stopSimulationLoop();
    } else {
      state.renderDirty = true;
      startSimulationLoop();
    }
  }
}

function applyCameraMode(mode, resetZoom) {
  state.cameraMode = mode;
  state.camPanX = 0;
  state.camPanY = 0;
  if (resetZoom) {
    state.camZoom = 1.0;
  }
  const btnFocus = document.getElementById("btnCamFocus");
  const btnWide = document.getElementById("btnCamWide");
  if (btnFocus) btnFocus.classList.toggle("btn-active", mode === "focus");
  if (btnWide) btnWide.classList.toggle("btn-active", mode === "wide");
  state.renderDirty = true;
}

function renderAll() {
  updateDOMInterface();
  drawCraneSchematic();
  drawParameterRecorder();
  drawLoadCurveChart();
}

function initEvents() {
  // Disable text selection and copying outside numeric input fields (right-click menu preserved)
  // Запрет выделения и копирования текста вне числовых полей ввода (ПКМ не отключается)
  const isEditableTarget = (el) => Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA"));
  document.addEventListener("copy", (e) => {
    e.preventDefault();
  });
  document.addEventListener("cut", (e) => {
    e.preventDefault();
  });
  document.addEventListener("dragstart", (e) => {
    e.preventDefault();
  });
  document.addEventListener("selectstart", (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = String(e.key || "").toLowerCase();
    if (k === "c" || k === "x") {
      e.preventDefault();
    } else if (k === "a" && !isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  const unlockAudio = () => {
    if (state.soundEnabled) getAudioContext();
  };
  window.addEventListener("pointerdown", unlockAudio, { once: true, passive: true });
  window.addEventListener("keydown", unlockAudio, { once: true, passive: true });

  window.addEventListener("resize", () => {
    checkViewportSupport();
    state.renderDirty = true;
  });

  document.getElementById("btnThemeToggle").addEventListener("click", () => {
    state.userThemeOverridden = true;
    applyTheme(state.theme === "light" ? "dark" : "light");
  });

  document.getElementById("btnPauseToggle").addEventListener("click", () => {
    state.isPaused = !state.isPaused;
    if (!state.isPaused) {
      lastFrameMs = performance.now();
    }

    document.getElementById("appRoot").classList.toggle("is-paused", state.isPaused);
    if (state.isPaused && document.activeElement && document.activeElement.classList.contains("stepper-num-input")) {
      document.activeElement.blur();
    }

    syncControlsDisabledState();

    const btn = document.getElementById("btnPauseToggle");
    btn.classList.toggle("btn-paused", state.isPaused);
    setPlainText(
      document.getElementById("lblPauseBtn"),
      state.isPaused ? t("header.resume") : t("header.pause")
    );

    const barsEl = document.getElementById("iconPauseBars");
    const playEl = document.getElementById("iconPausePlay");
    if (barsEl) barsEl.classList.toggle("is-hidden", state.isPaused);
    if (playEl) playEl.classList.toggle("is-hidden", !state.isPaused);

    state.renderDirty = true;
    renderAll();
  });

  document.getElementById("btnSoundToggle").addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    if (state.soundEnabled) getAudioContext();
    setPlainText(
      document.getElementById("lblSoundBtn"),
      state.soundEnabled ? t("header.soundOn") : t("header.soundOff")
    );
    document.getElementById("btnSoundToggle").classList.toggle("btn-active", state.soundEnabled);
  });

  const zoomSteps = [0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];
  document.getElementById("selectUiZoom").addEventListener("change", (e) => {
    applyUiZoom(parseFloat(e.target.value));
  });
  document.getElementById("btnZoomOut").addEventListener("click", () => {
    const idx = zoomSteps.findIndex((z) => z >= state.uiZoom - 0.01);
    applyUiZoom(zoomSteps[Math.max(0, idx - 1)]);
  });
  document.getElementById("btnZoomIn").addEventListener("click", () => {
    const idx = zoomSteps.findIndex((z) => z >= state.uiZoom - 0.01);
    applyUiZoom(zoomSteps[Math.min(zoomSteps.length - 1, idx + 1)]);
  });

  document.getElementById("selectCraneClass").addEventListener("change", (e) => {
    if (state.isPaused) return;
    const crane = CRANE_CLASSES[e.target.value];
    if (!crane) return;
    applyCraneDefaults(e.target.value);
    applyCameraMode(parseFloat(state.powerLineKv) > 0.4 ? "wide" : "focus", true);
    runPhysicsModel(0);
    seedOscBuffer();
    logConfigAction(t("ev.craneSelect", { qmax: crane.Qmax }));
  });

  document.getElementById("selectSafetySystem").addEventListener("change", (e) => {
    if (state.isPaused) return;
    state.safetySystem = e.target.value;

    if (state.safetySystem === "LICCON") {
      if (state.outriggerMode === "100" || state.outriggerMode === "50" || state.outriggerMode === "0") {
        const legVal = state.outriggerMode === "100" ? 1.0 : state.outriggerMode === "50" ? 0.5 : 0.0;
        state.varioLegs.RL = legVal;
        state.varioLegs.FL = legVal;
        state.varioLegs.FR = legVal;
        state.varioLegs.RR = legVal;
      }
    } else if (state.outriggerMode === "vario") {
      state.outriggerMode = "100";
    }

    syncVarioBaseSelectors();
    runPhysicsModel(0);
    STEPPER_CONFIGS.lrope.max = state.calc.ropeMaxSnapped;
    syncControlsDisabledState();
    logConfigAction(t("ev.safetySelect", { sys: state.safetySystem }));
  });

  document.getElementById("selectOutriggers").addEventListener("change", (e) => {
    if (state.isPaused) return;
    state.outriggerMode = e.target.value;

    if (state.safetySystem === "LICCON" && state.outriggerMode !== "vario") {
      const legVal = state.outriggerMode === "100" ? 1.0 : state.outriggerMode === "50" ? 0.5 : 0.0;
      state.varioLegs.RL = legVal;
      state.varioLegs.FL = legVal;
      state.varioLegs.FR = legVal;
      state.varioLegs.RR = legVal;
      syncVarioBaseSelectors();
    }
    runPhysicsModel(0);
    STEPPER_CONFIGS.lrope.max = state.calc.ropeMaxSnapped;
    syncControlsDisabledState();
    const outAction = state.outriggerMode === "0"
      ? t("ev.outriggerTires")
      : t("ev.outriggerPct", { pct: state.outriggerMode, kop: state.calc.kop.toFixed(2) });
    logConfigAction(outAction);
  });

  document.getElementById("selectPowerLine").addEventListener("change", (e) => {
    if (state.isPaused) return;
    state.powerLineKv = e.target.value;
    const crane = CRANE_CLASSES[state.craneClassId];
    state.lepY = POWER_LINE_HEIGHT[state.powerLineKv] || 7.0;
    const refReach = state.calc && Number.isFinite(state.calc.R_boom)
      ? state.calc.R_boom
      : (state.L * Math.cos((state.alpha * Math.PI) / 180) - crane.a0);
    state.lepX = computeSafeLepX(crane, state.powerLineKv, refReach);
    applyCameraMode("wide", true);
    runPhysicsModel(0);
    syncControlsDisabledState();
    logConfigAction(
      t("ev.lepSelect", {
        kv: state.powerLineKv,
        x: state.lepX.toFixed(1),
        y: state.lepY.toFixed(1),
        oz: state.calc.protectZoneLep.toFixed(0)
      })
    );
  });

  ["RL", "FL", "FR", "RR"].forEach((leg) => {
    document.getElementById("vb" + leg).addEventListener("change", (e) => {
      if (state.isPaused || !isVarioBaseActive()) return;
      state.varioLegs[leg] = parseFloat(e.target.value);

      const vals = [state.varioLegs.RL, state.varioLegs.FL, state.varioLegs.FR, state.varioLegs.RR];
      if (vals.every((v) => v === 1.0)) {
        state.outriggerMode = "100";
      } else if (vals.every((v) => v === 0.5)) {
        state.outriggerMode = "50";
      } else {
        state.outriggerMode = "vario";
      }
      syncVarioBaseSelectors();
      runPhysicsModel(0);
      STEPPER_CONFIGS.lrope.max = state.calc.ropeMaxSnapped;
      syncControlsDisabledState();
      const pct = (v) => Math.round(v * 100);
      logConfigAction(
        t("ev.varioChange", {
          rl: pct(state.varioLegs.RL),
          fl: pct(state.varioLegs.FL),
          fr: pct(state.varioLegs.FR),
          rr: pct(state.varioLegs.RR)
        })
      );
    });
  });

  const applyStepperValue = (key, rawVal) => {
    const cfg = STEPPER_CONFIGS[key];
    const clamped = Math.max(cfg.min, Math.min(cfg.max, rawVal));
    const snappedRaw = cfg.min + Math.round((clamped - cfg.min) / cfg.step) * cfg.step;
    const snapped = Math.max(cfg.min, Math.min(cfg.max, Number(snappedRaw.toFixed(cfg.decimals))));
    const groundSafe = clampControlForGround(key, snapped, cfg.step, cfg.decimals);
    if (key === "L" && groundSafe !== state.L) {
      // Rope conservation law during telescoping: Δl_rope = −ΔL / n
      // Закон сохранения размотанного каната при телескопировании: Δl_кан = −ΔL / n
      const crane = CRANE_CLASSES[state.craneClassId];
      const reeving = getWorkingReeving(crane, state.Q);
      const dL = groundSafe - state.L;
      state.L = groundSafe;
      const maxRopeNew = getSnappedRopeMax(state.L, state.alpha, state.theta, state.Q);
      state.lrope = Math.max(0.05, Math.min(maxRopeNew, Number((state.lrope - dL / reeving).toFixed(4))));
      const ropeNumEl = document.getElementById("numRope");
      if (ropeNumEl && document.activeElement !== ropeNumEl) {
        ropeNumEl.value = state.lrope.toFixed(2);
      }
    } else {
      state[key] = groundSafe;
      if (key === "Q" && state.Q > 0.05) {
        const crane = CRANE_CLASSES[state.craneClassId];
        const minBoomR = snapRopeUp(getMinRopeForBoomClearance(crane, state.L, state.alpha, state.theta, state.Q));
        const maxR = getSnappedRopeMax(state.L, state.alpha, state.theta, state.Q);
        let adjRope = state.lrope;
        if (adjRope > maxR) {
          adjRope = maxR;
        }
        if (adjRope < minBoomR) {
          adjRope = Math.min(maxR, minBoomR);
        }
        if (adjRope !== state.lrope) {
          state.lrope = adjRope;
          const ropeNumEl = document.getElementById("numRope");
          if (ropeNumEl && document.activeElement !== ropeNumEl) {
            ropeNumEl.value = state.lrope.toFixed(2);
          }
        }
      }
    }
    if (key === "lepX" && state.cameraMode !== "wide") {
      applyCameraMode("wide", true);
    }
    const numEl = document.getElementById(cfg.numId);
    if (numEl) {
      numEl.value = state[key].toFixed(cfg.decimals);
    }
    runPhysicsModel(0);
    STEPPER_CONFIGS.lrope.max = state.calc.ropeMaxSnapped;
    syncStepperButtonsState();
    state.renderDirty = true;
  };

  const bindStepperControl = (key) => {
    const cfg = STEPPER_CONFIGS[key];
    const numEl = document.getElementById(cfg.numId);
    const decBtn = document.getElementById(cfg.decId);
    const incBtn = document.getElementById(cfg.incId);

    const bindHoldButton = (btn, dir) => {
      if (!btn) return;
      let holdTimeout = null;
      let holdInterval = null;
      let winBound = false;

      const stopHold = () => {
        if (holdTimeout !== null) {
          clearTimeout(holdTimeout);
          holdTimeout = null;
        }
        if (holdInterval !== null) {
          clearInterval(holdInterval);
          holdInterval = null;
        }
        if (winBound) {
          window.removeEventListener("pointerup", stopHold);
          window.removeEventListener("pointercancel", stopHold);
          window.removeEventListener("blur", stopHold);
          winBound = false;
        }
      };

      const doStep = () => {
        if (state.isPaused || btn.disabled) {
          stopHold();
          return;
        }
        const nextVal = Number((state[key] + dir * cfg.step).toFixed(cfg.decimals));
        applyStepperValue(key, nextVal);
        if (btn.disabled) {
          stopHold();
        }
      };

      btn.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || state.isPaused || btn.disabled) return;
        e.preventDefault();
        if (document.activeElement && document.activeElement.classList.contains("stepper-num-input")) {
          document.activeElement.blur();
        }
        stopHold();
        if (!winBound) {
          window.addEventListener("pointerup", stopHold);
          window.addEventListener("pointercancel", stopHold);
          window.addEventListener("blur", stopHold);
          winBound = true;
        }
        doStep();
        holdTimeout = setTimeout(() => {
          holdInterval = setInterval(doStep, 75);
        }, 360);
      });

      btn.addEventListener("pointerup", stopHold);
      btn.addEventListener("pointercancel", stopHold);
      btn.addEventListener("pointerleave", stopHold);
      btn.addEventListener("blur", stopHold);
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          doStep();
        }
      });
    };

    bindHoldButton(decBtn, -1);
    bindHoldButton(incBtn, 1);

    if (!numEl) return;

    numEl.addEventListener("input", () => {
      if (state.isPaused) {
        numEl.value = state[key].toFixed(cfg.decimals);
        return;
      }
      let raw = numEl.value.replace(/[^\d.,]/g, "");
      if (cfg.decimals === 0) {
        raw = raw.replace(/[.,]/g, "");
      } else {
        const sepMatch = raw.match(/[.,]/);
        if (sepMatch) {
          const sepIdx = sepMatch.index;
          const intPart = raw.slice(0, sepIdx).replace(/[.,]/g, "");
          const fracPart = raw.slice(sepIdx + 1).replace(/[.,]/g, "").slice(0, cfg.decimals);
          raw = intPart + sepMatch[0] + fracPart;
        }
      }
      if (numEl.value !== raw) {
        numEl.value = raw;
      }
    });

    const commitManualValue = () => {
      if (state.isPaused) {
        numEl.value = state[key].toFixed(cfg.decimals);
        return;
      }
      const parsed = parseFloat(numEl.value.replace(",", "."));
      if (Number.isNaN(parsed)) {
        numEl.value = state[key].toFixed(cfg.decimals);
        return;
      }
      applyStepperValue(key, parsed);
    };

    numEl.addEventListener("change", commitManualValue);
    numEl.addEventListener("blur", commitManualValue);
    numEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitManualValue();
        numEl.blur();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        applyStepperValue(key, Number((state[key] + cfg.step).toFixed(cfg.decimals)));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        applyStepperValue(key, Number((state[key] - cfg.step).toFixed(cfg.decimals)));
      }
    });
  };

  Object.keys(STEPPER_CONFIGS).forEach((key) => bindStepperControl(key));

  document.getElementById("btnCoordToggle").addEventListener("click", () => {
    if (state.isPaused) return;
    state.coordEnabled = !state.coordEnabled;
    runPhysicsModel(0);
    syncControlsDisabledState();
    state.renderDirty = true;
    const msg = state.coordEnabled
      ? t("ev.coordOn", { x: state.wallX.toFixed(1), y: state.ceilY.toFixed(1) })
      : t("ev.coordOff");
    logConfigAction(msg);
  });

  document.getElementById("btnShockImpulse").addEventListener("click", () => {
    if (state.isPaused) return;
    if (state.calc && state.calc.cargoOnGround) {
      const msg = state.calc.cargoOnChassis ? t("ev.shockChassis") : t("ev.shockGround");
      logTelemetryEvent("OK", msg);
      return;
    }
    state.shockActive = true;
    state.shockStartSimSec = state.simTimeSec;
    const ropeRef = Math.max(0.5, state.calc.l_rope_world || state.lrope);
    const dvPend = (Math.random() > 0.5 ? 1 : -1) * (0.45 / ropeRef);
    state.pendVel = Math.max(-2.2, Math.min(2.2, state.pendVel + dvPend));
    const maxBv = state.calc && Number.isFinite(state.calc.maxVibVel) ? state.calc.maxVibVel : 0.45;
    const dvBoom = state.calc && Number.isFinite(state.calc.shockBoomDv) ? state.calc.shockBoomDv : 0.08;
    state.boomVibVel = Math.max(-maxBv, Math.min(maxBv, state.boomVibVel + dvBoom));
    runPhysicsModel(0);
    const evMeta = buildSafetyEventMeta(state.calc);
    state.lastEventSignature = evMeta.signature;
    const baseShock = t("ev.shock");
    const shockNote = evMeta.signature !== "OK" ? `${baseShock} → ${evMeta.reason}` : baseShock;
    logTelemetryEvent(state.calc.overallStatus === "ERR" ? "ERR" : "WARN", shockNote);
  });

  document.getElementById("btnOverrideKey").addEventListener("click", () => {
    if (state.isPaused) return;
    state.overrideActive = !state.overrideActive;
    syncOverrideButtonUI();
    runPhysicsModel(0);
    const evMeta = buildSafetyEventMeta(state.calc);
    state.lastEventSignature = evMeta.signature;
    const baseNote = state.overrideActive ? t("ev.keyOn") : t("ev.keyOff");
    const note = (evMeta.signature !== "OK" && evMeta.signature !== "WARN:W_OVR")
      ? `${baseNote} → ${evMeta.reason}`
      : baseNote;
    logTelemetryEvent(
      state.calc.overallStatus === "ERR" ? "ERR" : state.overrideActive ? "WARN" : state.calc.overallStatus,
      note
    );
  });

  document.getElementById("btnResetParams").addEventListener("click", () => {
    if (state.isPaused) return;
    applyCraneDefaults(state.craneClassId);
    applyCameraMode(parseFloat(state.powerLineKv) > 0.4 ? "wide" : "focus", true);
    runPhysicsModel(0);
    seedOscBuffer();
    logConfigAction(t("ev.reset"));
  });

  const btnFocus = document.getElementById("btnCamFocus");
  const btnWide = document.getElementById("btnCamWide");

  btnFocus.addEventListener("click", () => {
    applyCameraMode("focus", true);
  });

  btnWide.addEventListener("click", () => {
    applyCameraMode("wide", true);
  });

  const zoomCameraAt = (nextZoom, anchorX, anchorY) => {
    const clamped = Math.max(0.5, Math.min(4.0, Number(nextZoom.toFixed(2))));
    const prev = state.camZoom || 1.0;
    if (Math.abs(clamped - prev) < 1e-4) return;
    const ratio = clamped / prev;
    if (state.camView) {
      const cx = anchorX !== undefined ? anchorX : state.camView.centerScreenX;
      const cy = anchorY !== undefined ? anchorY : state.camView.centerScreenY;
      state.camPanX = (cx - state.camView.centerScreenX) * (1 - ratio) + state.camPanX * ratio;
      state.camPanY = (cy - state.camView.groundBaseY) * (1 - ratio) + state.camPanY * ratio;
    }
    state.camZoom = clamped;
    state.renderDirty = true;
  };

  document.getElementById("btnCamZoomIn").addEventListener("click", () => {
    const step = state.camZoom >= 2.0 ? 0.25 : 0.15;
    zoomCameraAt(state.camZoom + step);
  });

  document.getElementById("btnCamZoomOut").addEventListener("click", () => {
    const step = state.camZoom > 2.0 ? 0.25 : 0.15;
    zoomCameraAt(state.camZoom - step);
  });

  document.getElementById("btnCamReset").addEventListener("click", () => {
    state.camZoom = 1.0;
    state.camPanX = 0;
    state.camPanY = 0;
    state.renderDirty = true;
  });

  const wrapper = document.getElementById("craneCanvasWrapper");
  const startDrag = (clientX, clientY) => {
    state.isDragging = true;
    state.dragStartX = clientX / state.uiZoom - state.camPanX;
    state.dragStartY = clientY / state.uiZoom - state.camPanY;
  };
  const moveDrag = (clientX, clientY) => {
    if (!state.isDragging) return;
    state.camPanX = clientX / state.uiZoom - state.dragStartX;
    state.camPanY = clientY / state.uiZoom - state.dragStartY;
    state.renderDirty = true;
  };
  const endDrag = () => {
    state.isDragging = false;
  };

  wrapper.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest(".camera-toolbar")) return;
    startDrag(e.clientX, e.clientY);
  });
  window.addEventListener("mousemove", (e) => moveDrag(e.clientX, e.clientY));
  window.addEventListener("mouseup", endDrag);

  wrapper.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = wrapper.getBoundingClientRect();
      const mx = rect.width > 0 ? (e.clientX - rect.left) * (wrapper.offsetWidth / rect.width) : undefined;
      const my = rect.height > 0 ? (e.clientY - rect.top) * (wrapper.offsetHeight / rect.height) : undefined;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomCameraAt(state.camZoom * factor, mx, my);
    },
    { passive: false }
  );

  wrapper.addEventListener(
    "touchstart",
    (e) => {
      if (e.target.closest(".camera-toolbar")) return;
      if (e.touches.length === 1) startDrag(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  wrapper.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length === 1) moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  wrapper.addEventListener("touchcancel", endDrag, { passive: true });
  window.addEventListener("touchend", endDrag);
}

let lastFrameMs = performance.now();
const OSC_SAMPLE_STEP_SEC = 0.05;

function simulationLoop(nowMs) {
  rafId = null;
  if (state.isMobileBlocked) {
    return;
  }

  const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  if (!state.isPaused) {
    runPhysicsModel(dtSec);

    state.oscSampleAccum += dtSec;
    while (state.oscSampleAccum >= OSC_SAMPLE_STEP_SEC) {
      state.oscSampleAccum -= OSC_SAMPLE_STEP_SEC;
      state.oscBuffer.push({
        K: state.calc.K,
        Pp: state.calc.Pp
      });
      if (state.oscBuffer.length > state.maxOscPoints) {
        state.oscBuffer.shift();
      }
    }

    triggerSafetyBeep(state.calc.overallStatus, nowMs);
    renderAll();
  } else if (state.renderDirty) {
    renderAll();
    state.renderDirty = false;
  }

  rafId = requestAnimationFrame(simulationLoop);
}

window.addEventListener("pageshow", () => {
  window.scrollTo(0, 0);
});

window.addEventListener("DOMContentLoaded", () => {
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }
  window.scrollTo(0, 0);
  applyStaticTranslations();

  const footerEl = document.getElementById("lblFooterCopy");
  if (footerEl) {
    const startYear = SITE_CONFIG.startYear;
    const currentYear = new Date().getFullYear();
    const yearStr = currentYear > startYear ? `${startYear}–${currentYear}` : `${startYear}`;
    footerEl.textContent = t("footer.copy", { year: yearStr });
  }

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
      if (!state.userThemeOverridden) {
        applyTheme(e.matches ? "dark" : "light");
      }
    });
  }

  checkViewportSupport();
  applyTheme(state.theme);
  applyUiZoom(1.0);
  const initSelMap = {
    selectCraneClass: state.craneClassId,
    selectSafetySystem: state.safetySystem,
    selectOutriggers: state.outriggerMode,
    selectPowerLine: state.powerLineKv
  };
  Object.entries(initSelMap).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  });
  initEvents();
  applyCraneDefaults(state.craneClassId);
  runPhysicsModel(0);
  seedOscBuffer();
  state.lastEventSignature = buildSafetyEventMeta(state.calc).signature;
  logTelemetryEvent(state.calc.overallStatus, t("ev.init"));
  renderAll();
  requestAnimationFrame(() => {
    document.documentElement.classList.remove("theme-preload");
  });
  startSimulationLoop();
});
