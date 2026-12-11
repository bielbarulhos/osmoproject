/*
 * OSMO PROJECT — Exact easing functions and the built-in preset library.
 * Every function maps x in [0,1] to progress, f(0) = 0 and f(1) = 1.
 * `bezier` is the closest cubic-bezier, used only to show editable handles;
 * the exact function is what gets applied until the user edits the handles.
 */
(function (root) {
  "use strict";
  const PI = Math.PI;
  const pow = Math.pow, sqrt = Math.sqrt, sin = Math.sin, cos = Math.cos;

  const polyIn = (n) => (x) => pow(x, n);
  const polyOut = (n) => (x) => 1 - pow(1 - x, n);
  const polyInOut = (n) => (x) => (x < 0.5 ? pow(2, n - 1) * pow(x, n) : 1 - pow(-2 * x + 2, n) / 2);

  const C1 = 1.70158, C2 = C1 * 1.525, C3 = C1 + 1;
  const C4 = (2 * PI) / 3, C5 = (2 * PI) / 4.5;

  function bounceOut(x) {
    const n1 = 7.5625, d1 = 2.75;
    if (x < 1 / d1) return n1 * x * x;
    if (x < 2 / d1) { x -= 1.5 / d1; return n1 * x * x + 0.75; }
    if (x < 2.5 / d1) { x -= 2.25 / d1; return n1 * x * x + 0.9375; }
    x -= 2.625 / d1; return n1 * x * x + 0.984375;
  }

  const fn = {
    linear: (x) => x,
    quadIn: polyIn(2), quadOut: polyOut(2), quadInOut: polyInOut(2),
    cubicIn: polyIn(3), cubicOut: polyOut(3), cubicInOut: polyInOut(3),
    quartIn: polyIn(4), quartOut: polyOut(4), quartInOut: polyInOut(4),
    quintIn: polyIn(5), quintOut: polyOut(5), quintInOut: polyInOut(5),
    sineIn: (x) => 1 - cos((x * PI) / 2),
    sineOut: (x) => sin((x * PI) / 2),
    sineInOut: (x) => -(cos(PI * x) - 1) / 2,
    expoIn: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : pow(2, 10 * x - 10)),
    expoOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - pow(2, -10 * x)),
    expoInOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? pow(2, 20 * x - 10) / 2 : (2 - pow(2, -20 * x + 10)) / 2),
    circIn: (x) => 1 - sqrt(1 - x * x),
    circOut: (x) => sqrt(1 - pow(x - 1, 2)),
    circInOut: (x) => (x < 0.5 ? (1 - sqrt(1 - pow(2 * x, 2))) / 2 : (sqrt(1 - pow(-2 * x + 2, 2)) + 1) / 2),
    backIn: (x) => C3 * x * x * x - C1 * x * x,
    backOut: (x) => 1 + C3 * pow(x - 1, 3) + C1 * pow(x - 1, 2),
    backInOut: (x) => (x < 0.5
      ? (pow(2 * x, 2) * ((C2 + 1) * 2 * x - C2)) / 2
      : (pow(2 * x - 2, 2) * ((C2 + 1) * (x * 2 - 2) + C2) + 2) / 2),
    elasticIn: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : -pow(2, 10 * x - 10) * sin((x * 10 - 10.75) * C4)),
    elasticOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : pow(2, -10 * x) * sin((x * 10 - 0.75) * C4) + 1),
    elasticInOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5
      ? -(pow(2, 20 * x - 10) * sin((20 * x - 11.125) * C5)) / 2
      : (pow(2, -20 * x + 10) * sin((20 * x - 11.125) * C5)) / 2 + 1),
    bounceIn: (x) => 1 - bounceOut(1 - x),
    bounceOut: bounceOut,
    bounceInOut: (x) => (x < 0.5 ? (1 - bounceOut(1 - 2 * x)) / 2 : (1 + bounceOut(2 * x - 1)) / 2),
    bounceSnap: bounceSnap,
  };

  /**
   * Snappy "whip" bounce for edits: very fast start, one strong overshoot
   * (~18 %), a small dip back (~3 %) and a settle. Damped oscillation
   * 1 − e^(−6.5x)·cos(11x), corrected linearly so f(1) is exactly 1.
   */
  function bounceSnap(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const f = (t) => 1 - Math.exp(-6.5 * t) * Math.cos(11 * t);
    return f(x) + x * (1 - f(1));
  }

  const bz = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });

  // Built-in library. Basic presets are pure bezier; the rest are exact functions.
  const PRESETS = [
    { id: "linear", name: "Linear", category: "Basic", fn: "linear", bezier: bz(0, 0, 1, 1) },
    { id: "ease", name: "Ease", category: "Basic", bezier: bz(0.25, 0.1, 0.25, 1) },
    { id: "easeIn", name: "Ease In", category: "Basic", bezier: bz(0.42, 0, 1, 1) },
    { id: "easeOut", name: "Ease Out", category: "Basic", bezier: bz(0, 0, 0.58, 1) },
    { id: "easeInOut", name: "Ease In Out", category: "Basic", bezier: bz(0.42, 0, 0.58, 1) },
    { id: "smooth", name: "Smooth", category: "Basic", bezier: bz(0.33, 0, 0.67, 1) },

    { id: "quadIn", name: "Quadratic In", category: "Polynomial", fn: "quadIn", bezier: bz(0.11, 0, 0.5, 0) },
    { id: "quadOut", name: "Quadratic Out", category: "Polynomial", fn: "quadOut", bezier: bz(0.5, 1, 0.89, 1) },
    { id: "quadInOut", name: "Quadratic In Out", category: "Polynomial", fn: "quadInOut", bezier: bz(0.45, 0, 0.55, 1) },
    { id: "cubicIn", name: "Cubic In", category: "Polynomial", fn: "cubicIn", bezier: bz(0.32, 0, 0.67, 0) },
    { id: "cubicOut", name: "Cubic Out", category: "Polynomial", fn: "cubicOut", bezier: bz(0.33, 1, 0.68, 1) },
    { id: "cubicInOut", name: "Cubic In Out", category: "Polynomial", fn: "cubicInOut", bezier: bz(0.65, 0, 0.35, 1) },
    { id: "quartIn", name: "Quartic In", category: "Polynomial", fn: "quartIn", bezier: bz(0.5, 0, 0.75, 0) },
    { id: "quartOut", name: "Quartic Out", category: "Polynomial", fn: "quartOut", bezier: bz(0.25, 1, 0.5, 1) },
    { id: "quartInOut", name: "Quartic In Out", category: "Polynomial", fn: "quartInOut", bezier: bz(0.76, 0, 0.24, 1) },
    { id: "quintIn", name: "Quintic In", category: "Polynomial", fn: "quintIn", bezier: bz(0.64, 0, 0.78, 0) },
    { id: "quintOut", name: "Quintic Out", category: "Polynomial", fn: "quintOut", bezier: bz(0.22, 1, 0.36, 1) },
    { id: "quintInOut", name: "Quintic In Out", category: "Polynomial", fn: "quintInOut", bezier: bz(0.83, 0, 0.17, 1) },

    { id: "sineIn", name: "Sine In", category: "Sine", fn: "sineIn", bezier: bz(0.12, 0, 0.39, 0) },
    { id: "sineOut", name: "Sine Out", category: "Sine", fn: "sineOut", bezier: bz(0.61, 1, 0.88, 1) },
    { id: "sineInOut", name: "Sine In Out", category: "Sine", fn: "sineInOut", bezier: bz(0.37, 0, 0.63, 1) },

    { id: "expoIn", name: "Expo In", category: "Exponential", fn: "expoIn", bezier: bz(0.7, 0, 0.84, 0) },
    { id: "expoOut", name: "Expo Out", category: "Exponential", fn: "expoOut", bezier: bz(0.16, 1, 0.3, 1) },
    { id: "expoInOut", name: "Expo In Out", category: "Exponential", fn: "expoInOut", bezier: bz(0.87, 0, 0.13, 1) },

    { id: "circIn", name: "Circ In", category: "Circular", fn: "circIn", bezier: bz(0.55, 0, 1, 0.45) },
    { id: "circOut", name: "Circ Out", category: "Circular", fn: "circOut", bezier: bz(0, 0.55, 0.45, 1) },
    { id: "circInOut", name: "Circ In Out", category: "Circular", fn: "circInOut", bezier: bz(0.85, 0, 0.15, 1) },

    { id: "backIn", name: "Back In", category: "Back", fn: "backIn", bezier: bz(0.36, 0, 0.66, -0.56) },
    { id: "backOut", name: "Back Out", category: "Back", fn: "backOut", bezier: bz(0.34, 1.56, 0.64, 1) },
    { id: "backInOut", name: "Back In Out", category: "Back", fn: "backInOut", bezier: bz(0.68, -0.6, 0.32, 1.6) },

    { id: "elasticIn", name: "Elastic In", category: "Elastic", fn: "elasticIn" },
    { id: "elasticOut", name: "Elastic Out", category: "Elastic", fn: "elasticOut" },
    { id: "elasticInOut", name: "Elastic In Out", category: "Elastic", fn: "elasticInOut" },

    { id: "bounceIn", name: "Bounce In", category: "Bounce", fn: "bounceIn" },
    { id: "bounceOut", name: "Bounce Out", category: "Bounce", fn: "bounceOut" },
    { id: "bounceInOut", name: "Bounce In Out", category: "Bounce", fn: "bounceInOut" },
  ];

  const CATEGORIES = ["Basic", "Polynomial", "Sine", "Exponential", "Circular", "Back", "Elastic", "Bounce", "Custom"];

  (root.OSMO = root.OSMO || {}).easing = { fn, PRESETS, CATEGORIES };
})(typeof globalThis !== "undefined" ? globalThis : this);
