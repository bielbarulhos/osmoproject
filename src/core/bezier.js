/*
 * OSMO PROJECT — Cubic Bézier math for time easing.
 * P0 = (0, y0), P1 = (x1, y1), P2 = (x2, y2), P3 = (1, y3).
 * Handles may be anywhere (both axes). y may overshoot freely. When a handle's
 * x leaves [0, 1], x(t) can run backwards (a loop in time); keyframes cannot
 * do that, so time is followed FORWARD only: each time value takes the first
 * point where the curve reaches it, and backward stretches are skipped.
 */
(function (root) {
  "use strict";

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Polynomial coefficients of a 1-D cubic Bézier with p0, p1, p2, p3.
  function coeffs(p0, p1, p2, p3) {
    return {
      a: -p0 + 3 * p1 - 3 * p2 + p3,
      b: 3 * p0 - 6 * p1 + 3 * p2,
      c: -3 * p0 + 3 * p1,
      d: p0,
    };
  }
  function polyAt(k, t) { return ((k.a * t + k.b) * t + k.c) * t + k.d; }
  function polyDerivAt(k, t) { return (3 * k.a * t + 2 * k.b) * t + k.c; }

  const RANGE = 50;   // handles beyond ±50 squares are meaningless; guards against absurd input

  /** Normalizes a bezier definition: fills defaults, rejects NaN, bounds absurd values. */
  function normalize(b) {
    const n = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
    return {
      x1: clamp(n(b.x1, 0), -RANGE, 1 + RANGE),
      y1: clamp(n(b.y1, 0), -RANGE, 1 + RANGE),
      x2: clamp(n(b.x2, 1), -RANGE, 1 + RANGE),
      y2: clamp(n(b.y2, 1), -RANGE, 1 + RANGE),
      y0: n(b.y0, 0),
      y3: n(b.y3, 1),
    };
  }

  /**
   * t for a time x when x(t) is NOT monotonic: sample x(t), keep its running
   * maximum (time only moves forward), find the first sample reaching x and
   * refine inside that step by bisection.
   */
  function forwardTable(kx) {
    const N = 1024, ts = new Float64Array(N + 1), xs = new Float64Array(N + 1);
    let m = -Infinity;
    for (let i = 0; i <= N; i++) { const t = i / N; m = Math.max(m, polyAt(kx, t)); ts[i] = t; xs[i] = m; }
    return function (x) {
      let lo = 0, hi = N;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < x) lo = mid + 1; else hi = mid; }
      if (lo === 0) return 0;
      let a = ts[lo - 1], b = ts[lo];
      for (let i = 0; i < 40; i++) { const c = (a + b) / 2; if (polyAt(kx, c) < x) a = c; else b = c; }
      return (a + b) / 2;
    };
  }

  /** Builds a fast evaluator y = f(x) for a bezier definition. */
  function createSolver(def) {
    const b = normalize(def);
    const kx = coeffs(0, b.x1, b.x2, 1);
    const ky = coeffs(b.y0, b.y1, b.y2, b.y3);
    const monotonic = b.x1 >= 0 && b.x1 <= 1 && b.x2 >= 0 && b.x2 <= 1;
    const forward = monotonic ? null : forwardTable(kx);

    function tForX(x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      if (forward) return forward(x);
      // Newton–Raphson from a good initial guess.
      let t = x;
      for (let i = 0; i < 8; i++) {
        const err = polyAt(kx, t) - x;
        if (Math.abs(err) < 1e-7) return t;
        const d = polyDerivAt(kx, t);
        if (Math.abs(d) < 1e-6) break;
        t -= err / d;
        if (t < 0 || t > 1) break;
      }
      // Bisection fallback (always converges because x(t) is monotonic).
      let lo = 0, hi = 1;
      t = x;
      for (let i = 0; i < 60; i++) {
        const v = polyAt(kx, t);
        if (Math.abs(v - x) < 1e-9) return t;
        if (v < x) lo = t; else hi = t;
        t = (lo + hi) / 2;
      }
      return t;
    }

    function y(x) {
      if (x <= 0) return b.y0;
      if (x >= 1) return b.y3;
      return polyAt(ky, tForX(x));
    }
    y.def = b;
    return y;
  }

  /** Point on the curve at parameter t (used for drawing handles, not for timing). */
  function pointAt(def, t) {
    const b = normalize(def);
    return {
      x: polyAt(coeffs(0, b.x1, b.x2, 1), t),
      y: polyAt(coeffs(b.y0, b.y1, b.y2, b.y3), t),
    };
  }

  (root.OSMO = root.OSMO || {}).bezier = { normalize, createSolver, pointAt, clamp };
})(typeof globalThis !== "undefined" ? globalThis : this);
