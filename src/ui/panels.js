/*
 * OSMO PROJECT — Settings overlay and the minimal Apply popover. Built on demand only.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  const THEMES = {
    blue: "#3b82f6", purple: "#8b5cf6", cyan: "#06b6d4",
    green: "#22c55e", yellow: "#facc15", orange: "#f97316", pink: "#ec4899",
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function closeHeader(title) {
    return '<h3><span class="spacer">' + esc(title) + '</span><span class="btn small" data-act="close">Close</span></h3>';
  }
  function check(on, act) {
    return '<span class="check' + (on ? " on" : "") + '" data-act="' + act + '"></span>';
  }
  function wire(el, handlers) {
    Array.prototype.forEach.call(el.querySelectorAll("[data-act]"), function (n) {
      n.addEventListener("click", function () { const h = handlers[n.getAttribute("data-act")]; if (h) h(n); });
    });
  }

  // ---------------- Settings ----------------
  function renderSettings(el, s, onChange, onClose, onRestore) {
    el.innerHTML =
      closeHeader("Settings") +
      "<h5>THEME</h5>" +
      '<div class="swatches">' + Object.keys(THEMES).map((k) =>
        '<span class="swatch' + (s.theme === k ? " selected" : "") + '" title="' + k + '" data-act="theme:' + k + '" style="background:' + THEMES[k] + '"></span>').join("") + "</div>" +
      "<h5>APPLY</h5>" +
      '<div class="line">' + check(s.autoApplySingle, "auto") + '<span class="grow">Apply directly when there is only one property</span></div>' +
      "<h5>PANEL</h5>" +
      '<div class="line">' + check(s.hidePresets, "hidePresets") + '<span class="grow">Hide presets (more room for the curve)</span></div>' +
      "<h5>ABOUT</h5>" +
      '<div class="note">OSMO PROJECT 1.0.2 · free & open source (MIT)</div>' +
      '<div class="line"><span class="btn small" data-act="reset">Restore defaults</span></div>';
    // Diagnostics first, so they are visible without scrolling.
    const debug = !!(OSMO.config && OSMO.config.debug);
    const lines = OSMO.keyframes ? OSMO.keyframes.log.filter((l) => !/^read /.test(l)) : [];
    if (debug) el.innerHTML = el.innerHTML.replace("<h5>THEME</h5>",
      (lines.length
        ? "<h5>LAST APPLY</h5>" + '<div class="log">' + esc(lines.slice(-12).join("\n")) + "</div>"
        : '<h5>LAST APPLY</h5><div class="note">Click APPLY once, then open Settings again.</div>') +
      "<h5>THEME</h5>");
    const h = {
      close: onClose,
      auto: () => onChange({ autoApplySingle: !s.autoApplySingle }),
      hidePresets: () => onChange({ hidePresets: !s.hidePresets }),
      reset: () => { onChange(Object.assign({}, OSMO.storage.DEFAULT_SETTINGS)); if (onRestore) onRestore(); },
    };
    Object.keys(THEMES).forEach((k) => { h["theme:" + k] = () => onChange({ theme: k }); });
    wire(el, h);
  }

  // ---------------- Apply ----------------
  /** Collects targets from an inspection and computes the frame-by-frame plan for each. */
  function collectTargets(insp, curve) {
    const targets = [];
    if (!insp || insp.status !== "ok") return targets;
    insp.clips.forEach(function (c, ci) {
      c.props.forEach(function (p, pi) {
        const t = {
          id: ci + ":" + pi, key: p.key, param: p.param, segment: p.segment,
          clip: c.name, label: p.name, component: p.component,
          ok: !!(p.segment && p.compatible), note: p.note, plan: null,
        };
        // A property whose value does not change across the segment has
        // nothing to ease: writing dozens of identical keyframes only adds risk.
        if (t.ok && JSON.stringify(p.segment.v0) === JSON.stringify(p.segment.v1)) {
          t.ok = false;
          t.note = "No change between these keyframes";
        }
        if (t.ok) {
          try {
            t.plan = OSMO.sampling.buildPlan({
              curve, startTicks: p.segment.startTicks, endTicks: p.segment.endTicks,
              ticksPerFrame: insp.ticksPerFrame, v0: p.segment.v0, v1: p.segment.v1,
              gridOffset: p.segment.gridOffset,
              frameStep: 2,   // KEY · skip · KEY: no keyframe glued to the original start (motion-blur jolt)
            });
          } catch (e) { t.ok = false; t.note = e.message; }
        }
        targets.push(t);
      });
    });
    return targets;
  }

  /** Minimal popover: the detected properties (checkboxes) and OK. Click outside cancels. */
  function renderApplyPopover(el, targets, multipleClips, onConfirm) {
    const ready = targets.filter((t) => t.ok);
    const chosen = {};
    ready.forEach((t) => { chosen[t.id] = true; });
    let html = "";
    targets.forEach(function (t) {
      const name = (multipleClips ? esc(t.clip) + " › " : "") + esc(t.label);
      html += '<div class="row' + (t.ok ? "" : " off") + '"' + (t.ok ? ' data-act="t:' + t.id + '"' : ' title="' + esc(t.note) + '"') + ">" +
        '<span class="check' + (t.ok ? " on" : "") + '"></span><span>' + name + "</span></div>";
    });
    html += '<div class="actions"><span class="btn small primary" data-act="ok">OK</span></div>';
    el.innerHTML = html;
    const h = { ok: () => onConfirm(ready.filter((t) => chosen[t.id])) };
    ready.forEach(function (t) {
      h["t:" + t.id] = function (row) {
        chosen[t.id] = !chosen[t.id];
        const box = row.querySelector(".check");
        if (chosen[t.id]) box.classList.add("on"); else box.classList.remove("on");
      };
    });
    wire(el, h);
  }

  OSMO.panels = { THEMES, esc, renderSettings, collectTargets, renderApplyPopover };
})(typeof globalThis !== "undefined" ? globalThis : this);
