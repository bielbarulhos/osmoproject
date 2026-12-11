/*
 * OSMO PROJECT — Converts a curve into frame-by-frame keyframes.
 *
 * One keyframe is placed on every frame of the sequence inside the segment.
 * gridOffset aligns the keyframe time space with the sequence frame grid, and
 * each value comes from the exact time of its frame, so every rendered frame
 * shows exactly the curve.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  const MAX_FRAMES = 3000;   // safety limit per segment (≈ 50 s at 60 fps)

  /** v0 + (v1 − v0)·p for numbers or [x, y] arrays. Overshoot is preserved. */
  function interpolate(v0, v1, p) {
    if (typeof v0 === "number" && typeof v1 === "number") return v0 + (v1 - v0) * p;
    if (Array.isArray(v0) && Array.isArray(v1) && v0.length === v1.length) {
      return v0.map((a, i) => a + (v1[i] - a) * p);
    }
    throw new Error("Unsupported keyframe value type for interpolation.");
  }

  /** Frame times strictly inside (start, end) on the grid  t ≡ gridOffset (mod tpf). */
  function frameTimes(start, end, tpf, gridOffset, frameStep) {
    const step = Math.max(1, Math.round(frameStep || 1));
    const off = ((Math.round(gridOffset || 0) % tpf) + tpf) % tpf;
    let t = start + ((((off - start) % tpf) + tpf) % tpf);
    const guard = Math.max(1, Math.round(tpf * 0.001));   // ignore frames glued to the start/end keyframes
    if (t <= start + guard) t += tpf;
    t += (step - 1) * tpf;          // with step 2: KEY · skip · KEY · skip …
    const out = [];
    for (; t < end - guard; t += step * tpf) out.push(t);
    return out;
  }

  /**
   * @param o { curve, startTicks, endTicks, ticksPerFrame, v0, v1, gridOffset?, frameStep? (1 = every frame) }
   * @returns {{ frames, points:[{ticks, progress, value}] }}
   *   points include the original start and end (exact v0 / v1).
   */
  function buildPlan(o) {
    const tpf = Number(o.ticksPerFrame);
    const start = Number(o.startTicks), end = Number(o.endTicks);
    if (!(tpf > 0)) throw new Error("Invalid frame rate.");
    if (!(end > start)) throw new Error("Segment end must be after its start.");
    const inner = frameTimes(start, end, tpf, o.gridOffset, o.frameStep);
    if (inner.length > MAX_FRAMES) throw new Error("Segment too long (" + inner.length + " frames).");

    const f = OSMO.curve.evaluator(o.curve);
    const duration = end - start;
    const points = [{ ticks: start, progress: f(0), value: o.v0 }];
    for (const t of inner) {
      const p = f((t - start) / duration);
      points.push({ ticks: t, progress: p, value: interpolate(o.v0, o.v1, p) });
    }
    points.push({ ticks: end, progress: f(1), value: o.v1 });
    return { frames: inner.length + 1, points };
  }

  // Premiere's fixed tick rate (ticks per second).
  const TICKS_PER_SECOND = 254016000000;
  function ticksPerFrameFor(fps) {
    const ntsc = { 23.976: 24, 29.97: 30, 47.952: 48, 59.94: 60, 119.88: 120 };
    if (ntsc[fps]) return Math.round((TICKS_PER_SECOND * 1001) / (ntsc[fps] * 1000));
    return Math.round(TICKS_PER_SECOND / fps);
  }

  OSMO.sampling = { MAX_FRAMES, interpolate, frameTimes, buildPlan, TICKS_PER_SECOND, ticksPerFrameFor };
})(typeof globalThis !== "undefined" ? globalThis : this);
