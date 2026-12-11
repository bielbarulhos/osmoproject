/*
 * OSMO PROJECT — Saved curves: the user's own curve library.
 * "+" saves the curve in the editor; click a thumbnail to load it; the pencil
 * enters edit mode, where marked curves are deleted together with the red trash.
 * Stored locally as mathematical definitions (JSON).
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const C = OSMO.curve, S = OSMO.storage;

  const KEY = "curves";
  const SIZE = 22;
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
    this.addSlot = opts.addSlot;       // right of the toolbar: "+" (trash in edit mode)
    this.editSlot = opts.editSlot;     // right of the presets: pencil (OK in edit mode)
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

  /**
   * Edit mode (pencil): thumbnails are marked instead of loaded; the red
   * trash deletes every marked curve at once. The pencil again (or deleting)
   * leaves edit mode. There is no other way to delete, so a stray click can
   * never remove a curve.
   */
  SavedCurves.prototype.setEditing = function (on) {
    this.editing = !!on;
    this.marked = {};
    this.render();
  };

  /**
   * Restore defaults: the default curves (Bounce, Speed Ramp and the classic
   * eases) come back in their original order, in front of the user's own
   * curves, which are all kept. Nothing is deleted.
   */
  SavedCurves.prototype.restoreDefaults = function () {
    const defaults = PRESETS.map((p) => ({ id: p.id, curve: C.validate(p.curve) }))
      .concat(SEED.map((b, i) => ({ id: "seed" + i, curve: C.makeBezier(b) })));
    const used = {};
    let added = 0;
    const front = defaults.map(function (d) {
      const have = this.items.find((i) => !used[i.id] && (i.id === d.id || C.equals(i.curve, d.curve)));
      if (have) { used[have.id] = true; return have; }
      added++;
      return d;
    }, this);
    this.items = front.concat(this.items.filter((i) => !used[i.id]));
    this.editing = false;
    this.marked = {};
    this._persist();
    this.render();
    return added;
  };

  SavedCurves.prototype.removeMarked = function () {
    const self = this, ids = Object.keys(this.marked || {}).filter((id) => self.marked[id]);
    if (!ids.length) return 0;
    this.items = this.items.filter((i) => ids.indexOf(i.id) < 0);
    if (ids.indexOf(this.current) >= 0) this.current = null;
    this._persist();
    this.editing = false;
    this.marked = {};
    this.render();
    return ids.length;
  };

  const ICON_PENCIL = '<path d="M10.5 2.5l3 3L6 13H3v-3z" fill="none" stroke="COL" stroke-width="1.5" stroke-linejoin="round"/>';
  const ICON_DONE = '<path d="M3 8.5l3.2 3.2L13 4.5" fill="none" stroke="COL" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
  const ICON_TRASH = '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9" fill="none" stroke="COL" stroke-width="1.5" stroke-linejoin="round"/>';
  function icon(path, color, size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 16 16">' + path.replace(/COL/g, color) + "</svg>";
  }

  SavedCurves.prototype.render = function () {
    const self = this;
    const k = this.scale || 1, isz = Math.max(8, Math.round(12 * k));   // box sizes come from OSMO.scale (main.js)
    const marked = this.marked || {};
    const count = Object.keys(marked).filter((id) => marked[id]).length;
    let html = "";
    this.items.forEach(function (it) {
      const sel = !self.editing && it.id === self.current, mk = self.editing && marked[it.id];
      html += '<div class="thumb' + (sel ? " selected" : "") + (mk ? " marked" : "") + (self.editing ? " editing" : "") + '" data-id="' + it.id + '">' +
        OSMO.thumbSVG(it.curve, sel ? self.accent : mk ? "#f2a7b0" : MUTED, Math.round(SIZE * k)) + "</div>";
    });
    this.container.innerHTML = html;
    if (this.addSlot) this.addSlot.innerHTML = this.editing
      ? '<div class="thumb tool trash' + (count ? "" : " off") + '" data-tool="trash" title="Delete selected curves">' + icon(ICON_TRASH, "#ffffff", isz) + "</div>"
      : '<div class="thumb add" data-tool="add" title="Save current curve"><span>+</span></div>';
    if (this.editSlot) this.editSlot.innerHTML = this.editing
      ? '<div class="thumb tool on" data-tool="edit" title="Done">' + icon(ICON_DONE, this.accent, isz) + "</div>"
      : '<div class="thumb tool" data-tool="edit" title="Edit presets (select to delete)">' + icon(ICON_PENCIL, MUTED, isz) + "</div>";
    Array.prototype.forEach.call(this.container.querySelectorAll("[data-id]"), function (n) {
      n.addEventListener("click", function () {
        const id = n.getAttribute("data-id");
        if (self.editing) { self.marked[id] = !self.marked[id]; self.render(); return; }
        const it = self.items.find((i) => i.id === id);
        if (it) self.onPick(C.clone(it.curve));
      });
    });
    [this.addSlot, this.editSlot].filter(Boolean).forEach(function (slot) { Array.prototype.forEach.call(slot.querySelectorAll("[data-tool]"), function (n) {
      n.addEventListener("click", function () {
        const t = n.getAttribute("data-tool");
        if (t === "add" && self.onAdd) self.onAdd();
        else if (t === "edit") self.setEditing(!self.editing);
        else if (t === "trash") { const n2 = self.removeMarked(); if (n2 && self.onDeleted) self.onDeleted(n2); }
      });
    }); });
  };

  OSMO.SavedCurves = SavedCurves;
})(typeof globalThis !== "undefined" ? globalThis : this);
