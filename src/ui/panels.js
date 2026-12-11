/*
 * OSMO PROJECT — Apply confirmation popover and the developer-only diagnostics overlay.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  // Overlay building blocks: only divs with explicit flex rows (in Premiere,
  // headings and inline spans did not lay out as rows).
  function closeHeader(title) {
    return '<div class="ohead"><div class="otitle">' + esc(title) + '</div><div class="btn small" data-act="close">Close</div></div>';
  }
  function sec(title) { return '<div class="osec">' + esc(title) + "</div>"; }
  function wire(el, handlers) {
    Array.prototype.forEach.call(el.querySelectorAll("[data-act]"), function (n) {
      n.addEventListener("click", function () { const h = handlers[n.getAttribute("data-act")]; if (h) h(n); });
    });
  }

  // ---------------- Diagnostics (developer builds only) ----------------
  /** LAST APPLY log: what the last Apply wrote. Shown only when config.debug is on. */
  function renderDiagnostics(el, onClose) {
    const lines = OSMO.keyframes ? OSMO.keyframes.log.filter((l) => !/^read /.test(l)) : [];
    el.innerHTML = closeHeader("Diagnostics") + sec("LAST APPLY") +
      (lines.length
        ? '<div class="log">' + esc(lines.slice(-12).join("\n")) + "</div>"
        : '<div class="note">Click APPLY once, then open this again.</div>');
    wire(el, { close: onClose });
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
  /**
   * Confirmation when the playhead sits inside a segment on more than one
   * property or clip: clips (layers) with their properties nested below,
   * e.g. "Adjustment Layer › Scale (Motion)". A clip's box toggles all its
   * properties. Properties that cannot be eased are listed greyed out, with
   * the reason on hover.
   */
  function renderApplyPopover(el, targets, multipleClips, onConfirm, onCancel) {
    const ready = targets.filter((t) => t.ok);
    const chosen = {};
    ready.forEach((t) => { chosen[t.id] = true; });
    const groups = [];
    targets.forEach(function (t) {
      let g = groups.find((x) => x.clip === t.clip);
      if (!g) { g = { clip: t.clip, items: [] }; groups.push(g); }
      g.items.push(t);
    });
    const label = (t) => esc(t.label) + (t.component && t.component !== t.label ? ' <span class="dim">(' + esc(t.component) + ")</span>" : "");
    let html = '<div class="ptitle">Apply curve to ' + ready.length + (ready.length === 1 ? " property" : " properties") + "?</div>" +
      '<div class="plist">';
    groups.forEach(function (g, gi) {
      const okItems = g.items.filter((t) => t.ok);
      html += '<div class="row clip' + (okItems.length ? "" : " off") + '"' + (okItems.length ? ' data-act="g:' + gi + '"' : "") + ">" +
        '<span class="check' + (okItems.length ? " on" : "") + '" data-g="' + gi + '"></span><span class="grow">' + esc(g.clip) + "</span></div>";
      g.items.forEach(function (t) {
        html += '<div class="row prop' + (t.ok ? "" : " off") + '"' + (t.ok ? ' data-act="t:' + t.id + '"' : ' title="' + esc(t.note) + '"') + ">" +
          '<span class="check' + (t.ok ? " on" : "") + '" data-t="' + t.id + '"></span><span class="grow">' + label(t) + "</span></div>";
      });
    });
    html += "</div>" +
      '<div class="actions"><span class="btn small" data-act="cancel">Cancel</span><span class="btn small primary" data-act="ok">OK</span></div>';
    el.innerHTML = html;

    const paint = function () {
      ready.forEach(function (t) {
        const b = el.querySelector('[data-t="' + t.id + '"]');
        if (b) { if (chosen[t.id]) b.classList.add("on"); else b.classList.remove("on"); }
      });
      groups.forEach(function (g, gi) {
        const okItems = g.items.filter((t) => t.ok), b = el.querySelector('[data-g="' + gi + '"]');
        if (!b || !okItems.length) return;
        const n = okItems.filter((t) => chosen[t.id]).length;
        b.classList.remove("on", "part");
        if (n === okItems.length) b.classList.add("on"); else if (n) b.classList.add("part");
      });
      const okBtn = el.querySelector('[data-act="ok"]');
      if (okBtn) { if (ready.some((t) => chosen[t.id])) okBtn.classList.remove("disabled"); else okBtn.classList.add("disabled"); }
    };
    const h = {
      ok: () => { const sel = ready.filter((t) => chosen[t.id]); if (sel.length) onConfirm(sel); },
      cancel: () => { if (onCancel) onCancel(); },
    };
    groups.forEach(function (g, gi) {
      const okItems = g.items.filter((t) => t.ok);
      h["g:" + gi] = function () {
        const all = okItems.every((t) => chosen[t.id]);
        okItems.forEach((t) => { chosen[t.id] = !all; });
        paint();
      };
    });
    ready.forEach(function (t) { h["t:" + t.id] = function () { chosen[t.id] = !chosen[t.id]; paint(); }; });
    wire(el, h);
    paint();
  }

  OSMO.panels = { esc, renderDiagnostics, collectTargets, renderApplyPopover };
})(typeof globalThis !== "undefined" ? globalThis : this);
