/* OSMO PROJECT — automated tests for src/core. Open tests/run-tests.html in any browser. */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, msg: e && e.message ? e.message : String(e) }); }
  }
  function ok(cond, msg) { if (!cond) throw new Error(msg || "assertion failed"); }
  function near(a, b, eps, msg) {
    eps = eps === undefined ? 1e-6 : eps;
    if (!(Math.abs(a - b) <= eps)) throw new Error((msg || "") + " expected " + b + " got " + a + " (eps " + eps + ")");
  }
  function throws(fn, msg) { let t = false; try { fn(); } catch (e) { t = true; } ok(t, msg || "expected throw"); }

  const C = OSMO.curve, E = OSMO.easing, S = OSMO.sampling, B = OSMO.bezier;

  // ---------------- Bézier ----------------
  test("bezier: linear handles give y = x", () => {
    const f = B.createSolver({ x1: 0, y1: 0, x2: 1, y2: 1 });
    for (let i = 0; i <= 20; i++) near(f(i / 20), i / 20, 1e-6);
  });
  test("bezier: endpoints exact", () => {
    const f = B.createSolver({ x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
    ok(f(0) === 0 && f(1) === 1);
    ok(f(-1) === 0 && f(2) === 1, "clamps outside [0,1]");
  });
  test("bezier: ease-in-out is symmetric", () => {
    const f = B.createSolver({ x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
    for (let i = 1; i < 10; i++) near(f(i / 10) + f(1 - i / 10), 1, 1e-6);
    near(f(0.5), 0.5, 1e-6);
  });
  test("bezier: known CSS ease value", () => {
    // cubic-bezier(.25,.1,.25,1) at x=0.5 ≈ 0.8024033877399112
    near(B.createSolver({ x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 })(0.5), 0.8024034, 1e-5);
  });
  test("bezier: x(t) solve is accurate for steep curves", () => {
    const def = { x1: 0.9, y1: 0, x2: 0.1, y2: 1 };
    const f = B.createSolver(def);
    for (let i = 0; i <= 50; i++) {
      const p = B.pointAt(def, i / 50);
      near(f(p.x), p.y, 1e-5, "t=" + i / 50);
    }
  });
  test("bezier: handles are free on all sides (only absurd values bounded)", () => {
    const n = B.normalize({ x1: -0.5, y1: -0.6, x2: 1.4, y2: 1.7 });
    ok(n.x1 === -0.5 && n.x2 === 1.4, "x kept");
    ok(n.y1 === -0.6 && n.y2 === 1.7, "y kept");
    const far = B.normalize({ x1: -999, y1: 999, x2: 2, y2: 1 });
    ok(far.x1 === -50 && far.y1 === 51, "absurd values bounded");
  });
  test("bezier: handles outside the square still give a valid forward-in-time curve", () => {
    for (const def of [{ x1: -0.8, y1: 0.5, x2: 1.9, y2: 0.4 }, { x1: 2.5, y1: 1.2, x2: -1.5, y2: -0.3 }, { x1: 1.6, y1: 0, x2: 0.2, y2: 1 }]) {
      const f = B.createSolver(def);
      near(f(0), 0, 1e-9, "start"); near(f(1), 1, 1e-9, "end");
      for (let i = 0; i <= 200; i++) { const v = f(i / 200); ok(isFinite(v), "finite at " + i / 200); }
    }
    // inside the square nothing changed: still the exact CSS ease value
    near(B.createSolver({ x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 })(0.5), 0.8024033877399112, 1e-4, "css ease");
  });
  test("bezier: NaN input replaced by defaults", () => {
    const n = B.normalize({ x1: NaN, y1: Infinity, x2: "a", y2: 1 });
    ok(isFinite(n.x1) && isFinite(n.y1) && isFinite(n.x2));
  });
  test("bezier: monotonic in time (no backwards x)", () => {
    const def = { x1: 1, y1: 0, x2: 0, y2: 1 };
    let prev = -1;
    for (let i = 0; i <= 100; i++) { const p = B.pointAt(def, i / 100); ok(p.x >= prev - 1e-12); prev = p.x; }
  });

  // ---------------- Easing functions ----------------
  test("easing: every function has f(0)=0 and f(1)=1", () => {
    for (const k of Object.keys(E.fn)) { near(E.fn[k](0), 0, 1e-9, k + "(0)"); near(E.fn[k](1), 1, 1e-9, k + "(1)"); }
  });
  test("easing: every function is finite on [0,1]", () => {
    for (const k of Object.keys(E.fn)) for (let i = 0; i <= 100; i++) ok(isFinite(E.fn[k](i / 100)), k);
  });
  test("easing: In/Out pairs satisfy out(x) = 1 − in(1 − x)", () => {
    const fams = ["quad", "cubic", "quart", "quint", "sine", "expo", "circ", "back", "elastic", "bounce"];
    for (const f of fams) for (let i = 0; i <= 20; i++) {
      const x = i / 20;
      near(E.fn[f + "Out"](x), 1 - E.fn[f + "In"](1 - x), 1e-9, f);
    }
  });
  test("easing: InOut hits 0.5 at the middle", () => {
    for (const f of ["quad", "cubic", "quart", "quint", "sine", "expo", "circ", "back", "elastic", "bounce"]) {
      near(E.fn[f + "InOut"](0.5), 0.5, 1e-9, f);
    }
  });
  test("easing: polynomial values", () => {
    near(E.fn.quadIn(0.5), 0.25); near(E.fn.cubicIn(0.5), 0.125); near(E.fn.quartIn(0.5), 0.0625); near(E.fn.quintIn(0.5), 0.03125);
  });
  test("easing: back overshoots below 0 on In", () => {
    let min = 0; for (let i = 0; i <= 100; i++) min = Math.min(min, E.fn.backIn(i / 100));
    near(min, -0.1, 0.01);
  });
  test("easing: elastic out overshoots above 1", () => {
    let max = 0; for (let i = 0; i <= 200; i++) max = Math.max(max, E.fn.elasticOut(i / 200));
    ok(max > 1.03, "max " + max);
  });
  test("easing: bounce stays within [0,1]", () => {
    for (let i = 0; i <= 200; i++) { const y = E.fn.bounceOut(i / 200); ok(y >= -1e-9 && y <= 1 + 1e-9); }
  });
  test("easing: bezier approximations stay close to exact functions", () => {
    for (const p of E.PRESETS) {
      if (!p.fn || !p.bezier || p.fn === "linear") continue;
      const f = E.fn[p.fn], g = B.createSolver(p.bezier);
      let err = 0; for (let i = 0; i <= 100; i++) err = Math.max(err, Math.abs(f(i / 100) - g(i / 100)));
      // Approximation only drives the visible handles; it must still look right.
      ok(err < 0.12, p.id + " approx error " + err.toFixed(3));
    }
  });
  test("presets: unique ids and valid categories", () => {
    const ids = new Set();
    for (const p of E.PRESETS) {
      ok(!ids.has(p.id), "dup " + p.id); ids.add(p.id);
      ok(E.CATEGORIES.indexOf(p.category) >= 0, p.id);
      ok(p.fn || p.bezier, p.id + " has no math");
      C.validate(C.fromPreset(p));
    }
  });

  // ---------------- Transformations ----------------
  const ease = C.makeBezier({ x1: 0.42, y1: 0, x2: 1, y2: 1 }); // ease-in
  function sameCurve(a, b, eps) { const fa = C.evaluator(a), fb = C.evaluator(b); for (let i = 0; i <= 40; i++) near(fa(i / 40), fb(i / 40), eps || 1e-5); }

  test("reverse: ease-in becomes ease-out, g(x)=1−f(1−x)", () => {
    const r = C.reverse(ease), f = C.evaluator(ease), g = C.evaluator(r);
    for (let i = 0; i <= 20; i++) near(g(i / 20), 1 - f(1 - i / 20), 1e-5);
    near(r.x1, 0); near(r.y1, 0); near(r.x2, 0.58); near(r.y2, 1);
  });
  test("reverse twice is identity (bezier and fn)", () => {
    ok(C.equals(C.reverse(C.reverse(ease)), ease));
    const b = { type: "fn", fn: "bounceOut", flipH: false, flipV: false };
    ok(C.equals(C.reverse(C.reverse(b)), b));
  });
  test("reverse of bounceOut equals bounceIn", () => {
    sameCurve(C.reverse({ type: "fn", fn: "bounceOut", flipH: false, flipV: false }), { type: "fn", fn: "bounceIn", flipH: false, flipV: false }, 1e-9);
  });
  test("mirrorH: g(x) = f(1 − x), endpoints swap", () => {
    const m = C.mirrorH(ease), f = C.evaluator(ease), g = C.evaluator(m);
    for (let i = 0; i <= 20; i++) near(g(i / 20), f(1 - i / 20), 1e-5);
    ok(m.y0 === 1 && m.y3 === 0);
  });
  test("mirrorV: g(x) = 1 − f(x)", () => {
    const m = C.mirrorV(ease), f = C.evaluator(ease), g = C.evaluator(m);
    for (let i = 0; i <= 20; i++) near(g(i / 20), 1 - f(i / 20), 1e-6);
  });
  test("mirrorH ∘ mirrorV == reverse (fn curves)", () => {
    const c = { type: "fn", fn: "elasticOut", flipH: false, flipV: false };
    sameCurve(C.mirrorV(C.mirrorH(c)), C.reverse(c), 1e-9);
  });
  test("toEditableBezier keeps flips and refuses elastic", () => {
    const c = C.reverse({ type: "fn", fn: "quadIn", flipH: false, flipV: false });
    const b = C.toEditableBezier(c);
    sameCurve(b, C.reverse(C.makeBezier({ x1: 0.11, y1: 0, x2: 0.5, y2: 0 })), 1e-6);
    ok(C.toEditableBezier({ type: "fn", fn: "elasticIn" }) === null);
  });

  // ---------------- Serialization / copy-paste ----------------
  test("serialize → parse round trip", () => {
    const c = C.makeBezier({ x1: 0.1, y1: -0.3, x2: 0.8, y2: 1.4 });
    ok(C.equals(C.parse(C.serialize(c)), c));
    const fnc = { type: "fn", fn: "backOut", flipH: true, flipV: false };
    ok(C.equals(C.parse(C.serialize(fnc)), fnc));
  });
  test("parse rejects invalid data", () => {
    throws(() => C.parse("nope"));
    throws(() => C.parse("{}"));
    throws(() => C.parse(JSON.stringify({ osmo: 1, curve: { type: "bezier", x1: 2, y1: 0, x2: 0.5, y2: 1 } })));
    throws(() => C.parse(JSON.stringify({ osmo: 1, curve: { type: "fn", fn: "evil" } })));
    throws(() => C.parse(JSON.stringify({ osmo: 99, curve: C.DEFAULT_CURVE })));
    throws(() => C.parse(JSON.stringify({ osmo: 1, curve: { type: "bezier", x1: 0.2, y1: 1e9, x2: 0.5, y2: 1 } })));
  });

  // ---------------- History ----------------
  test("history: undo / redo", () => {
    const h = new C.History();
    const a = C.makeBezier({ x1: 0, y1: 0, x2: 1, y2: 1 }), b = C.makeBezier({ x1: 0.5, y1: 0, x2: 0.5, y2: 1 }), c = C.DEFAULT_CURVE;
    h.push(a); h.push(b);
    let cur = c;
    cur = h.undo(cur); ok(C.equals(cur, b));
    cur = h.undo(cur); ok(C.equals(cur, a));
    ok(h.undo(cur) === null);
    cur = h.redo(cur); ok(C.equals(cur, b));
    cur = h.redo(cur); ok(C.equals(cur, c));
    ok(!h.canRedo());
  });
  test("history: push clears redo and dedups", () => {
    const h = new C.History();
    h.push(C.DEFAULT_CURVE); h.push(C.DEFAULT_CURVE);
    ok(h.past.length === 1);
    h.undo(C.DEFAULT_CURVE); ok(h.canRedo()); h.push(ease); ok(!h.canRedo());
  });

  // ---------------- Sampling ----------------
  const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94];
  test("ticksPerFrame: exact Premiere values", () => {
    ok(S.ticksPerFrameFor(24) === 10584000000);
    ok(S.ticksPerFrameFor(25) === 10160640000);
    ok(S.ticksPerFrameFor(23.976) === 10594584000);
    ok(S.ticksPerFrameFor(29.97) === 8475667200);
    ok(S.ticksPerFrameFor(59.94) === 4237833600);
  });
  test("sampling: start/end values and times preserved at all frame rates", () => {
    for (const fps of RATES) for (const sec of [0.25, 1, 2.5, 10]) {
      const tpf = S.ticksPerFrameFor(fps);
      const start = 5 * tpf, end = start + Math.round(sec * S.TICKS_PER_SECOND);
      const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: start, endTicks: end, ticksPerFrame: tpf, v0: 10, v1: 110 });
      const pts = plan.points;
      ok(pts[0].ticks === start && pts[pts.length - 1].ticks === end, fps + "fps");
      ok(pts[0].value === 10 && pts[pts.length - 1].value === 110, "values");
      for (let i = 1; i < pts.length; i++) ok(pts[i].ticks > pts[i - 1].ticks, "strictly increasing time");
      for (const p of pts) ok(Number.isInteger(p.ticks), "integer ticks");
    }
  });
  test("sampling: every-frame mode puts a keyframe on every frame", () => {
    for (const fps of RATES) {
      const tpf = S.ticksPerFrameFor(fps);
      const plan = S.buildPlan({ curve: { type: "fn", fn: "elasticOut" }, startTicks: 0, endTicks: 48 * tpf, ticksPerFrame: tpf, v0: 0, v1: 1 });
      ok(plan.points.length === 49, fps + "fps got " + plan.points.length);
      for (const p of plan.points) ok(p.ticks % tpf === 0, fps + "fps tick " + p.ticks);
    }
  });
  test("sampling: grid offset aligns keyframes to sequence frames", () => {
    const tpf = S.ticksPerFrameFor(25), off = 1234567;
    const start = 3 * tpf + 500, end = start + 20 * tpf;      // segment not on the grid
    const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: start, endTicks: end, ticksPerFrame: tpf, v0: 0, v1: 1, gridOffset: off });
    const inner = plan.points.slice(1, -1);
    ok(inner.length >= 19, "count " + inner.length);
    for (const p of inner) ok((((p.ticks - off) % tpf) + tpf) % tpf === 0, "off-grid " + p.ticks);
    // value matches the curve at the exact time of that frame
    const f = C.evaluator(C.DEFAULT_CURVE);
    for (const p of inner) near(p.progress, f((p.ticks - start) / (end - start)), 1e-12);
  });
  test("sampling: every value equals the curve at that frame's exact time", () => {
    for (const p of E.PRESETS) {
      const tpf = S.ticksPerFrameFor(29.97), start = 777, end = 777 + 45 * tpf + 1234;
      const plan = S.buildPlan({ curve: C.fromPreset(p), startTicks: start, endTicks: end, ticksPerFrame: tpf, v0: 10, v1: 110 });
      const f = C.evaluator(C.fromPreset(p));
      for (const pt of plan.points.slice(1, -1)) near(pt.value, 10 + 100 * f((pt.ticks - start) / (end - start)), 1e-9, p.id);
    }
  });
  test("sampling: first keyframe after start is at most one frame later (no gap)", () => {
    const tpf = S.ticksPerFrameFor(30);
    for (const off of [0, 1, tpf / 2, tpf - 1]) {
      const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 1000, endTicks: 1000 + 30 * tpf, ticksPerFrame: tpf, v0: 0, v1: 1, gridOffset: off });
      ok(plan.points[1].ticks - plan.points[0].ticks <= tpf, "gap at offset " + off);
      // a frame closer than 0.1% of a frame to the end keyframe is merged into it
      ok(plan.points[plan.points.length - 1].ticks - plan.points[plan.points.length - 2].ticks <= tpf * 1.001 + 1, "end gap");
    }
  });
  test("bounceSnap preset: fast start, one strong overshoot, small dip, exact ends", () => {
    const f = E.fn.bounceSnap;
    ok(f(0) === 0 && f(1) === 1, "ends");
    let hi = -Infinity, hiX = 0;
    for (let i = 0; i <= 1000; i++) { const v = f(i / 1000); if (v > hi) { hi = v; hiX = i / 1000; } }
    ok(hi > 1.15 && hi < 1.21, "overshoot " + hi);
    ok(hiX > 0.2 && hiX < 0.35, "peak at " + hiX);
    ok(f(0.57) < 0.99, "dip back " + f(0.57));
    ok(f(0.05) > 0.2, "fast start " + f(0.05));
  });
  test("sampling: frameStep 2 keeps one free frame after the start and between keys", () => {
    for (const fps of RATES) {
      const tpf = S.ticksPerFrameFor(fps);
      const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: 20 * tpf, ticksPerFrame: tpf, v0: 0, v1: 1, frameStep: 2 });
      const t = plan.points.map((p) => p.ticks / tpf);
      ok(JSON.stringify(t) === JSON.stringify([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]), fps + "fps " + JSON.stringify(t));
      const odd = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: 9 * tpf, ticksPerFrame: tpf, v0: 0, v1: 1, frameStep: 2 });
      ok(JSON.stringify(odd.points.map((p) => p.ticks / tpf)) === "[0,2,4,6,8,9]", fps + "fps odd");
    }
  });
  test("baked-run detection: dense keyframes form one segment", () => {
    const X = OSMO.selection.expandBaked, tpf = 100;
    const times = [0, 1000, 1100, 1200, 1300, 1400, 3000];
    const r = X(times, 2, tpf);
    ok(r.lo === 1 && r.hi === 5, JSON.stringify(r));
    const plain = X([0, 1000, 5000], 0, tpf);
    ok(plain.lo === 0 && plain.hi === 1);
    const two = X([0, 100, 5000], 0, tpf);         // a lone 1-frame segment stays as is
    ok(two.lo === 0 && two.hi === 1);
  });
  test("sampling: refuses absurdly long segments", () => {
    const tpf = S.ticksPerFrameFor(60);
    throws(() => S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: 5000 * tpf, ticksPerFrame: tpf, v0: 0, v1: 1 }));
  });
  test("sampling: overshoot preserved in values (Back Out)", () => {
    const tpf = S.ticksPerFrameFor(30);
    const plan = S.buildPlan({ curve: { type: "fn", fn: "backOut" }, startTicks: 0, endTicks: 30 * tpf, ticksPerFrame: tpf, v0: 0, v1: 100 });
    ok(Math.max.apply(null, plan.points.map((p) => p.value)) > 105);
  });
  test("sampling: 2D values (Position) interpolate per axis", () => {
    const tpf = S.ticksPerFrameFor(24);
    const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: 24 * tpf, ticksPerFrame: tpf, v0: [0, 100], v1: [200, 300] });
    for (const p of plan.points) { ok(Array.isArray(p.value)); near(p.value[1] - p.value[0], 100, 1e-6); }
  });
  test("sampling: very short segment (1 frame) keeps just the endpoints", () => {
    const tpf = S.ticksPerFrameFor(24);
    const plan = S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: tpf, ticksPerFrame: tpf, v0: 0, v1: 1 });
    ok(plan.points.length === 2);
  });
  test("sampling: rejects invalid segments", () => {
    throws(() => S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 10, endTicks: 10, ticksPerFrame: 1, v0: 0, v1: 1 }));
    throws(() => S.buildPlan({ curve: C.DEFAULT_CURVE, startTicks: 0, endTicks: 10, ticksPerFrame: 0, v0: 0, v1: 1 }));
    throws(() => S.interpolate("a", "b", 0.5));
  });

  // ---------------- Re-apply registry (keyframe-manager) ----------------
  const K = OSMO.keyframes;
  test("registry: recognizes OSMO's own keyframes in a segment", () => {
    K.rememberApplied("k1", 100, 500, [200, 300, 400]);
    const r = K.findApplied("k1", [0, 100, 200, 300, 400, 500, 900], 250);
    ok(r && r.startTicks === 100 && r.endTicks === 500);
  });
  test("registry: ignores segment if user changed keyframes (e.g. after Undo)", () => {
    K.rememberApplied("k2", 100, 500, [200, 300, 400]);
    ok(K.findApplied("k2", [0, 100, 500, 900], 250) === null, "undone");
    ok(K.findApplied("k2", [0, 100, 200, 350, 400, 500], 250) === null, "moved");
    ok(K.findApplied("k2", [0, 100, 200, 300, 400, 450, 500], 250) === null, "extra");
    ok(K.findApplied("k2", [0, 100, 200, 300, 400, 500], 600) === null, "playhead outside");
    ok(K.findApplied("other", [0, 100, 200, 300, 400, 500], 250) === null, "other key");
  });

  root.OSMO_TEST_RESULTS = results;
})(typeof globalThis !== "undefined" ? globalThis : this);
