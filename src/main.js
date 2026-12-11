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
   * Size priority when the panel gets short: the curve square is the MOST
   * important part and shrinks last. Before it, in this order:
   *   1. presets row → a single row   2. presets hidden
   *   3. smaller action buttons       4. action buttons hidden
   * ("Hide presets" in Settings starts at step 2.) Only then does the square
   * shrink, never below MIN_GRAPH.
   */
  const MIN_GRAPH = 120;
  const LEVELS = ["", "saved-1row", "saved-hidden", "saved-hidden tb-small", "saved-hidden tb-small tb-hidden"];
  function layout() {
    const app = $("app"), AW = app.clientWidth;
    const width = AW && AW < 250 ? "compact tiny" : AW && AW < 330 ? "compact" : "";
    const stage = $("stage");
    const tb = stage.querySelector(".toolbar");
    const padX = width ? 16 : 24;
    const wanted = Math.min(AW - padX, 560);                 // square limited only by width
    const comfortable = Math.min(wanted, 180);               // good enough to read and drag
    let side = 0, mode = "";
    for (let i = state.settings.hidePresets ? 2 : 0; i < LEVELS.length; i++) {
      mode = (width + " " + LEVELS[i]).trim();
      if (mode !== lastMode) { lastMode = mode; app.className = mode; }
      const H = stage.clientHeight;
      if (!AW || !H) return;
      const toolbarH = tb && tb.offsetParent !== null ? tb.offsetHeight + 8 : 0;
      side = Math.min(wanted, H - toolbarH - 8);
      if (side >= comfortable) break;
    }
    side = Math.round(Math.max(MIN_GRAPH, side));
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
