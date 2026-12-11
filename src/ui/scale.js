/*
 * OSMO PROJECT — uniform scaling and smooth scrolling.
 *
 * The whole panel (header, curve, buttons, presets, bottom bar, popups) is
 * designed at one base size and multiplied by a single factor k, so it grows
 * and shrinks as one piece. Sizes are written as inline styles from the table
 * below (no measuring, no dynamic stylesheets), and re-applied to content
 * that is rendered later (presets, apply popup, settings).
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  // [selector, { cssProperty: base px value | [top, right, bottom, left] }]
  // Order matters: later, more specific rules overwrite earlier ones.
  const RULES = [
    [".header", { height: 34, padding: [0, 8, 0, 12] }],
    [".logo", { marginRight: 8 }],
    [".brand", { fontSize: 12, letterSpacing: 2.4 }],
    [".brand b", { marginRight: 5 }],
    [".dot", { width: 6, height: 6, borderRadius: 3, marginRight: 8 }],
    [".icon-btn", { width: 26, height: 26, borderRadius: 6, margin: [0, 1, 0, 1] }],
    [".toolbar .icon-btn", { width: 20, height: 20, borderRadius: 5, margin: [0, 1, 0, 1] }],
    [".sep", { height: 11, margin: [0, 4, 0, 4] }],
    [".stage", { padding: [6, 12, 0, 12] }],
    [".graph-card", { borderRadius: 14 }],
    [".toolbar", { minHeight: 24, marginTop: 8, padding: [1, 3, 1, 3], borderRadius: 7 }],
    [".saved", { padding: [8, 12, 4, 12] }],
    [".thumb", { width: 26, height: 26, margin: [0, 2, 4, 2], borderRadius: 6 }],
    [".thumb.confirm", { fontSize: 7 }],
    [".thumb.add", { fontSize: 13 }],
    [".del", { width: 12, height: 12, borderRadius: 6, right: -4, top: -4, fontSize: 9 }],
    [".bottombar", { height: 46, padding: [0, 12, 0, 12] }],
    [".selinfo", { fontSize: 11, marginRight: 8 }],
    [".btn", { padding: [5, 12, 5, 12], borderRadius: 6, marginLeft: 6, fontSize: 12 }],
    [".btn.primary", { padding: [8, 20, 8, 20], fontSize: 12, letterSpacing: 2.4 }],
    [".btn.primary svg", { marginRight: 7 }],
    [".btn.small", { padding: [3, 10, 3, 10], fontSize: 11 }],
    [".popover", { right: 12, left: 12, bottom: 52, maxWidth: 320, borderRadius: 10, padding: [8, 10, 10, 10] }],
    [".popover .ptitle", { fontSize: 12, marginBottom: 6 }],
    [".popover .row", { fontSize: 12, padding: [4, 0, 4, 0] }],
    [".popover .row.clip", { paddingTop: 6 }],
    [".popover .row.prop", { paddingLeft: 20 }],
    [".popover .actions", { marginTop: 8 }],
    [".check", { width: 14, height: 14, borderRadius: 4, marginRight: 8 }],
    [".popover .row .check", { marginTop: 1 }],
    [".overlay", { top: 34, padding: [12, 14, 14, 14] }],
    [".overlay .ohead", { marginBottom: 4, minHeight: 24 }],
    [".overlay .otitle", { fontSize: 13 }],
    [".overlay .osec", { fontSize: 9, letterSpacing: 1.4, marginTop: 18, marginBottom: 8 }],
    [".overlay .line", { fontSize: 11, padding: [4, 0, 4, 0] }],
    [".overlay .line .check", { marginRight: 10 }],
    [".overlay .ltext", { fontSize: 11 }],
    [".overlay .orow", { marginTop: 2 }],
    [".overlay .orow .btn", { marginLeft: 0 }],
    [".overlay .note", { fontSize: 11, marginBottom: 10 }],
    [".swatches", { padding: [2, 0, 2, 0] }],
    [".swatch", { width: 18, height: 18, borderRadius: 9, marginRight: 9 }],
    [".tip", { fontSize: 11, padding: [5, 9, 5, 9], borderRadius: 6 }],
  ];
  // Fixed-size SVG icons: their width/height attributes are scaled too.
  const ICONS = ".header svg, .toolbar svg, .bottombar svg";

  const px = (v, k) => Math.round(v * k * 10) / 10 + "px";

  /** Applies scale factor k to every matching element inside `scope`. */
  function apply(scope, k) {
    if (!scope) return;
    RULES.forEach(function (r) {
      const sel = r[0], props = r[1];
      const nodes = scope.matches && scope.matches(sel) ? [scope] : [];
      Array.prototype.push.apply(nodes, scope.querySelectorAll(sel));
      nodes.forEach(function (n) {
        for (const p in props) {
          const v = props[p];
          n.style[p] = Array.isArray(v) ? v.map((x) => px(x, k)).join(" ") : px(v, k);
        }
      });
    });
    Array.prototype.forEach.call(scope.querySelectorAll(ICONS), function (s) {
      if (!s.getAttribute("data-w")) { s.setAttribute("data-w", s.getAttribute("width")); s.setAttribute("data-h", s.getAttribute("height")); }
      s.setAttribute("width", Math.round(Number(s.getAttribute("data-w")) * k * 10) / 10);
      s.setAttribute("height", Math.round(Number(s.getAttribute("data-h")) * k * 10) / 10);
    });
  }

  /**
   * Smooth wheel scrolling: the wheel sets a target and the position eases
   * towards it (~144 steps per second). If the host does not let us cancel the
   * native wheel scroll, we notice it and leave scrolling to the host.
   */
  function smoothScroll(el) {
    let target = 0, timer = null, native = false, last = 0;
    const FRAME = 1000 / 144;
    function step() {
      const cur = el.scrollTop, d = target - cur;
      if (Math.abs(d) < 0.5) { el.scrollTop = target; last = el.scrollTop; timer = null; return; }
      el.scrollTop = cur + d * 0.22;
      last = el.scrollTop;
      timer = setTimeout(step, FRAME);
    }
    el.addEventListener("wheel", function (e) {
      if (native) return;
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 0) return;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= el.clientHeight;
      if (!timer) { target = el.scrollTop; last = el.scrollTop; }
      const before = el.scrollTop;
      target = Math.max(0, Math.min(max, target + dy));
      e.preventDefault();
      // Did the host scroll anyway? Then it cannot be smoothed here: stop trying.
      setTimeout(function () {
        if (!native && el.scrollTop !== before && el.scrollTop !== last) {
          native = true; clearTimeout(timer); timer = null;
        }
      }, 0);
      if (!timer) timer = setTimeout(step, 0);
    }, { passive: false });
  }

  OSMO.scale = { apply, smoothScroll };
})(typeof globalThis !== "undefined" ? globalThis : this);
