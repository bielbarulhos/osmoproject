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

  // ---------------- layout: the whole panel scales as one piece ----------------
  let lastSide = 0;
  let lastMode = "";
  let lastK = 0;
  /*
   * Everything is designed at a base width of 300 px and multiplied by ONE
   * factor k (OSMO.scale), so header, curve, buttons, presets and APPLY grow
   * and shrink together. k is the largest value at which the whole panel
   * fits both the width and the height, so normally nothing needs scrolling;
   * only below the minimum size the middle area scrolls (smoothly).
   * Computed from fixed numbers, never from measured children (in Premiere
   * such reads can be stale, which made the panel shake while resizing).
   */
  const BASE_W = 300, GRAPH = 200, K_MIN = 0.6, K_MAX = 1.6;
  const HEADER = 34, BOTTOM = 47, STAGE_TOP = 6, TOOLBAR = 36, THUMB = 32, SAVED_PAD = 12;
  // The presets area is BASE_W * k wide, so the number per row never changes
  // with k (a row count that depends on k would make the panel jump).
  const SLOT = 34;                                        // side columns: "+" / pencil on the right, empty on the left
  const PER_ROW = Math.floor((BASE_W - 2 * SLOT - 8) / THUMB);
  function presetRows() {
    return Math.ceil(((saved && saved.items ? saved.items.length : 0)) / PER_ROW) || 1;
  }
  function baseHeight(rows) {
    const presets = SAVED_PAD + rows * THUMB;
    return HEADER + STAGE_TOP + GRAPH + 2 + TOOLBAR + presets + BOTTOM + 8;    // 8 = rounding margin
  }
  function layout() {
    const app = $("app"), AW = app.clientWidth, AH = app.clientHeight;
    if (!AW || !AH) return;
    const fit = (rows) => Math.min(AW / BASE_W, AH / baseHeight(rows));
    let k = fit(Math.min(2, presetRows()));          // presets: up to two rows kept in view
    k = Math.round(Math.max(K_MIN, Math.min(K_MAX, k)) * 100) / 100;

    const mode = "";
    if (mode !== lastMode) { lastMode = mode; app.className = mode; }
    if (k !== lastK) {
      lastK = k;
      OSMO.scale.apply(app, k);
      ["tbRow", "pRow"].forEach((id) => { $(id).style.width = Math.round(BASE_W * k) + "px"; });
      if (saved) saved.setScale(k);
    }
    const side = Math.round(GRAPH * k);
    if (side !== lastSide) {
      lastSide = side;
      const card = $("graphWrap");
      card.style.width = side + "px";
      card.style.height = side + "px";
    }
    graph.resize();
  }
  /** Scale factor for content rendered after layout (popups, presets). */
  function rescale(el) { if (lastK) OSMO.scale.apply(el, lastK); }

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
  // No settings any more: one blue accent, presets always shown, a single
  // easable property is applied directly. The only overlay is the LAST APPLY
  // diagnostics, and it exists in developer builds only (config.debug).
  const ACCENT = "#3b82f6";
  const DEBUG = !!(OSMO.config && OSMO.config.debug);
  function applyTheme() {
    document.body.className = "theme-blue";
    graph.setAccent(ACCENT);
    saved.setColor(ACCENT);
  }
  function renderDiagnostics() {
    panels.renderDiagnostics($("settingsPanel"), closeOverlays);
    rescale($("settingsPanel"));
  }
  function closeOverlays() { const el = $("settingsPanel"); if (el) el.classList.add("hidden"); }
  function toggleDiagnostics() {
    const el = $("settingsPanel");
    if (el.classList.contains("hidden")) { renderDiagnostics(); el.classList.remove("hidden"); } else closeOverlays();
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
    // Only one property can be eased: no question.
    if (ready.length === 1) { commitApply(ready); return; }
    // More than one property or clip under the playhead: ask, per clip → property.
    const clipCount = insp && insp.clips ? insp.clips.length : 0;
    const pop = $("popover");
    panels.renderApplyPopover(pop, targets, clipCount > 1, function (chosen) {
      hidePopover();
      commitApply(chosen);
    }, hidePopover);
    const list = pop.querySelector(".plist");
    rescale(pop);
    if (list) list.style.maxHeight = Math.max(80, $("app").clientHeight - Math.round(150 * (lastK || 1))) + "px";
    pop.classList.remove("hidden");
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
    saved = new OSMO.SavedCurves({ container: $("saved"), addSlot: $("slotAdd"), editSlot: $("slotEdit"), onPick: (c) => setCurve(c, true) });
    saved.onAdd = function () { flash(saved.add(state.curve) ? "Curve saved" : "Already saved"); };
    saved.onDeleted = function (n) { flash(n === 1 ? "1 curve deleted" : n + " curves deleted"); };
    const savedRender = saved.render.bind(saved);       // presets added/removed → row count may change
    saved.render = function () { savedRender(); rescale($("saved")); rescale($("slotAdd")); rescale($("slotEdit")); if (graph) layout(); };
    $("btnRestore").addEventListener("click", function () {
      const n = saved.restoreDefaults();
      saved.setCurrent(state.curve);
      flash(n ? "Default presets restored" : "Default presets already there");
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-cmd]"), function (n) {
      n.addEventListener("click", function () { const f = commands[n.getAttribute("data-cmd")]; if (f) f(); });
    });
    if (DEBUG) $("btnSettings").addEventListener("click", toggleDiagnostics);
    else ["btnSettings", "settingsPanel"].forEach(function (id) { const n = $(id); if (n) n.parentNode.removeChild(n); });
    $("btnApply").addEventListener("click", onApply);
    document.addEventListener("mousedown", function (e) {
      const pop = $("popover");
      if (!pop.classList.contains("hidden") && !pop.contains(e.target) && !$("btnApply").contains(e.target)) hidePopover();
    });

    let resizeTimer = null;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 16); };
    window.addEventListener("resize", onResize);
    OSMO.scale.smoothScroll($("scroller"));
    if (typeof root.ResizeObserver === "function") {
      try { new root.ResizeObserver(onResize).observe($("app")); } catch (e) { /* not available */ }
    }

    saved.render();
    applyTheme();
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
