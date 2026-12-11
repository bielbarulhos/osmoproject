/*
 * OSMO PROJECT — Cubic Bézier math for time easing.
 * P0 = (0, y0), P1 = (x1, y1), P2 = (x2, y2), P3 = (1, y3).
 * x (time) of the control points is clamped to [0, 1] so x(t) is monotonic:
 * every time value maps to exactly one curve value. y may overshoot.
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

  /** Normalizes a bezier definition: clamps time handles, fills defaults, rejects NaN. */
  function normalize(b) {
    const n = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
    return {
      x1: clamp(n(b.x1, 0), 0, 1),
      y1: n(b.y1, 0),
      x2: clamp(n(b.x2, 1), 0, 1),
      y2: n(b.y2, 1),
      y0: n(b.y0, 0),
      y3: n(b.y3, 1),
    };
  }

  /** Builds a fast evaluator y = f(x) for a bezier definition. */
  function createSolver(def) {
    const b = normalize(def);
    const kx = coeffs(0, b.x1, b.x2, 1);
    const ky = coeffs(b.y0, b.y1, b.y2, b.y3);

    function tForX(x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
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
