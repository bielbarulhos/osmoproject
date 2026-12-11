/*
 * OSMO PROJECT — the only place that loads the Premiere UXP API.
 * Outside Premiere (browser preview / tests) `available` is false and the UI
 * keeps working in "editor only" mode.
 */
(function (root) {
  "use strict";
  let ppro = null;
  let loadError = null;
  try {
    if (typeof require === "function") ppro = require("premierepro");
  } catch (e) { loadError = e; }

  async function getActiveProject() {
    if (!ppro) return null;
    return await ppro.Project.getActiveProject();
  }

  async function getActiveSequence() {
    const project = await getActiveProject();
    if (!project) return { project: null, sequence: null };
    const sequence = await project.getActiveSequence();
    return { project, sequence: sequence || null };
  }

  /**
   * Ticks per frame of a sequence.
   * SequenceSettings.getVideoFrameRate() exists only from Premiere 26.2;
   * Sequence.getTimebase() (25.6) returns ticks-per-frame as a string.
   */
  async function getTicksPerFrame(sequence) {
    try {
      const settings = await sequence.getSettings();
      if (settings && typeof settings.getVideoFrameRate === "function") {
        const fr = settings.getVideoFrameRate();
        if (fr && fr.ticksPerFrame > 0) return Number(fr.ticksPerFrame);
      }
    } catch (e) { /* fall through to timebase */ }
    const tb = Number(await sequence.getTimebase());
    if (tb > 0) return tb;
    throw new Error("Could not read the sequence frame rate.");
  }

  /** Subscribes to selection changes of a sequence. Returns an unsubscribe fn. */
  function onSelectionChanged(sequence, handler) {
    if (!ppro || !sequence) return function () {};
    const EM = ppro.EventManager, ev = ppro.Constants.SequenceEvent.SELECTION_CHANGED;
    EM.addEventListener(sequence, ev, handler, false);
    return function () { try { EM.removeEventListener(sequence, ev, handler, false); } catch (e) { /* ignore */ } };
  }

  /** Global "a sequence became active" event (re-binds the selection listener). */
  function onSequenceActivated(handler) {
    if (!ppro) return function () {};
    const EM = ppro.EventManager, ev = ppro.Constants.SequenceEvent.ACTIVATED;
    try { EM.addGlobalEventListener(ev, handler, false); } catch (e) { return function () {}; }
    return function () { try { EM.removeGlobalEventListener(ev, handler, false); } catch (e) { /* ignore */ } };
  }

  (root.OSMO = root.OSMO || {}).premiere = {
    get available() { return !!ppro; },
    get api() { return ppro; },
    loadError,
    getActiveProject, getActiveSequence, getTicksPerFrame,
    onSelectionChanged, onSequenceActivated,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
