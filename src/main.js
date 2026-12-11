/*
 * OSMO PROJECT — panel entry point and UI orchestration.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const C = OSMO.curve, P = OSMO.premiere, S = OSMO.storage, panels = OSMO.panels;
  const $ = (id) => document.getElementById(id);

  const state = {
    curve: C.clone(C.DEFAULT_CURVE),
    history: new C.History(100),
    settings: S.loadSettings(),
    inspection: null,
    inspectToken: 0,
    initialized: false,
    unsubSelection: null,
  };
  let graph, saved, flashTimer = null, refreshTimer = null;

  // ---------------- curve state ----------------
  function setCurve(curve, recordHistory) {
    if (recordHistory) state.history.push(state.curve);
    state.curve = C.clone(curve);
    graph.setCurve(state.curve);
    saved.setCurrent(state.curve);
    updateToolbar();
  }

  function updateToolbar() {
    toggleDisabled('[data-cmd="undo"]', !state.history.canUndo());
    toggleDisabled('[data-cmd="redo"]', !state.history.canRedo());
  }
  function toggleDisabled(sel, off) {
    const n = document.querySelector(sel);
    if (!n) return;
    if (off) n.classList.add("disabled"); else n.classList.remove("disabled");
  }

  const commands = {
    undo() { const c = state.history.undo(state.curve); if (c) setCurve(c, false); },
    redo() { const c = state.history.redo(state.curve); if (c) setCurve(c, false); },
    reverse() { setCurve(C.reverse(state.curve), true); },
    mirrorH() { setCurve(C.mirrorH(state.curve), true); },
    mirrorV() { setCurve(C.mirrorV(state.curve), true); },
    reset() { setCurve(C.DEFAULT_CURVE, true); },
    copy() { S.set("clipboard", C.serialize(state.curve)); flash("Curve copied"); },
    paste() {
      const text = S.get("clipboard", null);
      if (!text) { flash("Nothing to paste"); return; }
      try { setCurve(C.parse(text), true); } catch (e) { flash(e.message); }
    },
  };

  // ---------------- layout: square graph that follows the panel size ----------------
  let lastSide = 0;
  let lastMode = "";
  /*
   * The panel height is shared out in priority order, from FIXED sizes (no
   * measuring of children: in Premiere such reads can be stale, and
   * measure → change → measure made the panel shake while resizing):
   *   1. the curve square, up to COMFORT px
   *   2. action buttons (small, then full size)
   *   3. presets (one row, then all rows) — skipped with "Hide presets"
   *   4. the curve square again, up to the width.
   * So when the panel shrinks, presets go first, then buttons, and the square
   * only after that. The square never gets smaller when the panel gets taller.
   */
  const MIN_GRAPH = 120, COMFORT = 240, HEADER = 34, BOTTOM = 46;
  function layout() {
    const app = $("app"), AW = app.clientWidth, AH = app.clientHeight;
    if (!AW || !AH) return;
    const compact = AW < 330;
    const width = AW < 250 ? "compact tiny" : compact ? "compact" : "";
    const padX = compact ? 16 : 24;
    const wanted = Math.max(MIN_GRAPH, Math.min(AW - padX, 560));   // square limited by width
    let free = AH - HEADER - BOTTOM - 8;                              // 8 = space around the square

    // fixed heights of the optional parts at this width
    const tbW = compact ? 200 : 262, tbSmallW = 186;                   // toolbar width (one row)
    const tbRows = (w) => (w <= AW - padX ? 1 : 2);
    const TB_FULL = tbRows(tbW) * 32 + 6 + 8, TB_SMALL = tbRows(tbSmallW) * 26 + 4 + 4;
    const thumbW = compact ? 36 : 44, rowH = compact ? 37 : 44;     // thumb + 1px border each side + margins
    const perRow = Math.max(1, Math.floor((AW - 24) / thumbW));
    const presetRows = Math.ceil(((saved && saved.items ? saved.items.length : 0) + 1) / perRow);
    const PRESET_1 = rowH + 16, PRESET_ALL = Math.min(presetRows, 2) * rowH + 16;

    // 1. square first, up to a comfortable size
    let side = Math.min(wanted, Math.max(MIN_GRAPH, Math.min(COMFORT, free)));
    free -= side;
    // 2. buttons
    let tb = "tb-hidden";
    if (free >= TB_FULL) { tb = ""; free -= TB_FULL; } else if (free >= TB_SMALL) { tb = "tb-small"; free -= TB_SMALL; }
    // 3. presets
    let presetsH = 0;
    if (!state.settings.hidePresets && tb === "") {
      if (free >= PRESET_ALL) presetsH = PRESET_ALL; else if (free >= PRESET_1) presetsH = PRESET_1;
      free -= presetsH;
    }
    // 4. only once buttons and presets are complete, what is left grows the
    //    square up to the width (growing it earlier would make it shrink back
    //    when the next part fits: the "shaking" while resizing)
    const complete = tb === "" && (state.settings.hidePresets || presetsH === PRESET_ALL);
    if (complete && free > 0) side = Math.min(wanted, side + free);    side = Math.round(side);

    const mode = (width + " " + tb + (presetsH ? "" : " saved-hidden")).replace(/\s+/g, " ").trim();
    if (mode !== lastMode) { lastMode = mode; app.className = mode; }
    const sv = $("saved");
    if (presetsH && sv.style.height !== presetsH + "px") { sv.style.height = presetsH + "px"; sv.style.maxHeight = presetsH + "px"; }
    if (side !== lastSide) {
      lastSide = side;
      const card = $("graphWrap");
      card.style.width = side + "px";
      card.style.height = side + "px";
    }
    graph.resize();
  }

  // ---------------- status ----------------
  function setConnection(kind) {
    $("connDot").className = "dot" + (kind === "on" ? " on" : kind === "err" ? " err" : "");
  }

  function selectionSummary() {
    const i = state.inspection;
    if (!i) return "";
    if (i.status === "no-premiere") return "Preview";
    if (i.status === "no-project") return "No project open";
    if (i.status === "no-sequence") return "No active sequence";
    if (i.status === "error") return "Could not read selection";
    if (!i.clips.length) return "Select a clip";
    if (i.light) return i.clips.length === 1 ? i.clips[0].name : i.clips.length + " clips";
    let ready = 0;
    i.clips.forEach((c) => c.props.forEach((p) => { if (p.segment && p.compatible) ready++; }));
    const clip = i.clips.length === 1 ? i.clips[0].name : i.clips.length + " clips";
    return ready ? clip : clip + " · no keyframes at playhead";
  }
  let flashUntil = 0;
  function showSummary() { if (Date.now() >= flashUntil) $("selInfo").textContent = selectionSummary(); }
  function flash(text) {
    $("selInfo").textContent = text;
    flashUntil = Date.now() + 3000;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(showSummary, 3050);
  }

  // ---------------- Premiere selection ----------------
  /**
   * full = false (selection changes): only clip names — cheap, so moving
   * around the timeline never makes Premiere wait on OSMO.
   * full = true (Apply): every animated property and its keyframes.
   */
  async function refreshSelection(full) {
    const token = ++state.inspectToken;            // drop results of stale requests
    let result;
    try { result = await OSMO.selection.inspect({ light: full !== true }); }
    catch (e) { result = { status: "error", message: e && e.message ? e.message : String(e) }; }
    if (token !== state.inspectToken) return state.inspection;
    state.inspection = result;
    setConnection(result.status === "no-premiere" ? "off" : result.status === "error" ? "err" : "on");
    showSummary();
    return result;
  }
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshSelection, 250);
  }
  async function bindSequenceEvents() {
    if (!P.available) return;
    try {
      if (state.unsubSelection) state.unsubSelection();
      const ctx = await P.getActiveSequence();
      state.unsubSelection = ctx.sequence ? P.onSelectionChanged(ctx.sequence, scheduleRefresh) : null;
    } catch (e) { state.unsubSelection = null; }
  }

  // ---------------- overlays ----------------
  function applySettings(patch) {
    Object.assign(state.settings, patch);
    S.saveSettings(state.settings);
    const accent = panels.THEMES[state.settings.theme] || panels.THEMES.blue;
    const applyIcon = document.querySelector("#btnApply svg path");     // dark icon on light accents (yellow)
    if (applyIcon) applyIcon.setAttribute("fill", state.settings.theme === "yellow" ? "#1a1a1a" : "#ffffff");
    document.body.className = "theme-" + state.settings.theme;
    const logo = document.querySelector(".logo path");
    if (logo) logo.setAttribute("stroke", accent);
    graph.setAccent(accent);
    saved.setColor(accent);
    if ("hidePresets" in patch) layout();           // the curve square takes the freed space
    if (!$("settingsPanel").classList.contains("hidden")) renderSettings();
  }
  function renderSettings() {
    panels.renderSettings($("settingsPanel"), state.settings, applySettings, closeOverlays, function () {
      saved.restorePresets();                       // Bounce + Speed Ramp come back
      saved.setCurrent(state.curve);
      flash("Defaults restored");
    });
  }
  function closeOverlays() { $("settingsPanel").classList.add("hidden"); }
  function toggleSettings() {
    const el = $("settingsPanel");
    if (el.classList.contains("hidden")) { renderSettings(); el.classList.remove("hidden"); } else closeOverlays();
  }

  // ---------------- apply ----------------
  function hidePopover() { $("popover").classList.add("hidden"); }

  async function onApply() {
    closeOverlays();
    if (!$("popover").classList.contains("hidden")) { hidePopover(); return; }
    if (OSMO.keyframes) OSMO.keyframes.log.length = 0;     // diagnostics describe the last Apply only
    const insp = await refreshSelection(true);
    const targets = panels.collectTargets(insp, state.curve);
    const ready = targets.filter((t) => t.ok);
    if (!ready.length) { flash(insp && insp.status === "ok" && insp.clips.length ? "Put the playhead between two keyframes" : "Select a clip"); return; }
    if (ready.length === 1 && targets.length === 1 && state.settings.autoApplySingle) { commitApply(ready); return; }
    const clipCount = insp && insp.clips ? insp.clips.length : 0;
    panels.renderApplyPopover($("popover"), targets, clipCount > 1, function (chosen) {
      hidePopover();
      commitApply(chosen);
    });
    $("popover").classList.remove("hidden");
  }

  let applying = false;
  async function commitApply(chosen) {
    if (!chosen.length) return;
    if (!P.available) { flash("Preview only"); return; }
    if (applying) return;
    applying = true;
    $("btnApply").classList.add("disabled");
    try {
      const res = await OSMO.keyframes.applyTargets(chosen, "OSMO Curve");
      flash(res.message);
      if (!res.ok) setConnection("err");
    } catch (e) {
      flash("Apply failed: " + (e && e.message ? e.message : e));
    } finally {
      applying = false;
      $("btnApply").classList.remove("disabled");
      setTimeout(refreshSelection, 600);
    }
  }

  // ---------------- init ----------------
  /** Hover tooltips for any element with a title (UXP does not show native ones reliably). */
  function setupTooltips() {
    const tip = $("tip");
    let current = null, timer = null;
    const findTarget = (n) => {
      for (; n && n !== document.body && n.getAttribute; n = n.parentNode) {
        if (n.getAttribute("title")) { n.setAttribute("data-tip", n.getAttribute("title")); n.removeAttribute("title"); }
        if (n.getAttribute("data-tip")) return n;
      }
      return null;
    };
    const hide = () => { clearTimeout(timer); current = null; tip.classList.add("hidden"); };
    document.addEventListener("mouseover", (e) => {
      const t = findTarget(e.target);
      if (t === current) return;
      hide();
      if (!t) return;
      current = t;
      timer = setTimeout(() => {
        if (current !== t) return;
        tip.textContent = t.getAttribute("data-tip");
        tip.classList.remove("hidden");
        const r = t.getBoundingClientRect(), W = document.documentElement.clientWidth || window.innerWidth;
        const tw = tip.offsetWidth || 80;
        let x = Math.round(r.left + r.width / 2 - tw / 2);
        x = Math.max(6, Math.min(W - tw - 6, x));
        let y = Math.round(r.bottom + 6);
        if (y + 28 > (window.innerHeight || 9999)) y = Math.round(r.top - 30);
        tip.style.left = x + "px";
        tip.style.top = y + "px";
      }, 350);
    });
    document.addEventListener("mousedown", hide);
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;
    setupTooltips();

    graph = new OSMO.GraphEditor({
      wrap: $("graphWrap"),
      onEditStart: (before) => { state.history.push(before); },
      onEdit: (c) => { state.curve = c; },
      onEditEnd: (c) => { state.curve = c; saved.setCurrent(c); updateToolbar(); },
    });
    saved = new OSMO.SavedCurves({ container: $("saved"), onPick: (c) => setCurve(c, true) });
    saved.onAdd = function () { flash(saved.add(state.curve) ? "Curve saved" : "Already saved"); };
    const savedRender = saved.render.bind(saved);       // presets added/removed → row count may change
    saved.render = function () { savedRender(); if (graph) layout(); };

    Array.prototype.forEach.call(document.querySelectorAll("[data-cmd]"), function (n) {
      n.addEventListener("click", function () { const f = commands[n.getAttribute("data-cmd")]; if (f) f(); });
    });
    $("btnSettings").addEventListener("click", toggleSettings);
    $("btnApply").addEventListener("click", onApply);
    document.addEventListener("mousedown", function (e) {
      const pop = $("popover");
      if (!pop.classList.contains("hidden") && !pop.contains(e.target) && !$("btnApply").contains(e.target)) hidePopover();
    });

    let resizeTimer = null;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 16); };
    window.addEventListener("resize", onResize);
    if (typeof root.ResizeObserver === "function") {
      try { new root.ResizeObserver(onResize).observe($("stage")); } catch (e) { /* not available */ }
    }

    saved.render();
    applySettings({});
    setCurve(state.curve, false);
    layout();
    setTimeout(layout, 60);

    if (P.available) {
      bindSequenceEvents();
      P.onSequenceActivated(function () { bindSequenceEvents(); scheduleRefresh(); });
    }
    refreshSelection();
  }

  // ---------------- UXP entry point ----------------
  let uxp = null;
  try { if (typeof require === "function") uxp = require("uxp"); } catch (e) { uxp = null; }

  if (uxp && uxp.entrypoints) {
    uxp.entrypoints.setup({
      panels: {
        osmoPanel: {
          create() { init(); },
          show() { init(); layout(); scheduleRefresh(); },
        },
      },
    });
  } else {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
