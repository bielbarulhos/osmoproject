/*
 * OSMO PROJECT — Graph Editor (SVG).
 *
 * - Fixed view (like a real curve editor): the 0–100% square never rescales;
 *   there is a fixed margin around it for overshoot. Handles may be dragged
 *   beyond the visible area (the curve keeps following).
 * - SVG elements are created once; while dragging only the curve, the handle
 *   lines and the dragged knob are updated, synchronously on each mouse move
 *   (no extra frame of latency). Nothing runs while idle.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const C = OSMO.curve;

  const HIT = 16;
  const MARGIN = 0.2;                 // visible overshoot around the 0..1 square
  const COL = {
    bg: "#18181b", unit: "#1e1e22", grid: "#2e2e36", border: "#41414c",   // card = --surface
    end: "#f4f4f8", ghost: "#5d5d6b",
  };

  /** Mixes two #rrggbb colors (t = 0 → a, t = 1 → b). */
  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  const n1 = (v) => (Math.round(v * 10) / 10).toString();

  const SVG =
    '<svg class="graph-svg" width="10" height="10">' +
    '<rect data-k="unit" fill="' + COL.unit + '"/>' +
    '<path data-k="grid" fill="none" stroke="' + COL.grid + '" stroke-width="1"/>' +
    '<path data-k="border" fill="none" stroke="' + COL.border + '" stroke-width="1"/>' +
    '<path data-k="hlines" fill="none" stroke-width="2.6" stroke-linecap="round"/>' +
    '<path data-k="curve" fill="none" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle data-k="h1halo" r="0"/><circle data-k="h2halo" r="0"/>' +
    '<circle data-k="h1ring" r="10" fill="' + COL.bg + '"/><circle data-k="h2ring" r="10" fill="' + COL.bg + '"/>' +
    '<circle data-k="h1" r="7"/><circle data-k="h2" r="7"/>' +
    '<circle data-k="aring" r="10" fill="' + COL.bg + '"/><circle data-k="bring" r="10" fill="' + COL.bg + '"/>' +
    '<circle data-k="a" r="7" fill="' + COL.end + '"/><circle data-k="b" r="7" fill="' + COL.end + '"/>' +
    "</svg>";

  function GraphEditor(opts) {
    this.wrap = opts.wrap;
    this.wrap.innerHTML = SVG;
    this.svg = this.wrap.querySelector("svg");
    this.el = {};
    const self = this;
    Array.prototype.forEach.call(this.svg.querySelectorAll("[data-k]"), function (n) { self.el[n.getAttribute("data-k")] = n; });

    this.accent = "#3b82f6";
    this.curve = C.clone(C.DEFAULT_CURVE);
    this.fn = C.evaluator(this.curve);
    this.size = { w: 0, h: 0 };
    this.drag = null;
    this.hover = 0;
    this.cursor = "";
    this.onEditStart = opts.onEditStart || function () {};
    this.onEdit = opts.onEdit || function () {};
    this.onEditEnd = opts.onEditEnd || function () {};

    this._move = function (e) { self._mouseMove(e); };
    this._up = function (e) { self._mouseUp(e); };
    this.wrap.addEventListener("mousedown", function (e) { self._mouseDown(e); });
    this.wrap.addEventListener("mousemove", function (e) { if (!self.drag) self._setHover(self._hit(e)); });
    this.wrap.addEventListener("mouseleave", function () { if (!self.drag) self._setHover(0); });
  }

  GraphEditor.prototype.setCurve = function (curve) {
    this.curve = C.clone(curve);
    this.fn = C.evaluator(this.curve);
    this._renderDynamic();
  };
  GraphEditor.prototype.setAccent = function (color) {
    this.accent = color;
    this.el.curve.setAttribute("stroke", color);
    this._renderDynamic();
  };

  GraphEditor.prototype._handles = function () {
    if (this.curve.type === "bezier") return { def: this.curve, ghost: false };
    const b = C.toEditableBezier(this.curve);
    return b ? { def: b, ghost: true } : null;
  };

  GraphEditor.prototype.resize = function () {
    const w = Math.floor(this.wrap.clientWidth), h = Math.floor(this.wrap.clientHeight);
    if (!w || !h || (w === this.size.w && h === this.size.h)) return;
    this.size = { w, h };
    const u = Math.min(w, h) / (1 + 2 * MARGIN);
    this.geo = { u, x0: (w - u) / 2, y0: (h - u) / 2 };   // top-left of the 0..1 square
    // line widths and knobs follow the card size (the whole panel scales as one piece)
    const s = Math.max(0.55, Math.min(1.5, Math.min(w, h) / 220));
    this.sc = s;
    this.el.curve.setAttribute("stroke-width", n1(6.5 * s));
    this.el.hlines.setAttribute("stroke-width", n1(2.6 * s));
    this.el.aring.setAttribute("r", n1(10 * s)); this.el.bring.setAttribute("r", n1(10 * s));
    this.el.a.setAttribute("r", n1(7 * s)); this.el.b.setAttribute("r", n1(7 * s));
    this.svg.setAttribute("width", w);
    this.svg.setAttribute("height", h);
    this._renderStatic();
    this._renderDynamic();
  };

  GraphEditor.prototype._toPx = function (x, y) {
    const g = this.geo;
    return { x: g.x0 + x * g.u, y: g.y0 + (1 - y) * g.u };
  };
  GraphEditor.prototype._fromPx = function (px, py) {
    const g = this.geo;
    return { x: (px - g.x0) / g.u, y: 1 - (py - g.y0) / g.u };
  };

  function set(n, attrs) { for (const k in attrs) n.setAttribute(k, attrs[k]); }

  /** Grid and frame: drawn only on resize. */
  GraphEditor.prototype._renderStatic = function () {
    const g = this.geo, el = this.el;
    const x0 = n1(g.x0), y0 = n1(g.y0), x1 = n1(g.x0 + g.u), y1 = n1(g.y0 + g.u);
    set(el.unit, { x: x0, y: y0, width: n1(g.u), height: n1(g.u) });
    let d = "";
    for (let i = 1; i < 4; i++) {
      const gx = n1(Math.round(g.x0 + (g.u * i) / 4) + 0.5), gy = n1(Math.round(g.y0 + (g.u * i) / 4) + 0.5);
      d += "M" + gx + " " + y0 + "V" + y1 + "M" + x0 + " " + gy + "H" + x1;
    }
    el.grid.setAttribute("d", d);
    el.border.setAttribute("d", "M" + x0 + " " + y0 + "H" + x1 + "V" + y1 + "H" + x0 + "Z");
    el.curve.setAttribute("stroke", this.accent);
  };

  /** Curve, handle lines and knobs. */
  GraphEditor.prototype._renderDynamic = function () {
    if (!this.geo) return;
    const el = this.el, acc = this.accent, f = this.fn;
    const a = this._toPx(0, f(0)), b = this._toPx(1, f(1));
    const hd = this._handles();
    let d;
    if (this.curve.type === "bezier") {
      const c1 = this._toPx(this.curve.x1, this.curve.y1), c2 = this._toPx(this.curve.x2, this.curve.y2);
      d = "M" + n1(a.x) + " " + n1(a.y) + "C" + n1(c1.x) + " " + n1(c1.y) + " " + n1(c2.x) + " " + n1(c2.y) + " " + n1(b.x) + " " + n1(b.y);
    } else {
      d = "M" + n1(a.x) + " " + n1(a.y);
      for (let i = 1; i <= 120; i++) { const p = this._toPx(i / 120, f(i / 120)); d += "L" + n1(p.x) + " " + n1(p.y); }
    }
    el.curve.setAttribute("d", d);

    if (hd) {
      const c1 = this._toPx(hd.def.x1, hd.def.y1), c2 = this._toPx(hd.def.x2, hd.def.y2);
      const knob = hd.ghost ? COL.ghost : acc;
      set(el.hlines, {
        d: "M" + n1(a.x) + " " + n1(a.y) + "L" + n1(c1.x) + " " + n1(c1.y) + "M" + n1(b.x) + " " + n1(b.y) + "L" + n1(c2.x) + " " + n1(c2.y),
        stroke: hd.ghost ? "#3f3f4a" : mix(acc, COL.bg, 0.35),
      });
      this._knob(1, c1, knob);
      this._knob(2, c2, knob);
    } else {
      el.hlines.setAttribute("d", "M0 0");
      ["h1halo", "h2halo", "h1ring", "h2ring", "h1", "h2"].forEach((k) => el[k].setAttribute("r", 0));
    }
    set(el.aring, { cx: n1(a.x), cy: n1(a.y) }); set(el.a, { cx: n1(a.x), cy: n1(a.y) });
    set(el.bring, { cx: n1(b.x), cy: n1(b.y) }); set(el.b, { cx: n1(b.x), cy: n1(b.y) });
  };

  GraphEditor.prototype._knob = function (which, p, color) {
    const el = this.el, k = "h" + which;
    const active = this.hover === which || (this.drag && this.drag.which === which);
    const cx = n1(p.x), cy = n1(p.y);
    const s = this.sc || 1;
    set(el[k + "halo"], { cx, cy, r: active ? n1(17 * s) : 0, fill: mix(color, COL.bg, 0.7) });
    set(el[k + "ring"], { cx, cy, r: n1(10 * s) });
    set(el[k], { cx, cy, r: n1((active ? 8.5 : 7) * s), fill: color });
  };

  // ---- mouse interaction ----
  GraphEditor.prototype._local = function (e) {
    // While dragging, use the rect cached on mousedown: reading layout after
    // each SVG write would force a synchronous relayout on every mouse move.
    const bb = (this.drag && this.drag.bb) || this.wrap.getBoundingClientRect();
    return { x: e.clientX - bb.left, y: e.clientY - bb.top };
  };
  GraphEditor.prototype._hit = function (e) {
    const hd = this._handles();
    if (!hd || !this.geo) return 0;
    const m = this._local(e);
    const c1 = this._toPx(hd.def.x1, hd.def.y1), c2 = this._toPx(hd.def.x2, hd.def.y2);
    const d1 = Math.hypot(m.x - c1.x, m.y - c1.y), d2 = Math.hypot(m.x - c2.x, m.y - c2.y);
    if (Math.min(d1, d2) > Math.max(12, HIT * (this.sc || 1))) return 0;
    return d1 <= d2 ? 1 : 2;
  };
  GraphEditor.prototype._setHover = function (which) {
    if (which !== this.hover) { this.hover = which; this._renderDynamic(); }
    const cur = which ? "pointer" : "default";
    if (cur !== this.cursor) { this.cursor = cur; this.wrap.style.cursor = cur; }
  };
  GraphEditor.prototype._mouseDown = function (e) {
    const which = this._hit(e);
    if (!which) return;
    const hd = this._handles();
    this.onEditStart(C.clone(this.curve));
    if (hd.ghost) { this.curve = hd.def; this.fn = C.evaluator(this.curve); }
    this.drag = { which, bb: this.wrap.getBoundingClientRect() };
    document.addEventListener("mousemove", this._move);
    document.addEventListener("mouseup", this._up);
    e.preventDefault();
    this._renderDynamic();
  };
  GraphEditor.prototype._mouseMove = function (e) {
    if (!this.drag) return;
    const m = this._local(e);
    const p = this._fromPx(m.x, m.y);
    // Handles are free on all four sides: they may leave the square and the
    // card and follow the mouse as far as it goes. ±50 squares only guards
    // against absurd values. Time loops are resolved forward (see bezier.js).
    const x = Math.min(51, Math.max(-50, p.x));
    const y = Math.min(51, Math.max(-50, p.y));
    const c = this.curve;
    if (this.drag.which === 1 ? (x === c.x1 && y === c.y1) : (x === c.x2 && y === c.y2)) return;
    // Fast path: plain object, no solver; only 5 attributes change per move.
    const next = this.drag.which === 1
      ? { type: "bezier", x1: x, y1: y, x2: c.x2, y2: c.y2, y0: c.y0, y3: c.y3 }
      : { type: "bezier", x1: c.x1, y1: c.y1, x2: x, y2: y, y0: c.y0, y3: c.y3 };
    this.curve = next;
    this._schedule();
  };

  /**
   * Redraws at up to ~144 per second (one every FRAME_MS), independent of
   * requestAnimationFrame, which some hosts pace at 60 Hz. A move is drawn at
   * once if the last draw is old enough (no added latency); faster moves
   * (mice report up to 1000/s) only update the data and are drawn once when
   * the slot opens — drawing every event made the panel fall behind the cursor.
   */
  const FRAME_MS = 1000 / 144;
  const now = () => (root.performance && root.performance.now ? root.performance.now() : Date.now());
  GraphEditor.prototype._schedule = function () {
    const self = this;
    if (this._timer) { this._dirty = true; return; }
    const wait = FRAME_MS - (now() - (this._lastDraw || 0));
    if (wait <= 0) {
      this._lastDraw = now();
      this._dragFrame();
      return;
    }
    this._dirty = true;
    this._timer = setTimeout(function () {
      self._timer = null;
      if (self._dirty && self.drag) { self._dirty = false; self._lastDraw = now(); self._dragFrame(); }
    }, wait);
  };

  /** Minimal redraw while dragging: curve, handle lines and the dragged knob. */
  GraphEditor.prototype._dragFrame = function () {
    const c = this.curve, el = this.el, g = this.geo;
    const X = (v) => n1(g.x0 + v * g.u), Y = (v) => n1(g.y0 + (1 - v) * g.u);
    const ax = X(0), ay = Y(c.y0 == null ? 0 : c.y0), bx = X(1), by = Y(c.y3 == null ? 1 : c.y3);
    const p1x = X(c.x1), p1y = Y(c.y1), p2x = X(c.x2), p2y = Y(c.y2);
    el.curve.setAttribute("d", "M" + ax + " " + ay + "C" + p1x + " " + p1y + " " + p2x + " " + p2y + " " + bx + " " + by);
    el.hlines.setAttribute("d", "M" + ax + " " + ay + "L" + p1x + " " + p1y + "M" + bx + " " + by + "L" + p2x + " " + p2y);
    const k = "h" + this.drag.which, px = this.drag.which === 1 ? p1x : p2x, py = this.drag.which === 1 ? p1y : p2y;
    el[k + "halo"].setAttribute("cx", px); el[k + "halo"].setAttribute("cy", py);
    el[k + "ring"].setAttribute("cx", px); el[k + "ring"].setAttribute("cy", py);
    el[k].setAttribute("cx", px); el[k].setAttribute("cy", py);
  };
  GraphEditor.prototype._mouseUp = function () {
    document.removeEventListener("mousemove", this._move);
    document.removeEventListener("mouseup", this._up);
    if (!this.drag) return;
    this.drag = null;
    this.curve = C.makeBezier(this.curve);   // validated curve + solver only once, on release
    this.fn = C.evaluator(this.curve);
    this.onEdit(this.curve);
    this._renderDynamic();
    this.onEditEnd(C.clone(this.curve));
  };

  /** Static SVG markup of a curve thumbnail (saved curves). Same fixed view as the editor. */
  function thumbSVG(curve, color, size) {
    const u = size / (1 + 2 * MARGIN), o = (size - u) / 2;
    const f = C.evaluator(curve);
    let d = "";
    for (let i = 0; i <= 32; i++) {
      const y = Math.max(-MARGIN, Math.min(1 + MARGIN, f(i / 32)));
      d += (i ? "L" : "M") + n1(o + (i / 32) * u) + " " + n1(o + (1 - y) * u);
    }
    return '<svg width="' + size + '" height="' + size + '"><path d="' + d + '" fill="none" stroke="' + color +
      '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  OSMO.GraphEditor = GraphEditor;
  OSMO.thumbSVG = thumbSVG;
  OSMO.mixColor = mix;
})(typeof globalThis !== "undefined" ? globalThis : this);
