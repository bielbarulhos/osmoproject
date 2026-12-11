/*
 * OSMO PROJECT — writes keyframes to Premiere.
 *
 * Everything for one Apply happens inside ONE project.executeTransaction(),
 * so a single Ctrl+Z in Premiere undoes it completely.
 *
 * For each target property:
 *   1. remove keyframes OSMO itself created earlier in this segment (only when
 *      they still match exactly what OSMO wrote, see registry),
 *   2. freeze the original start/end tangents (never their values) so nothing
 *      before the start or after the end changes,
 *   3. add one keyframe every 2 frames (values from the curve), LINEAR.
 * Afterwards the written values are read back and compared (diagnostics).
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  // ---- registry of what OSMO wrote (this session only, never persisted) ----
  const registry = new Map();
  function rememberApplied(key, startTicks, endTicks, createdTicks) {
    registry.set(key, { startTicks, endTicks, created: createdTicks.slice() });
  }
  function findApplied(key, times, t) {
    const r = registry.get(key);
    if (!r || !(t >= r.startTicks && t < r.endTicks)) return null;
    const set = new Set(times);
    if (!set.has(r.startTicks) || !set.has(r.endTicks)) return null;
    const inside = times.filter((x) => x > r.startTicks && x < r.endTicks);
    if (inside.length !== r.created.length) return null;
    for (let i = 0; i < inside.length; i++) if (inside[i] !== r.created[i]) return null;
    return r;
  }

  // ---- diagnostics (kept in memory, shown in Tools) ----
  const log = [];
  function diag(line) {
    log.push(line);
    if (log.length > 80) log.shift();
    try { console.log("[OSMO] " + line); } catch (e) { /* ignore */ }
  }

  /** Builds a PointF robustly: some hosts ignore constructor args, so set x/y explicitly too. */
  function makePoint(ppro, x, y) {
    let p;
    try { p = new ppro.PointF(x, y); } catch (e) { p = ppro.PointF(x, y); }
    try { p.x = x; p.y = y; } catch (e) { /* read-only in some builds */ }
    return p;
  }
  function toKeyframeValue(ppro, v) {
    if (typeof v === "number") return v;
    if (Array.isArray(v) && v.length === 2) return makePoint(ppro, v[0], v[1]);
    throw new Error("Unsupported value type");
  }

  /** number / {value} / Keyframe {value:{value}} / PointF {x,y} → number or [x, y] (for diagnostics). */
  function norm(r) {
    for (let i = 0; i < 3 && r && typeof r === "object" && !Array.isArray(r) && "value" in r; i++) r = r.value;
    if (r && typeof r === "object" && !Array.isArray(r) && typeof r.x === "number") return [r.x, r.y];
    return r;
  }
  function unwrap(r) { return r && typeof r === "object" && !Array.isArray(r) && "value" in r ? r.value : r; }
  function distance(a, b) {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b);
    if (Array.isArray(a) && Array.isArray(b)) return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    return Infinity;
  }
  function fmt(v) { return Array.isArray(v) ? "[" + v.map((n) => +n.toFixed(4)).join(", ") + "]" : String(typeof v === "number" ? +v.toFixed(4) : JSON.stringify(v)); }

  /** Reads back a few written keyframes and compares them with the plan. */
  async function verify(ppro, t, middle) {
    // start, first two frame keyframes, end: planned vs stored in the keyframe vs getValueAtTime
    const seg = t.segment;
    const pts = [{ n: "start", ticks: seg.startTicks, value: seg.v0 }];
    if (middle[0]) pts.push({ n: "k1", ticks: middle[0].ticks, value: middle[0].value });
    if (middle[1]) pts.push({ n: "k2", ticks: middle[1].ticks, value: middle[1].value });
    pts.push({ n: "end", ticks: seg.endTicks, value: seg.v1 });
    let ok = true;
    for (const pt of pts) {
      const tt = ppro.TickTime.createWithTicks(String(pt.ticks));
      let kfv;
      try { const kf = t.param.getKeyframePtr(tt); kfv = kf ? unwrap(await kf.value) : undefined; } catch (e) { kfv = "err"; }
      if (kfv && typeof kfv === "object" && !Array.isArray(kfv) && "x" in kfv) kfv = [kfv.x, kfv.y];
      let atv;
      try { atv = unwrap(await t.param.getValueAtTime(tt)); } catch (e) { atv = "err"; }
      if (atv && typeof atv === "object" && !Array.isArray(atv) && "x" in atv) atv = [atv.x, atv.y];
      const got = typeof kfv === "number" || Array.isArray(kfv) ? kfv : atv;
      const scale = Math.max(1e-6, distance(seg.v0, seg.v1), 1);
      const bad = !(distance(got, pt.value) / scale < 0.01);
      if (bad) ok = false;
      diag((bad ? "✗ " : "✓ ") + t.label + " " + pt.n + ": plan " + fmt(pt.value) + " · kf " + fmt(kfv) + " · at " + fmt(atv));
    }
    return ok;
  }

  /**
   * @param targets [{ key, label, param, segment:{startTicks,endTicks,isLast,replaceTicks,v0,v1}, plan }]
   * @returns {Promise<{ok, created, message, mismatch}>}
   */
  async function applyTargets(targets, undoLabel) {
    const P = OSMO.premiere;
    if (!P.available) return { ok: false, created: 0, message: "Not running in Premiere" };
    const ppro = P.api;
    const project = await P.getActiveProject();
    if (!project) return { ok: false, created: 0, message: "No project open" };

    const LINEAR = ppro.Constants.InterpolationMode.LINEAR;
    const tick = (n) => ppro.TickTime.createWithTicks(String(n));
    let created = 0, failure = null, success = false;
    const applied = [];

    // ---- Freeze the original start/end keyframes BEFORE inserting anything ----
    // Auto Bezier / Continuous Bezier keyframes recompute their tangents from
    // their NEIGHBOURS. Inserting a keyframe 2 frames after the start would
    // re-shape the start's tangent: the animation BEFORE the start changes and
    // the first interval gets a jump (visible with motion blur). So:
    //   1. auto/continuous → BEZIER: tangents frozen as they are now,
    //   2. start: EASE_OUT and end: EASE_IN — only the side facing OSMO's
    //      keyframes changes; the side facing the rest of the animation is kept.
    const MODES = ppro.Constants.InterpolationMode || {};
    const modeName = (m) => { for (const k in MODES) if (MODES[k] === m) return k; return String(m); };
    diag("modes: " + Object.keys(MODES).join(","));
    const has = (k) => Object.prototype.hasOwnProperty.call(MODES, k);
    async function modeAt(param, ticks) {
      try { const kf = param.getKeyframePtr(tick(ticks)); return kf ? await kf.getTemporalInterpolationMode() : undefined; }
      catch (e) { return undefined; }
    }
    for (const t of targets) {
      const seg = t.segment;
      seg.startMode = await modeAt(t.param, seg.startTicks);
      seg.endMode = await modeAt(t.param, seg.endTicks);
      diag("apply " + t.label + " v0=" + fmt(seg.v0) + " v1=" + fmt(seg.v1) + " space=" + seg.timeSpace +
        " keys=" + (t.plan.points.length - 2) + " replace=" + (seg.replaceTicks || []).length +
        " startMode=" + modeName(seg.startMode) + " endMode=" + modeName(seg.endMode));
    }
    // Snapshot of the keyframe list, to find keyframes Premiere creates outside
    // the segment (a stray keyframe at time 0 made "delete all keyframes" fall
    // back to 0 instead of the original value).
    async function snapshot(param) {
      let times = [];
      try { times = (param.getKeyframeListAsTickTimes() || []).map((x) => Number(x.ticksNumber != null ? x.ticksNumber : x.ticks)); } catch (e) { /* ignore */ }
      return { times };
    }
    const strays = (t, b, now) => now.times.filter((x) => (x < t.segment.startTicks || x > t.segment.endTicks) && b.times.indexOf(x) < 0);
    const before = [];
    for (const t of targets) {
      const s = await snapshot(t.param);
      before.push(s);
      const ext = s.times.filter((x) => x < t.segment.startTicks || x > t.segment.endTicks);
      diag(t.label + ": " + s.times.length + " keys before apply" +
        (ext.length ? " · OUTSIDE the segment at " + ext.map((x) => x === 0 ? "0 (clip start)" : x).join(", ") : " · none outside the segment"));
    }
    const isAuto = (m) => m !== undefined && ((has("AUTO_BEZIER") && m === MODES.AUTO_BEZIER) || (has("CONTINUOUS_BEZIER") && m === MODES.CONTINUOUS_BEZIER));

    // UpdateUI is false on every action except the very last one: asking
    // Premiere to refresh its UI hundreds of times per Apply froze it.
    function run(freeze) {
      created = 0; applied.length = 0; failure = null; success = false;
      try {
        project.lockedAccess(function () {
          success = project.executeTransaction(function (compound) {
            let pending = null;
            const push = (a) => { if (pending) compound.addAction(pending); pending = a; };
            for (const t of targets) {
              const param = t.param, seg = t.segment;
              const middle = t.plan.points.slice(1, -1);
              const addKey = function (ticks, value) {
                const kf = param.createKeyframe(toKeyframeValue(ppro, value));
                kf.position = tick(ticks);
                push(param.createAddKeyframeAction(kf));
              };
              const setMode = (ticks, m) => push(param.createSetInterpolationAtKeyframeAction(tick(ticks), m, false));
              if (freeze) {
                // values of start/end are never rewritten; only their tangents are frozen
                if (has("BEZIER") && isAuto(seg.startMode)) setMode(seg.startTicks, MODES.BEZIER);
                if (has("BEZIER") && isAuto(seg.endMode)) setMode(seg.endTicks, MODES.BEZIER);
                if (has("EASE_OUT")) setMode(seg.startTicks, MODES.EASE_OUT);
                if (has("EASE_IN")) setMode(seg.endTicks, MODES.EASE_IN);
              }
              (seg.replaceTicks || []).forEach(function (ticks) {
                push(param.createRemoveKeyframeAction(tick(ticks), false));
              });
              middle.forEach(function (pt) { addKey(pt.ticks, pt.value); });
              // NO interpolation actions for the new keyframes here: an action
              // built before its keyframe exists (same transaction) falls back to
              // time 0 and creates a stray keyframe there. New keyframes are
              // born LINEAR; anything else is fixed afterwards (fixInterpolation).
              created += middle.length;
              applied.push({ t, middle, key: t.key, start: seg.startTicks, end: seg.endTicks, ticks: middle.map((p) => p.ticks) });
            }
            if (pending) compound.addAction(pending);
            // Refresh the UI once: re-set the EXISTING start keyframe to the mode
            // it already has (no change to the animation).
            const last = applied[applied.length - 1];
            if (last && last.t.segment.startMode !== undefined) {
              compound.addAction(last.t.param.createSetInterpolationAtKeyframeAction(tick(last.start), last.t.segment.startMode, true));
            }
          }, undoLabel);
        });
      } catch (e) {
        failure = e && e.message ? e.message : String(e);
      }
    }

    // Single attempt: after a failed transaction Premiere invalidates the
    // param objects, so a retry with them only fails again.
    run(true);

    if (failure || !success) {
      diag("transaction failed: " + (failure || "returned false"));
      return { ok: false, created: 0, message: "Premiere rejected the change. Nothing was applied." };
    }
    applied.forEach((a) => rememberApplied(a.key, a.start, a.end, a.ticks));

    // Only if Premiere did NOT create the new keyframes as LINEAR: set it now,
    // in a second step, when those keyframes exist (Adobe's samples do the same).
    for (const a of applied) {
      if (!a.middle.length) continue;
      const probes = [0, Math.floor(a.middle.length / 2), a.middle.length - 1];
      let wrong = false;
      for (const i of probes) {
        const m = await modeAt(a.t.param, a.middle[i].ticks);
        if (m !== undefined && m !== LINEAR) wrong = true;
      }
      if (!wrong) continue;
      try {
        project.lockedAccess(function () {
          project.executeTransaction(function (compound) {
            a.middle.forEach((pt, i) => compound.addAction(
              a.t.param.createSetInterpolationAtKeyframeAction(tick(pt.ticks), LINEAR, i === a.middle.length - 1)));
          }, undoLabel + " (linear)");
        });
        diag(a.t.label + ": new keyframes were not LINEAR, fixed in a second step");
      } catch (e) { diag("linear fix failed: " + e.message); }
    }

    let mismatch = false;
    for (const a of applied) {
      const b = before[targets.indexOf(a.t)];
      // Probe: WHEN does Premiere's stray keyframe appear? (pure reads)
      const probe = async (stage) => {
        const s = strays(a.t, b, await snapshot(a.t.param));
        return stage + "=" + (s.length ? s.join(",") : "none");
      };
      const stages = [await probe("afterWrite")];
      try { if (!(await verify(ppro, a.t, a.middle))) mismatch = true; }
      catch (e) { diag("verify error: " + e.message); }
      stages.push(await probe("afterVerify"));
      diag("after: startMode=" + modeName(await modeAt(a.t.param, a.start)) + " endMode=" + modeName(await modeAt(a.t.param, a.end)) +
        " k1Mode=" + (a.middle[0] ? modeName(await modeAt(a.t.param, a.middle[0].ticks)) : "-"));
      stages.push(await probe("afterModes"));
      diag("stray probe: " + stages.join(" · "));
      let now = await snapshot(a.t.param);
      let outside = strays(a.t, b, now);
      if (outside.length) {
        // Safety net: any other new keyframe outside the segment is removed
        // (second undo step, only if the sweep inside the Apply missed it).
        try {
          project.lockedAccess(function () {
            project.executeTransaction(function (compound) {
              outside.forEach((x, i) => compound.addAction(a.t.param.createRemoveKeyframeAction(tick(x), i === outside.length - 1)));
            }, undoLabel + " (cleanup)");
          });
          diag("cleanup removed stray keyframes at " + outside.join(","));
        } catch (e) { diag("cleanup failed: " + e.message); }
        now = await snapshot(a.t.param);
        outside = strays(a.t, b, now);
      }
      diag("keys " + b.times.length + "→" + now.times.length + " (planned +" + a.middle.length + ")" +
        (outside.length ? " · STILL OUTSIDE: " + outside.join(",") : " · nothing outside the segment"));
    }
    return {
      ok: true, created, mismatch,
      message: mismatch ? "Applied, but Premiere stored different values" : "Curve applied",
    };
  }

  OSMO.keyframes = { applyTargets, findApplied, rememberApplied, log, diag };
})(typeof globalThis !== "undefined" ? globalThis : this);
