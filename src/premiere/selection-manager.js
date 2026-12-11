/*
 * OSMO PROJECT — reads the current selection (READ-ONLY, Phase 1).
 *
 * The Premiere API exposes selected CLIPS, not selected keyframes or
 * properties. So OSMO lists every animated property of the selected clips and
 * picks the keyframe segment under the playhead for each one.
 */
(function (root) {
  "use strict";
  const OSMO = root.OSMO;

  const PRIORITY_COMPONENTS = { "AE.ADBE Motion": true, "AE.ADBE Opacity": true };

  /**
   * Effect name as Effect Controls shows it, e.g. "Transform (My Preset)".
   * Component.getInstanceName() is in Adobe's official premierepro-types but
   * may be missing in older Premiere builds: then the plain display name.
   */
  async function effectLabel(comp) {
    const display = await comp.getDisplayName();
    if (typeof comp.getInstanceName !== "function") return display;
    let inst = "";
    try { inst = String((await comp.getInstanceName()) || "").trim(); } catch (e) { inst = ""; }
    if (!inst || inst === display) return display;
    if (display && inst.indexOf(display) === 0) return inst;     // already "Transform (Preset)"
    return display ? display + " (" + inst + ")" : inst;
  }

  function ticksOf(tickTime) {
    if (!tickTime) return NaN;
    if (typeof tickTime.ticksNumber === "number") return tickTime.ticksNumber;
    return Number(tickTime.ticks);
  }

  function isCompatibleValue(v) {
    if (typeof v === "number" && isFinite(v)) return true;
    return Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && isFinite(n));
  }

  /** Normalizes number / {value} / PointF {x,y} / [x,y] into a number or [x, y]. */
  function norm(r) {
    if (r && typeof r === "object" && !Array.isArray(r) && "value" in r) r = r.value;
    if (r && typeof r === "object" && !Array.isArray(r) && typeof r.x === "number" && typeof r.y === "number") return [r.x, r.y];
    return r;
  }
  async function valueAtTime(param, tickTime) {
    try { return norm(await param.getValueAtTime(tickTime)); } catch (e) { return undefined; }
  }
  /**
   * Value stored IN the keyframe at that time. Preferred over getValueAtTime,
   * whose time base is not documented (a wrong time base reads another
   * moment of the animation — e.g. 0 before the clip — and the curve would
   * start from that wrong value: the first-frame jump).
   */
  async function readValue(param, tickTime, label) {
    let kfv;
    try {
      const kf = param.getKeyframePtr(tickTime);
      if (kf) kfv = norm(await kf.value);
    } catch (e) { kfv = undefined; }
    const atv = await valueAtTime(param, tickTime);
    const kfOk = isCompatibleValue(kfv), atOk = isCompatibleValue(atv);
    if (OSMO.keyframes && OSMO.keyframes.diag) {
      OSMO.keyframes.diag("read " + (label || "") + " kf=" + JSON.stringify(kfOk ? kfv : String(kfv)) + " at=" + JSON.stringify(atOk ? atv : String(atv)));
    }
    return kfOk ? { v: kfv, src: "kf" } : { v: atv, src: "time" };
  }

  /** Index i such that times[i] <= t < times[i+1], or -1. */
  function findSegment(times, t) {
    for (let i = 0; i < times.length - 1; i++) if (times[i] <= t && t < times[i + 1]) return i;
    return -1;
  }

  async function inspectParam(param, timeCandidates, key) {
    const tickTimes = param.getKeyframeListAsTickTimes() || [];
    const times = tickTimes.map(ticksOf);
    const info = { keyframes: times.length, segment: null, compatible: false, note: "" };
    if (times.length < 2) { info.note = "Needs at least 2 keyframes"; return info; }

    // A segment OSMO already curved earlier counts as ONE segment again, so
    // re-applying replaces OSMO's own keyframes instead of nesting curves.
    for (const c of timeCandidates) {
      const prev = OSMO.keyframes && OSMO.keyframes.findApplied(key, times, c.ticks);
      if (prev) {
        const si = times.indexOf(prev.startTicks), ei = times.indexOf(prev.endTicks);
        const r0 = await readValue(param, tickTimes[si], "start"), r1 = await readValue(param, tickTimes[ei], "end");
        const v0 = r0.v, v1 = r1.v;
        info.compatible = isCompatibleValue(v0) && isCompatibleValue(v1);
        info.segment = {
          index: si, startTicks: prev.startTicks, endTicks: prev.endTicks, v0, v1, timeSpace: c.space, gridOffset: c.gridOffset,
          isLast: ei === times.length - 1, replaceTicks: prev.created.slice(), pin: r0.src === "kf" && r1.src === "kf",
        };
        return info;
      }
    }

    let idx = -1, space = "", gridOffset = 0;
    for (const c of timeCandidates) {
      idx = findSegment(times, c.ticks);
      if (idx >= 0) { space = c.space; gridOffset = c.gridOffset; break; }
    }
    if (idx < 0) { info.note = "Playhead is not between two keyframes"; return info; }

    // A frame-by-frame "baked" run (from OSMO or another easing tool) is
    // treated as one segment and replaced as a whole.
    const run = expandBaked(times, idx, ticksPerFrameHint);
    const lo = run.lo, hi = run.hi;
    const r0 = await readValue(param, tickTimes[lo], "start"), r1 = await readValue(param, tickTimes[hi], "end");
    const v0 = r0.v, v1 = r1.v;
    info.compatible = isCompatibleValue(v0) && isCompatibleValue(v1);
    if (!info.compatible) info.note = "Value type not supported";
    info.segment = {
      index: lo, startTicks: times[lo], endTicks: times[hi], v0, v1, timeSpace: space, gridOffset,
      isLast: hi === times.length - 1, replaceTicks: times.slice(lo + 1, hi), pin: r0.src === "kf" && r1.src === "kf",
    };
    return info;
  }

  /**
   * If segment idx lies inside a run of keyframes spaced ≤ 1 frame apart
   * (at least 3 keyframes), returns the run's outer bounds; else the segment.
   */
  function expandBaked(times, idx, tpf) {
    let lo = idx, hi = idx + 1;
    if (!(tpf > 0)) return { lo, hi };
    const dense = (a, b) => times[b] - times[a] <= tpf * 2.05;   // baked keyframes: every 1 or 2 frames
    if (!dense(lo, hi)) return { lo, hi };
    while (lo > 0 && dense(lo - 1, lo)) lo--;
    while (hi < times.length - 1 && dense(hi, hi + 1)) hi++;
    if (hi - lo < 2) return { lo: idx, hi: idx + 1 };
    return { lo, hi };
  }
  let ticksPerFrameHint = 0;

  /**
   * @returns {Promise<{status, sequenceName?, ticksPerFrame?, clips?: Array}>}
   * status: "no-premiere" | "no-project" | "no-sequence" | "ok"
   */
  async function inspect(opts) {
    const light = !!(opts && opts.light);
    const P = OSMO.premiere;
    if (!P.available) return { status: "no-premiere" };
    const ctx = await P.getActiveSequence();
    if (!ctx.project) return { status: "no-project" };
    if (!ctx.sequence) return { status: "no-sequence" };
    const seq = ctx.sequence;

    if (light) {
      const sel = await seq.getSelection();
      const its = (await sel.getTrackItems()) || [];
      const clips = [];
      for (const it of its) { try { clips.push({ name: await it.getName(), props: [] }); } catch (e) { /* skip */ } }
      return { status: "ok", light: true, sequenceName: seq.name, clips };
    }
    const ticksPerFrame = await P.getTicksPerFrame(seq);
    ticksPerFrameHint = ticksPerFrame;
    const playhead = ticksOf(await seq.getPlayerPosition());
    const selection = await seq.getSelection();
    const items = (await selection.getTrackItems()) || [];

    const clips = [];
    for (const item of items) {
      let chain;
      try { chain = await item.getComponentChain(); } catch (e) { continue; }
      if (!chain || typeof chain.getComponentCount !== "function") continue;

      const clip = { name: await item.getName(), props: [] };
      const start = ticksOf(await item.getStartTime());
      const inPoint = ticksOf(await item.getInPoint());
      // Keyframe time space is verified in Phase 2; try clip-media time first, then sequence time.
      // gridOffset: where sequence frame boundaries fall in that time space, so
      // new keyframes land exactly on rendered frames.
      const mod = (a) => ((a % ticksPerFrame) + ticksPerFrame) % ticksPerFrame;
      const candidates = [
        { space: "clip", ticks: playhead - start + inPoint, gridOffset: mod(inPoint - start) },
        { space: "sequence", ticks: playhead, gridOffset: 0 },
      ];

      const count = chain.getComponentCount();
      for (let c = 0; c < count; c++) {
        const comp = chain.getComponentAtIndex(c);
        const matchName = await comp.getMatchName();
        const compName = await effectLabel(comp);
        const pcount = comp.getParamCount();
        for (let p = 0; p < pcount; p++) {
          const param = comp.getParam(p);
          let animated = false;
          try { animated = param.isTimeVarying(); } catch (e) { animated = false; }
          if (!animated) continue;
          const key = clip.name + "|" + start + "|" + c + "|" + p;
          let details;
          try { details = await inspectParam(param, candidates, key); }
          catch (e) { details = { keyframes: 0, segment: null, compatible: false, note: "Read error: " + e.message }; }
          clip.props.push(Object.assign({
            key, param,
            componentIndex: c, paramIndex: p,
            component: compName, componentMatchName: matchName,
            name: param.displayName || compName + " #" + p,
            priority: !!PRIORITY_COMPONENTS[matchName],
          }, details));
        }
      }
      clips.push(clip);
    }
    return { status: "ok", sequenceName: seq.name, ticksPerFrame, playhead, clips };
  }

  OSMO.selection = { inspect, findSegment, isCompatibleValue, expandBaked };
})(typeof globalThis !== "undefined" ? globalThis : this);
