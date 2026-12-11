/*
 * OSMO PROJECT — Curve model, transformations, serialization and editor history.
 *
 * A curve is one of:
 *   { type: "bezier", x1, y1, x2, y2, y0, y3 }        — editable cubic Bézier
 *   { type: "fn", fn: "bounceOut", flipH, flipV }      — exact easing function
 * Both map normalized time x∈[0,1] to normalized progress (may overshoot).
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const B = OSMO.bezier;
  const E = OSMO.easing;

  const FORMAT_VERSION = 1;
  const DEFAULT_CURVE = Object.freeze({ type: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1, y0: 0, y3: 1 });

  function round(v) { return Math.round(v * 1e6) / 1e6; }

  function makeBezier(b) {
    const n = B.normalize(b);
    return { type: "bezier", x1: round(n.x1), y1: round(n.y1), x2: round(n.x2), y2: round(n.y2), y0: round(n.y0), y3: round(n.y3) };
  }

  function fromPreset(preset) {
    if (preset.curve) return clone(preset.curve);           // custom presets
    if (preset.fn && preset.fn !== "linear") return { type: "fn", fn: preset.fn, flipH: false, flipV: false };
    return makeBezier(Object.assign({ y0: 0, y3: 1 }, preset.bezier));
  }

  function clone(c) { return JSON.parse(JSON.stringify(c)); }

  /** Returns y = f(x). Build once per curve, then call many times. */
  function evaluator(curve) {
    if (curve.type === "bezier") return B.createSolver(curve);
    const f = E.fn[curve.fn];
    if (!f) throw new Error("Unknown easing function: " + curve.fn);
    const h = !!curve.flipH, v = !!curve.flipV;
    return function (x) {
      x = x <= 0 ? 0 : x >= 1 ? 1 : x;
      const y = f(h ? 1 - x : x);
      return v ? 1 - y : y;
    };
  }

  // ---- Transformations (pure: always return a new curve) -------------------

  /** Mirror Horizontal: reflect across the vertical centre line, g(x) = f(1 − x). */
  function mirrorH(c) {
    if (c.type === "fn") return Object.assign(clone(c), { flipH: !c.flipH });
    return makeBezier({ x1: 1 - c.x2, y1: c.y2, x2: 1 - c.x1, y2: c.y1, y0: c.y3, y3: c.y0 });
  }

  /** Mirror Vertical: reflect across the horizontal centre line, g(x) = 1 − f(x). */
  function mirrorV(c) {
    if (c.type === "fn") return Object.assign(clone(c), { flipV: !c.flipV });
    return makeBezier({ x1: c.x1, y1: 1 - c.y1, x2: c.x2, y2: 1 - c.y2, y0: 1 - c.y0, y3: 1 - c.y3 });
  }

  /**
   * Reverse: run the easing backwards in time while keeping start→end direction,
   * g(x) = 1 − f(1 − x). An "ease in" becomes an "ease out".
   */
  function reverse(c) { return mirrorH(mirrorV(c)); }

  /**
   * Editable Bézier version of a curve, or null when no faithful Bézier exists
   * (Elastic, Bounce). Used when the user grabs a handle of an exact preset.
   */
  function toEditableBezier(c) {
    if (c.type === "bezier") return clone(c);
    const preset = E.PRESETS.find((p) => p.fn === c.fn && p.bezier);
    if (!preset) return null;
    let b = makeBezier(Object.assign({ y0: 0, y3: 1 }, preset.bezier));
    if (c.flipV) b = mirrorV(b);
    if (c.flipH) b = mirrorH(b);
    return b;
  }

  /** Min / max value reached by the curve (for overshoot-aware graph zoom). */
  function range(curve, samples) {
    const f = evaluator(curve);
    const n = samples || 200;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= n; i++) {
      const y = f(i / n);
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    return { min: lo, max: hi };
  }

  // ---- Validation & serialization ------------------------------------------

  const isNum = (v) => typeof v === "number" && isFinite(v);

  /** Returns a clean curve or throws a readable error. Never trusts input. */
  function validate(c) {
    if (!c || typeof c !== "object") throw new Error("Curve must be an object.");
    if (c.type === "bezier") {
      for (const k of ["x1", "y1", "x2", "y2"]) if (!isNum(c[k])) throw new Error("Invalid bezier value: " + k);
      if (c.x1 < 0 || c.x1 > 1 || c.x2 < 0 || c.x2 > 1) throw new Error("Bezier time handles must be within 0..1.");
      for (const k of ["y1", "y2"]) if (Math.abs(c[k]) > 10) throw new Error("Bezier value out of range: " + k);
      const y0 = c.y0 === undefined ? 0 : c.y0, y3 = c.y3 === undefined ? 1 : c.y3;
      if (!isNum(y0) || !isNum(y3)) throw new Error("Invalid bezier endpoints.");
      return makeBezier({ x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, y0, y3 });
    }
    if (c.type === "fn") {
      if (typeof c.fn !== "string" || !E.fn[c.fn]) throw new Error("Unknown easing function.");
      return { type: "fn", fn: c.fn, flipH: !!c.flipH, flipV: !!c.flipV };
    }
    throw new Error("Unknown curve type.");
  }

  function serialize(curve) { return JSON.stringify({ osmo: FORMAT_VERSION, curve: validate(curve) }); }

  function parse(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error("Not a valid OSMO curve (JSON)."); }
    if (!data || data.osmo === undefined) throw new Error("Not an OSMO curve.");
    if (data.osmo > FORMAT_VERSION) throw new Error("Curve was made by a newer OSMO version.");
    return validate(data.curve);
  }

  function equals(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  // ---- Undo / redo for the editor only (never touches Premiere history) ----

  function History(limit) {
    this.limit = limit || 100;
    this.past = [];
    this.future = [];
  }
  History.prototype.push = function (curve) {
    const last = this.past[this.past.length - 1];
    if (last && equals(last, curve)) return;
    this.past.push(clone(curve));
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
  };
  History.prototype.undo = function (current) {
    if (!this.past.length) return null;
    this.future.push(clone(current));
    return this.past.pop();
  };
  History.prototype.redo = function (current) {
    if (!this.future.length) return null;
    this.past.push(clone(current));
    return this.future.pop();
  };
  History.prototype.canUndo = function () { return this.past.length > 0; };
  History.prototype.canRedo = function () { return this.future.length > 0; };

  OSMO.curve = {
    DEFAULT_CURVE, FORMAT_VERSION,
    makeBezier, fromPreset, clone, evaluator, range,
    mirrorH, mirrorV, reverse, toEditableBezier,
    validate, serialize, parse, equals, History,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
