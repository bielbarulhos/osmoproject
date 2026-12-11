/*
 * OSMO PROJECT — Saved curves: the user's own curve library.
 * "+" saves the curve in the editor; click a thumbnail to load it; the small ×
 * (on hover) removes it. Stored locally as mathematical definitions (JSON).
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const C = OSMO.curve, S = OSMO.storage;

  const KEY = "curves";
  const SIZE = 34;
  const MUTED = "#74747f";
  const SEED = [
    { x1: 0.42, y1: 0, x2: 0.58, y2: 1 },
    { x1: 0, y1: 0, x2: 0.2, y2: 1 },
    { x1: 0.8, y1: 0, x2: 1, y2: 1 },
    { x1: 0.7, y1: 0, x2: 0.1, y2: 1 },
  ];
  // Ready-made presets (added once, also for people who already have saved curves).
  const PRESETS = [
    { id: "preset-bounce", curve: { type: "fn", fn: "bounceSnap", flipH: false, flipV: false } },     // Bounce
    { id: "preset-ramp", curve: { type: "bezier", x1: 0.9, y1: 0, x2: 0.1, y2: 1, y0: 0, y3: 1 } },   // Speed ramp
  ];
  const PRESETS_VERSION = 1;

  function load() {
    const raw = S.get(KEY, null);
    let out = [];
    if (!Array.isArray(raw)) {
      out = SEED.map((b, i) => ({ id: "seed" + i, curve: C.makeBezier(b) }));
    } else {
      raw.forEach(function (item) {
        try { out.push({ id: String(item.id), curve: C.validate(item.curve) }); } catch (e) { /* skip invalid */ }
      });
    }
    if (S.get("presetsVersion", 0) < PRESETS_VERSION) {
      const fresh = [];
      PRESETS.forEach(function (p) {
        const curve = C.validate(p.curve);
        if (!out.some((i) => i.id === p.id || C.equals(i.curve, curve))) fresh.push({ id: p.id, curve });
      });
      out = fresh.concat(out);                       // presets first
      S.set(KEY, out.map((i) => ({ id: i.id, curve: i.curve })));
      S.set("presetsVersion", PRESETS_VERSION);      // deleting a preset later is respected
    }
    return out;
  }

  function SavedCurves(opts) {
    this.container = opts.container;
    this.onPick = opts.onPick;
    this.accent = "#3b82f6";
    this.items = load();
    this.current = null;
  }

  SavedCurves.prototype._persist = function () {
    S.set(KEY, this.items.map((i) => ({ id: i.id, curve: i.curve })));
  };

  SavedCurves.prototype.setColor = function (c) { this.accent = c; this.render(); };

  /** Uniform size factor (1 = normal), so the presets shrink together with the curve. */
  SavedCurves.prototype.setScale = function (k) {
    if (Math.abs((this.scale || 1) - k) < 0.01) return;
    this.scale = k;
    this.render();
  };

  /** Highlights the saved curve equal to the editor curve (if any). */
  SavedCurves.prototype.setCurrent = function (curve) {
    const prev = this.current;
    const match = this.items.find((i) => C.equals(i.curve, curve));
    this.current = match ? match.id : null;
    if (prev !== this.current) this.render();
  };

  SavedCurves.prototype.add = function (curve) {
    const clean = C.validate(curve);
    if (this.items.some((i) => C.equals(i.curve, clean))) return false;
    this.items.push({ id: "c" + Date.now().toString(36), curve: clean });
    this._persist();
    this.setCurrent(clean);
    this.render();
    return true;
  };

  /** Puts the built-in presets (Bounce, Speed Ramp) back if they were deleted. Own curves are kept. */
  SavedCurves.prototype.restorePresets = function () {
    const self = this, fresh = [];
    PRESETS.forEach(function (p) {
      const curve = C.validate(p.curve);
      if (!self.items.some((i) => i.id === p.id || C.equals(i.curve, curve))) fresh.push({ id: p.id, curve });
    });
    if (fresh.length) {
      this.items = fresh.concat(this.items);
      this._persist();
    }
    this.armed = null;
    this.render();
  };

  SavedCurves.prototype.remove = function (id) {
    this.items = this.items.filter((i) => i.id !== id);
    this._persist();
    if (this.current === id) this.current = null;
    this.render();
  };

  /**
   * Discreet two-step delete: × turns the thumbnail into "Delete?"; clicking it
   * again deletes. Anything else (another click, 3 s without action) keeps it.
   */
  SavedCurves.prototype._arm = function (id) {
    const self = this;
    clearTimeout(this._armTimer);
    this.armed = id;
    if (id) this._armTimer = setTimeout(function () { self.armed = null; self.render(); }, 3000);
    this.render();
  };

  SavedCurves.prototype.render = function () {
    const self = this;
    const k = this.scale || 1, box = Math.round(36 * k), m = Math.round(3 * k);
    const st = ' style="width:' + box + "px;height:" + box + "px;margin:0 " + m + "px " + 2 * m + "px " + m + 'px"';
    let html = "";
    this.items.forEach(function (it) {
      const sel = it.id === self.current;
      if (it.id === self.armed) {
        html += '<div class="thumb confirm" data-id="' + it.id + '"' + st + ' title="Click to delete this curve"><span>Delete?</span></div>';
        return;
      }
      html += '<div class="thumb' + (sel ? " selected" : "") + '" data-id="' + it.id + '"' + st + ">" +
        OSMO.thumbSVG(it.curve, sel ? self.accent : MUTED, Math.round(SIZE * k)) +
        '<div class="del" data-del="' + it.id + '" title="Remove">×</div></div>';
    });
    html += '<div class="thumb add" data-add="1"' + st + ' title="Save current curve"><span>+</span></div>';
    this.container.innerHTML = html;
    Array.prototype.forEach.call(this.container.querySelectorAll("[data-id]"), function (n) {
      n.addEventListener("click", function () {
        const id = n.getAttribute("data-id");
        if (self.armed === id) { clearTimeout(self._armTimer); self.armed = null; self.remove(id); return; }
        if (self.armed) { self._arm(null); return; }      // a click elsewhere cancels
        const it = self.items.find((i) => i.id === id);
        if (it) self.onPick(C.clone(it.curve));
      });
    });
    Array.prototype.forEach.call(this.container.querySelectorAll("[data-del]"), function (n) {
      n.addEventListener("click", function (e) { e.stopPropagation(); self._arm(n.getAttribute("data-del")); });
    });
    const add = this.container.querySelector("[data-add]");
    if (add) add.addEventListener("click", function () { if (self.onAdd) self.onAdd(); });
  };

  OSMO.SavedCurves = SavedCurves;
})(typeof globalThis !== "undefined" ? globalThis : this);
