"use strict";
/* =====================================================================
   図式の可視化 (visualizations)
   - 定義は問題IDをキーにした VIZ レジストリに持つ
   - 詳細を開いたときだけ mount し、閉じたら破棄する
   - 2D は SVG / Canvas、3D はローカル同梱の Three.js (r128)
   - 色は CSS 変数 (ダークモード追随) から取る
   ===================================================================== */
(function () {
  var uidSeq = 0;
  var disposers = [];
  var mountedId = null;

  function onDispose(fn) { disposers.push(fn); }
  function runDisposers() {
    while (disposers.length) { try { disposers.pop()(); } catch (e) {} }
  }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function palette() {
    return {
      ink: cssVar("--ink") || "#1d2733",
      ink2: cssVar("--ink-2") || "#5a6672",
      line: cssVar("--line") || "#ddd8ca",
      accent: cssVar("--accent") || "#17557f",
      hum: cssVar("--hum") || "#a44a12",
      viz3: cssVar("--viz3") || "#2e7d4f",
      surface: cssVar("--surface") || "#fffdf8"
    };
  }
  function fmt(x, d) {
    if (!isFinite(x)) return "—";
    var s = x.toFixed(d == null ? 2 : d);
    return s;
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ---------------- SVG plot framework ---------------- */
  function Plot(xmin, xmax, ymin, ymax, W, H) {
    var L = 36, R = 12, T = 12, B = 28;
    var iw = W - L - R, ih = H - T - B;
    var cid = "vzclip" + (++uidSeq);
    function X(x) { return L + (x - xmin) / (xmax - xmin) * iw; }
    function Y(y) { return T + (ymax - y) / (ymax - ymin) * ih; }
    function pts(arr) {
      return arr.map(function (p) { return fmt(X(p[0]), 1) + "," + fmt(Y(p[1]), 1); }).join(" ");
    }
    function path(arr) {
      if (!arr.length) return "";
      var d = "M" + fmt(X(arr[0][0]), 1) + " " + fmt(Y(arr[0][1]), 1);
      for (var i = 1; i < arr.length; i++) d += "L" + fmt(X(arr[i][0]), 1) + " " + fmt(Y(arr[i][1]), 1);
      return d;
    }
    function sample(fn, x0, x1, n) {
      var out = [];
      for (var i = 0; i <= n; i++) { var x = x0 + (x1 - x0) * i / n; out.push([x, fn(x)]); }
      return out;
    }
    function sampleP(fn, t0, t1, n) {
      var out = [];
      for (var i = 0; i <= n; i++) { var t = t0 + (t1 - t0) * i / n; out.push(fn(t)); }
      return out;
    }
    /* xticks / yticks: [{v: number, s: label}] */
    function axes(xticks, yticks, xlabel, ylabel) {
      var s = "";
      yticks.forEach(function (t) {
        if (t.v < ymin || t.v > ymax) return;
        s += '<line class="vz-grid" x1="' + L + '" y1="' + fmt(Y(t.v), 1) + '" x2="' + (W - R) + '" y2="' + fmt(Y(t.v), 1) + '"/>';
        s += '<text class="vz-txt" x="' + (L - 4) + '" y="' + fmt(Y(t.v) + 3.5, 1) + '" text-anchor="end">' + esc(t.s) + "</text>";
      });
      xticks.forEach(function (t) {
        if (t.v < xmin || t.v > xmax) return;
        s += '<line class="vz-grid" x1="' + fmt(X(t.v), 1) + '" y1="' + T + '" x2="' + fmt(X(t.v), 1) + '" y2="' + (H - B) + '"/>';
        s += '<text class="vz-txt" x="' + fmt(X(t.v), 1) + '" y="' + (H - B + 15) + '" text-anchor="middle">' + esc(t.s) + "</text>";
      });
      var y0 = (ymin <= 0 && 0 <= ymax) ? Y(0) : (H - B);
      var x0 = (xmin <= 0 && 0 <= xmax) ? X(0) : L;
      s += '<line class="vz-axis" x1="' + L + '" y1="' + fmt(y0, 1) + '" x2="' + (W - R) + '" y2="' + fmt(y0, 1) + '"/>';
      s += '<line class="vz-axis" x1="' + fmt(x0, 1) + '" y1="' + T + '" x2="' + fmt(x0, 1) + '" y2="' + (H - B) + '"/>';
      if (xlabel) s += '<text class="vz-txt-b" x="' + (W - R) + '" y="' + fmt(y0 - 5, 1) + '" text-anchor="end">' + esc(xlabel) + "</text>";
      if (ylabel) s += '<text class="vz-txt-b" x="' + fmt(x0 + 5, 1) + '" y="' + (T + 4) + '">' + esc(ylabel) + "</text>";
      s += '<text class="vz-txt" x="' + fmt(x0 - 4, 1) + '" y="' + fmt(y0 + 13, 1) + '" text-anchor="end">O</text>';
      return s;
    }
    function open() {
      return '<svg class="viz-svg" viewBox="0 0 ' + W + " " + H + '" role="img"><defs><clipPath id="' + cid + '"><rect x="' + L + '" y="' + T + '" width="' + iw + '" height="' + ih + '"/></clipPath></defs>';
    }
    return {
      X: X, Y: Y, pts: pts, path: path, sample: sample, sampleP: sampleP, axes: axes, open: open,
      clipAttr: ' clip-path="url(#' + cid + ')"',
      L: L, R: R, T: T, B: B, W: W, H: H,
      xmin: xmin, xmax: xmax, ymin: ymin, ymax: ymax
    };
  }
  function ticks(arr) { return arr.map(function (v) { return { v: v, s: String(v) }; }); }

  function sliderCtl(prefix, label, min, max, step, val) {
    return '<label class="viz-ctl"><span class="viz-ctl-head"><span>' + esc(label) +
      '</span><span class="viz-val" id="' + prefix + '-val"></span></span>' +
      '<input type="range" id="' + prefix + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></label>';
  }
  function bindSlider(id, fn) {
    var el = document.getElementById(id);
    if (!el) return null;
    var h = function () { fn(parseFloat(el.value)); };
    el.addEventListener("input", h);
    return el;
  }
  function setVal(id, text) {
    var el = document.getElementById(id + "-val");
    if (el) el.textContent = text;
  }
  function boxShell(title, inner, note) {
    return '<div class="viz-box"><p class="viz-title">' + esc(title) + "</p>" + inner +
      (note ? '<p class="viz-note">' + note + "</p>" : "") + "</div>";
  }

  /* =====================================================================
     2D visualizations
     ===================================================================== */
  var V2 = {};

  /* ---- 1. 2004-science-5 : V(r) ---- */
  V2["2004-science-5-v"] = function (el) {
    var P = Plot(0, 3.5, 0, 10, 360, 280);
    function V(r) { return r < 2 ? (4 * Math.PI / 3 + Math.PI * r - Math.PI * r * r * r / 12) : 8 * Math.PI / 3; }
    var lo = 0, hi = 2;
    for (var i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (V(mid) < 8) lo = mid; else hi = mid; }
    var rSol = (lo + hi) / 2;
    var curve = P.sample(function (r) { return V(r); }, 0, 2, 60)
      .concat([[2, 8 * Math.PI / 3], [3.5, 8 * Math.PI / 3]]);
    var uid = "v04s5";
    el.innerHTML = boxShell("図1 — V(r) のグラフ",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-r", "r", 0.05, 3.5, 0.01, 1.5) + "</div>",
      "V = 4π/3 + πr − πr³/12（0 &lt; r &lt; 2）, r ≧ 2 では V = 8π/3。破線は V = 8 で、解は r ≒ " + fmt(rSol) + "。");
    function draw(r0) {
      setVal(uid + "-r", "r = " + fmt(r0) + " , V = " + fmt(V(r0)));
      var s = P.open();
      s += P.axes(ticks([0, 1, 2, 3]), ticks([0, 2, 4, 6, 8, 10]), "r", "V");
      s += '<g' + P.clipAttr + ">";
      s += '<line class="vz-dash" x1="' + P.X(0) + '" y1="' + P.Y(8) + '" x2="' + P.X(3.5) + '" y2="' + P.Y(8) + '"/>';
      s += '<line class="vz-dash" x1="' + P.X(rSol) + '" y1="' + P.Y(0) + '" x2="' + P.X(rSol) + '" y2="' + P.Y(8) + '"/>';
      s += '<path class="vz-curve" d="' + P.path(curve) + '"/>';
      s += '<line class="vz-dash" x1="' + P.X(2) + '" y1="' + P.Y(0) + '" x2="' + P.X(2) + '" y2="' + P.Y(8 * Math.PI / 3) + '"/>';
      s += '<circle class="vz-pt2" cx="' + P.X(rSol) + '" cy="' + P.Y(8) + '" r="4"/>';
      s += '<circle class="vz-pt" cx="' + P.X(r0) + '" cy="' + P.Y(V(r0)) + '" r="4.5"/>';
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(3.5) - 4) + '" y="' + (P.Y(8) - 5) + '" text-anchor="end">V = 8</text>';
      s += '<text class="vz-txt" x="' + (P.X(rSol) + 4) + '" y="' + (P.Y(0) - 6) + '">r ≒ ' + fmt(rSol) + "</text>";
      s += '<text class="vz-txt" x="' + (P.X(2) + 4) + '" y="' + (P.Y(0) - 6) + '">2</text>';
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-r", draw);
    draw(1.5);
  };

  /* ---- 2. 2004-humanities-2 : region D between parabolas ---- */
  V2["2004-humanities-2"] = function (el) {
    var uid = "v04h2";
    el.innerHTML = boxShell("図 — 領域 D と x + y の等値線",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-a", "a", 0.4, 2, 0.02, 1) + "</div>",
      "D は放物線 y = x² と y = −2x² + 3ax + 6a² に挟まれた領域（交点は x = −a, 2a）。直線は x + y の等値線で、太い実線が D に接する最大のもの。");
    function draw(a) {
      setVal(uid + "-a", "a = " + fmt(a));
      var f1 = function (x) { return x * x; };
      var f2 = function (x) { return -2 * x * x + 3 * a * x + 6 * a * a; };
      var P = Plot(-a - 0.8, 2 * a + 0.8, -1.2, 7.4 * a * a + 1.2, 360, 300);
      var upper = P.sample(f2, -a, 2 * a, 60);
      var lower = P.sample(f1, 2 * a, -a, 60);
      var fill = upper.concat(lower);
      var xs = (3 * a + 1) / 4;
      var smax = -2 * xs * xs + (3 * a + 1) * xs + 6 * a * a;
      var yt = [];
      for (var v = 0; v <= 7.4 * a * a + 1; v += Math.max(1, Math.round(a * a * 2))) yt.push(v);
      var s = P.open();
      s += P.axes(ticks([-a, 0, a, 2 * a].map(function (v) { return Math.round(v * 10) / 10; })), ticks(yt), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<polygon class="vz-fill" points="' + P.pts(fill) + '"/>';
      [smax - 2 * a, smax - a].forEach(function (sv) {
        s += '<line class="vz-level" x1="' + P.X(P.xmin) + '" y1="' + P.Y(sv - P.xmin) + '" x2="' + P.X(P.xmax) + '" y2="' + P.Y(sv - P.xmax) + '"/>';
      });
      s += '<path class="vz-curve" d="' + P.path(P.sample(f1, P.xmin, P.xmax, 80)) + '"/>';
      s += '<path class="vz-curve2" d="' + P.path(P.sample(f2, P.xmin, P.xmax, 80)) + '"/>';
      s += '<line class="vz-tangent" x1="' + P.X(P.xmin) + '" y1="' + P.Y(smax - P.xmin) + '" x2="' + P.X(P.xmax) + '" y2="' + P.Y(smax - P.xmax) + '"/>';
      s += '<circle class="vz-pt2" cx="' + P.X(xs) + '" cy="' + P.Y(f2(xs)) + '" r="4"/>';
      s += '<circle class="vz-pt" cx="' + P.X(-a) + '" cy="' + P.Y(a * a) + '" r="3.5"/>';
      s += '<circle class="vz-pt" cx="' + P.X(2 * a) + '" cy="' + P.Y(4 * a * a) + '" r="3.5"/>';
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(xs) + 6) + '" y="' + (P.Y(f2(xs)) - 6) + '">接点</text>';
      s += '<text class="vz-txt" x="' + (P.X(P.xmax) - 4) + '" y="' + (P.Y(smax - P.xmax) - 5) + '" text-anchor="end">x + y = ' + fmt(smax, 1) + "（最大）</text>";
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-a", draw);
    draw(1);
  };

  /* ---- 3. 2018-science-4 : cubic + (a,b) region ---- */
  V2["2018-science-4"] = function (el) {
    var uid = "v18s4";
    el.innerHTML = boxShell("図 (i) — f(x) = x³ − 3a²x と y = b",
      '<div id="' + uid + '-svg1"></div><div class="viz-controls">' +
      sliderCtl(uid + "-a", "a", 0.2, 2, 0.02, 1.2) +
      sliderCtl(uid + "-b", "b", -8, 8, 0.1, 0) + "</div>",
      "3実数解をもつのは −2a³ &lt; b &lt; 2a³ のとき。3解 α &lt; β &lt; γ のうち β（中間の解）を強調した。") +
      boxShell("図 (ii) — 答えの範囲（a, b 平面）",
        '<div id="' + uid + '-svg2"></div>',
        "求める範囲は a &gt; 1 かつ −2a³ &lt; b &lt; 1 − 3a²（境界は含まない）。破線は境界曲線 b = 2a³, b = −2a³, b = 1 − 3a² と直線 a = 1。点は図 (i) の現在の (a, b)。");
    function roots(a, b) {
      var f = function (x) { return x * x * x - 3 * a * a * x - b; };
      var out = [], px = -4, pf = f(px);
      for (var x = -3.99; x <= 4.001; x += 0.02) {
        var fv = f(x);
        if (pf === 0) out.push(px);
        else if (fv !== 0 && (pf < 0) !== (fv < 0)) {
          var l = px, h = x;
          for (var i = 0; i < 50; i++) { var m = (l + h) / 2; if ((f(l) < 0) === (f(m) < 0)) l = m; else h = m; }
          out.push((l + h) / 2);
        }
        px = x; pf = fv;
      }
      return out;
    }
    function draw(a, b) {
      setVal(uid + "-a", "a = " + fmt(a));
      setVal(uid + "-b", "b = " + fmt(b, 1));
      var P = Plot(-3.2, 3.2, -9, 9, 360, 280);
      var f = function (x) { return x * x * x - 3 * a * a * x; };
      var rs = roots(a, b);
      var s = P.open();
      s += P.axes(ticks([-3, -2, -1, 0, 1, 2, 3]), ticks([-8, -4, 0, 4, 8]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<line class="vz-dash" x1="' + P.X(-3.2) + '" y1="' + P.Y(2 * a * a * a) + '" x2="' + P.X(3.2) + '" y2="' + P.Y(2 * a * a * a) + '"/>';
      s += '<line class="vz-dash" x1="' + P.X(-3.2) + '" y1="' + P.Y(-2 * a * a * a) + '" x2="' + P.X(3.2) + '" y2="' + P.Y(-2 * a * a * a) + '"/>';
      s += '<path class="vz-curve" d="' + P.path(P.sample(f, -3.2, 3.2, 120)) + '"/>';
      s += '<line class="vz-line2" x1="' + P.X(-3.2) + '" y1="' + P.Y(b) + '" x2="' + P.X(3.2) + '" y2="' + P.Y(b) + '"/>';
      rs.forEach(function (r, i) {
        var mid = rs.length === 3 && i === 1;
        s += '<circle class="' + (mid ? "vz-pt-big" : "vz-pt") + '" cx="' + P.X(r) + '" cy="' + P.Y(b) + '" r="' + (mid ? 6 : 4) + '"/>';
      });
      s += "</g>";
      if (rs.length === 3) {
        s += '<text class="vz-txt" x="' + P.X(rs[0]) + '" y="' + (P.Y(b) - 9) + '" text-anchor="middle">α</text>';
        s += '<text class="vz-txt-b" x="' + P.X(rs[1]) + '" y="' + (P.Y(b) - 11) + '" text-anchor="middle">β</text>';
        s += '<text class="vz-txt" x="' + P.X(rs[2]) + '" y="' + (P.Y(b) - 9) + '" text-anchor="middle">γ</text>';
      }
      s += '<text class="vz-txt" x="' + (P.X(3.2) - 4) + '" y="' + (P.Y(b) + 13) + '" text-anchor="end">y = b（解は ' + rs.length + ' 個）</text>';
      s += "</svg>";
      document.getElementById(uid + "-svg1").innerHTML = s;

      var Q = Plot(0, 2.2, -16, 10, 360, 280);
      var low = Q.sample(function (x) { return -2 * x * x * x; }, 1, 2.2, 40);
      var upp = Q.sample(function (x) { return 1 - 3 * x * x; }, 2.2, 1, 40);
      var s2 = Q.open();
      s2 += Q.axes(ticks([0, 1, 2]), ticks([-16, -12, -8, -4, 0, 4, 8]), "a", "b");
      s2 += '<g' + Q.clipAttr + ">";
      s2 += '<polygon class="vz-fill" points="' + Q.pts(low.concat(upp)) + '"/>';
      s2 += '<path class="vz-dash-c" d="' + Q.path(Q.sample(function (x) { return 2 * x * x * x; }, 0, 2.2, 50)) + '"/>';
      s2 += '<path class="vz-dash-c" d="' + Q.path(Q.sample(function (x) { return -2 * x * x * x; }, 0, 2.2, 50)) + '"/>';
      s2 += '<path class="vz-dash-c2" d="' + Q.path(Q.sample(function (x) { return 1 - 3 * x * x; }, 0, 2.2, 50)) + '"/>';
      s2 += '<line class="vz-dash" x1="' + Q.X(1) + '" y1="' + Q.Y(-16) + '" x2="' + Q.X(1) + '" y2="' + Q.Y(10) + '"/>';
      s2 += '<circle class="vz-pt2" cx="' + Q.X(a) + '" cy="' + Q.Y(b) + '" r="4.5"/>';
      s2 += "</g>";
      s2 += '<text class="vz-txt" x="' + (Q.X(2.15)) + '" y="' + (Q.Y(2 * Math.pow(2.15, 3)) ) + '" text-anchor="end"></text>';
      s2 += '<text class="vz-txt" x="' + (Q.X(1.55) + 5) + '" y="' + (Q.Y(1 - 3 * 1.55 * 1.55) - 5) + '">b = 1 − 3a²</text>';
      s2 += '<text class="vz-txt" x="' + (Q.X(1.35) + 5) + '" y="' + (Q.Y(-2 * Math.pow(1.35, 3)) + 13) + '">b = −2a³</text>';
      s2 += '<text class="vz-txt" x="' + (Q.X(1.02)) + '" y="' + (Q.Y(9.4)) + '">a = 1</text>';
      s2 += "</svg>";
      document.getElementById(uid + "-svg2").innerHTML = s2;
    }
    var curA = 1.2, curB = 0;
    bindSlider(uid + "-a", function (v) { curA = v; draw(curA, curB); });
    bindSlider(uid + "-b", function (v) { curB = v; draw(curA, curB); });
    draw(curA, curB);
  };

  /* ---- 4. 2017-science-5 : two parabolas + common tangents ---- */
  V2["2017-science-5"] = function (el) {
    var uid = "v17s5";
    el.innerHTML = boxShell("図 — 放物線 C: y = x² + k と D: x = y² + k",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-k", "k", -1, 1.5, 0.01, 0.375) + "</div>",
      'k = 3/8 のとき、3本の共通接線 y = 2x − 5/8, y = (1/2)x + 5/16, y = −x + 1/8 が引ける（k が 3/8 のときだけ表示）。');
    function draw(k) {
      setVal(uid + "-k", "k = " + fmt(k) + (Math.abs(k - 0.375) < 0.02 ? "（= 3/8）" : ""));
      var P = Plot(-2.6, 2.6, -2.6, 2.6, 360, 300);
      var s = P.open();
      s += P.axes(ticks([-2, -1, 0, 1, 2]), ticks([-2, -1, 0, 1, 2]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<path class="vz-curve" d="' + P.path(P.sample(function (x) { return x * x + k; }, -2.6, 2.6, 90)) + '"/>';
      s += '<path class="vz-curve2" d="' + P.path(P.sampleP(function (y) { return [y * y + k, y]; }, -2.6, 2.6, 90)) + '"/>';
      if (Math.abs(k - 0.375) < 0.02) {
        var lines = [
          function (x) { return 2 * x - 5 / 8; },
          function (x) { return 0.5 * x + 5 / 16; },
          function (x) { return -x + 1 / 8; }
        ];
        lines.forEach(function (f) {
          s += '<path class="vz-tangent" d="' + P.path(P.sample(f, -2.6, 2.6, 2)) + '"/>';
        });
      }
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(1.7)) + '" y="' + (P.Y(1.7 * 1.7 + k) - 5) + '">C</text>';
      s += '<text class="vz-txt" x="' + (P.X(1.7 * 1.7 + k) + 4) + '" y="' + (P.Y(1.7)) + '">D</text>';
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-k", draw);
    draw(0.375);
  };

  /* ---- 5. 2020-science-3 : parametric curve ---- */
  V2["2020-science-3"] = function (el) {
    var uid = "v20s3";
    function pt(t) {
      var u = 1 + t;
      return [u * Math.sqrt(Math.max(0, u)), 3 * u * Math.sqrt(Math.max(0, 1 - t))];
    }
    el.innerHTML = boxShell("図 — 曲線 C と領域 D",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-t", "t", -1, 1, 0.01, 0.5) + "</div>",
      "C: x = (1+t)√(1+t), y = 3(1+t)√(1−t)（−1 ≦ t ≦ 1）。塗った部分が C と x 軸で囲まれた領域 D。星印は t = 1/2 の点で、原点からの距離が最大 3√6/2、偏角 π/3。");
    function draw(t) {
      var p = pt(t), ps = pt(0.5);
      setVal(uid + "-t", "t = " + fmt(t) + " , P = (" + fmt(p[0]) + ", " + fmt(p[1]) + ")");
      var P = Plot(-0.4, 3.4, -0.5, 4.1, 360, 300);
      var curve = P.sampleP(pt, -1, 1, 160);
      var s = P.open();
      s += P.axes(ticks([0, 1, 2, 3]), ticks([0, 1, 2, 3, 4]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<polygon class="vz-fill" points="' + P.pts(curve) + '"/>';
      s += '<path class="vz-curve" d="' + P.path(curve) + '"/>';
      s += '<line class="vz-dash" x1="' + P.X(0) + '" y1="' + P.Y(0) + '" x2="' + P.X(ps[0]) + '" y2="' + P.Y(ps[1]) + '"/>';
      s += '<circle class="vz-pt" cx="' + P.X(p[0]) + '" cy="' + P.Y(p[1]) + '" r="5"/>';
      s += '<text class="vz-star" x="' + P.X(ps[0]) + '" y="' + (P.Y(ps[1]) + 5) + '" text-anchor="middle">★</text>';
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(ps[0]) + 8) + '" y="' + (P.Y(ps[1]) - 4) + '">t = 1/2（距離最大）</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(p[0]) + 8) + '" y="' + (P.Y(p[1]) + 4) + '">P</text>';
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-t", draw);
    draw(0.5);
  };

  /* ---- 6. 2013-science-2 : f(x)=cos x / x , g(x)=sin x + a x ---- */
  V2["2013-science-2"] = function (el) {
    var uid = "v13s2";
    el.innerHTML = boxShell("図 — f(x) = cos x / x と g(x) = sin x + ax の共有点",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-a", "a", -1, 1, 0.01, 0) + "</div>",
      "0 &lt; x ≦ 4π。共有点の個数を数値的に数えて表示する。");
    function draw(a) {
      setVal(uid + "-a", "a = " + fmt(a));
      var f = function (x) { return Math.cos(x) / x; };
      var g = function (x) { return Math.sin(x) + a * x; };
      var roots = [], N = 1600, x1 = 4 * Math.PI;
      var px = 0.03, pd = f(px) - g(px);
      for (var i = 1; i <= N; i++) {
        var x = 0.03 + (x1 - 0.03) * i / N, d = f(x) - g(x);
        if ((pd < 0) !== (d < 0)) {
          var l = px, h = x;
          for (var j = 0; j < 50; j++) { var m = (l + h) / 2; if ((f(l) - g(l) < 0) === (f(m) - g(m) < 0)) l = m; else h = m; }
          roots.push((l + h) / 2);
        }
        px = x; pd = d;
      }
      var P = Plot(0, 13, -6, 6, 360, 300);
      var xt = []; for (var v = 0; v <= 12; v += 2) xt.push(v);
      var s = P.open();
      s += P.axes(ticks(xt), ticks([-6, -3, 0, 3, 6]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<path class="vz-curve" d="' + P.path(P.sample(f, 0.12, x1, 500)) + '"/>';
      s += '<path class="vz-curve2" d="' + P.path(P.sample(g, 0, x1, 200)) + '"/>';
      roots.forEach(function (r) {
        s += '<circle class="vz-pt2" cx="' + P.X(r) + '" cy="' + P.Y(f(r)) + '" r="4"/>';
      });
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(12.9)) + '" y="' + (P.Y(5.6)) + '" text-anchor="end">4π ≒ 12.57</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(0.3)) + '" y="' + (P.Y(-5.2)) + '">共有点は ' + roots.length + " 個</text>";
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-a", draw);
    draw(0);
  };

  /* ---- 7. 2006-science-6 : f and inverse g ---- */
  V2["2006-science-6"] = function (el) {
    var uid = "v06s6";
    function f(x) {
      var u = Math.exp(x);
      return 12 * (u * u * u - 3 * u) / (u * u - 1);
    }
    el.innerHTML = boxShell("図 — f のグラフと逆関数 g",
      '<div id="' + uid + '-svg"></div>',
      "g は y = x に関して f と対称な曲線。g(8) = log 2, g(27) = log 3。塗った部分が ∫₈²⁷ g(x) dx に対応する領域（x = 8 から 27 まで、g の下）。");
    var P = Plot(0, 30, 0, 30, 360, 320);
    var s = P.open();
    s += P.axes(ticks([0, 8, 27, 30].filter(function (v, i, a) { return a.indexOf(v) === i; }).concat([10, 20]).sort(function (a, b) { return a - b; })),
      ticks([0, 10, 20, 30]), "x", "y");
    s += '<g' + P.clipAttr + ">";
    var gPts = P.sampleP(function (x) { return [f(x), x]; }, Math.log(2), Math.log(3), 60);
    var fillPts = [[8, 0]].concat(gPts).concat([[27, 0]]);
    s += '<polygon class="vz-fill" points="' + P.pts(fillPts) + '"/>';
    s += '<path class="vz-curve" d="' + P.path(P.sample(f, 0.34, 2.4, 200)) + '"/>';
    s += '<path class="vz-curve2" d="' + P.path(P.sampleP(function (x) { return [f(x), x]; }, 0.34, 2.4, 200)) + '"/>';
    s += '<line class="vz-dash" x1="' + P.X(0) + '" y1="' + P.Y(0) + '" x2="' + P.X(30) + '" y2="' + P.Y(30) + '"/>';
    s += '<circle class="vz-pt2" cx="' + P.X(8) + '" cy="' + P.Y(Math.log(2)) + '" r="4.5"/>';
    s += '<circle class="vz-pt2" cx="' + P.X(27) + '" cy="' + P.Y(Math.log(3)) + '" r="4.5"/>';
    s += "</g>";
    s += '<text class="vz-txt" x="' + (P.X(8) + 6) + '" y="' + (P.Y(Math.log(2)) - 6) + '">(8, log 2)</text>';
    s += '<text class="vz-txt" x="' + (P.X(27) - 6) + '" y="' + (P.Y(Math.log(3)) - 6) + '" text-anchor="end">(27, log 3)</text>';
    s += '<text class="vz-txt" x="' + (P.X(21)) + '" y="' + (P.Y(22.5)) + '">y = f(x)</text>';
    s += '<text class="vz-txt" x="' + (P.X(21)) + '" y="' + (P.Y(4.5)) + '">y = g(x)</text>';
    s += '<text class="vz-txt" x="' + (P.X(28.6)) + '" y="' + (P.Y(29)) + '" text-anchor="end">y = x</text>';
    s += "</svg>";
    document.getElementById(uid + "-svg").innerHTML = s;
  };

  /* ---- 8. 2007-science-3 : locus of R by sampling ---- */
  V2["2007-science-3"] = function (el) {
    var uid = "v07s3";
    el.innerHTML = boxShell("図 — 点 R の動く範囲 D（サンプリング）",
      '<canvas class="viz-canvas" id="' + uid + '-cv" width="720" height="560"></canvas>',
      "P, Q を放物線 y = x²（−1 ≦ x ≦ 1）上の格子点にとり、線分 PQ を 1 : 2 に内分する点 R をすべて打った点群。決め打ちの式ではなくサンプリングで描いている。");
    var cv = document.getElementById(uid + "-cv");
    var ctx = cv.getContext("2d");
    var pal = palette();
    var W = 720, H = 560, xmin = -1.15, xmax = 1.15, ymin = -0.12, ymax = 1.18;
    function X(x) { return (x - xmin) / (xmax - xmin) * W; }
    function Y(y) { return H - (y - ymin) / (ymax - ymin) * H; }
    ctx.fillStyle = pal.surface; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1;
    for (var gx = -1; gx <= 1.001; gx += 0.5) { ctx.beginPath(); ctx.moveTo(X(gx), 0); ctx.lineTo(X(gx), H); ctx.stroke(); }
    for (var gy = 0; gy <= 1.001; gy += 0.25) { ctx.beginPath(); ctx.moveTo(0, Y(gy)); ctx.lineTo(W, Y(gy)); ctx.stroke(); }
    ctx.strokeStyle = pal.ink2; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), H); ctx.stroke();
    ctx.fillStyle = pal.accent; ctx.globalAlpha = 0.32;
    var n = 46;
    for (var i = 0; i <= n; i++) {
      var p = -1 + 2 * i / n;
      for (var j = 0; j <= n; j++) {
        var q = -1 + 2 * j / n;
        var rx = (2 * p + q) / 3, ry = (2 * p * p + q * q) / 3;
        ctx.fillRect(X(rx) - 1.6, Y(ry) - 1.6, 3.2, 3.2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.hum; ctx.lineWidth = 2.4; ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (var k = 0; k <= 80; k++) { var x = -1 + 2 * k / 80; if (k === 0) ctx.moveTo(X(x), Y(x * x)); else ctx.lineTo(X(x), Y(x * x)); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = pal.ink2; ctx.font = "22px sans-serif";
    ctx.fillText("x", W - 30, Y(0) - 10);
    ctx.fillText("y", X(0) + 10, 26);
    ctx.fillText("破線: y = x²", 18, 30);
  };

  /* ---- 9. 2014-science-6 : envelope of segments PQ ---- */
  V2["2014-science-6"] = function (el) {
    var uid = "v14s6";
    var SQ3 = Math.sqrt(3);
    function Ppt(u) { return [u / 2, u * SQ3 / 2]; }
    function Qpt(u) { var w = 6 - u; return [-w / 2, w * SQ3 / 2]; }
    el.innerHTML = boxShell("図 — 線分 PQ の通過領域 D",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-u", "OP の長さ", 2, 4, 0.02, 3) + "</div>",
      "P は線分 y = √3 x（0 ≦ x ≦ 2）上、Q は線分 y = −√3 x（−2 ≦ x ≦ 0）上で、OP + OQ = 6。細い線は OP を 2 から 4 まで動かしたときの線分 PQ の集まりで、その通過領域が D。太い線が現在の PQ。");
    function draw(u0) {
      setVal(uid + "-u", "OP = " + fmt(u0) + " , OQ = " + fmt(6 - u0));
      var P = Plot(-4.4, 4.4, -0.4, 4.2, 360, 300);
      var s = P.open();
      s += P.axes(ticks([-4, -2, 0, 2, 4]), ticks([0, 1, 2, 3, 4]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      for (var i = 0; i <= 60; i++) {
        var u = 2 + 2 * i / 60, a = Ppt(u), b = Qpt(u);
        s += '<line class="vz-seg" x1="' + P.X(a[0]) + '" y1="' + P.Y(a[1]) + '" x2="' + P.X(b[0]) + '" y2="' + P.Y(b[1]) + '"/>';
      }
      s += '<line class="vz-bold" x1="' + P.X(0) + '" y1="' + P.Y(0) + '" x2="' + P.X(2) + '" y2="' + P.Y(2 * SQ3) + '"/>';
      s += '<line class="vz-bold" x1="' + P.X(0) + '" y1="' + P.Y(0) + '" x2="' + P.X(-2) + '" y2="' + P.Y(2 * SQ3) + '"/>';
      var a0 = Ppt(u0), b0 = Qpt(u0);
      s += '<line class="vz-tangent" x1="' + P.X(a0[0]) + '" y1="' + P.Y(a0[1]) + '" x2="' + P.X(b0[0]) + '" y2="' + P.Y(b0[1]) + '"/>';
      s += '<circle class="vz-pt" cx="' + P.X(a0[0]) + '" cy="' + P.Y(a0[1]) + '" r="4.5"/>';
      s += '<circle class="vz-pt2" cx="' + P.X(b0[0]) + '" cy="' + P.Y(b0[1]) + '" r="4.5"/>';
      s += '<circle class="vz-pt" cx="' + P.X(0) + '" cy="' + P.Y(0) + '" r="3.5"/>';
      s += "</g>";
      s += '<text class="vz-txt-b" x="' + (P.X(a0[0]) + 7) + '" y="' + (P.Y(a0[1]) + 4) + '">P</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(b0[0]) - 16) + '" y="' + (P.Y(b0[1]) + 4) + '">Q</text>';
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-u", draw);
    draw(3);
  };

  /* ---- 10. 2019-humanities-2 : region D ---- */
  V2["2019-humanities-2"] = function (el) {
    var uid = "v19h2";
    el.innerHTML = boxShell("図 — 領域 D",
      '<div id="' + uid + '-svg"></div>',
      "D は 4 ≦ x + y ≦ 17/2 かつ 2(x + y − 4) ≧ (x − 1)² を満たす点全体。放物線 y = (x−1)²/2 − x + 4 は直線 x + y = 4 に点 (1, 3) で接し、x + y = 17/2 とは x = −2, 4 で交わる。");
    var P = Plot(-3.4, 5.4, -1.6, 11.6, 360, 320);
    var par = P.sample(function (x) { return (x - 1) * (x - 1) / 2 - x + 4; }, -2, 4, 60);
    var fill = par.concat([[4, 4.5], [-2, 10.5]]);
    var s = P.open();
    s += P.axes(ticks([-2, 0, 1, 2, 4]), ticks([0, 3, 6, 9]), "x", "y");
    s += '<g' + P.clipAttr + ">";
    s += '<polygon class="vz-fill" points="' + P.pts(fill) + '"/>';
    s += '<path class="vz-curve" d="' + P.path(P.sample(function (x) { return (x - 1) * (x - 1) / 2 - x + 4; }, -3.4, 5.4, 90)) + '"/>';
    s += '<line class="vz-dash-c" x1="' + P.X(-3.4) + '" y1="' + P.Y(4 + 3.4) + '" x2="' + P.X(5.4) + '" y2="' + P.Y(4 - 5.4) + '"/>';
    s += '<line class="vz-dash-c2" x1="' + P.X(-3.4) + '" y1="' + P.Y(8.5 + 3.4) + '" x2="' + P.X(5.4) + '" y2="' + P.Y(8.5 - 5.4) + '"/>';
    s += '<circle class="vz-pt2" cx="' + P.X(1) + '" cy="' + P.Y(3) + '" r="4"/>';
    s += "</g>";
    s += '<text class="vz-txt" x="' + (P.X(4.6)) + '" y="' + (P.Y(4 - 4.6) + 14) + '" text-anchor="end">x + y = 4</text>';
    s += '<text class="vz-txt" x="' + (P.X(-3.2)) + '" y="' + (P.Y(8.5 + 3.2) - 5) + '">x + y = 17/2</text>';
    s += '<text class="vz-txt" x="' + (P.X(1) + 7) + '" y="' + (P.Y(3) + 13) + '">接点 (1, 3)</text>';
    s += '<text class="vz-txt-b" x="' + (P.X(1)) + '" y="' + (P.Y(7.6)) + '" text-anchor="middle">D</text>';
    s += "</svg>";
    document.getElementById(uid + "-svg").innerHTML = s;
  };

  /* ---- 11. 2012-science-3 : region S ---- */
  V2["2012-science-3"] = function (el) {
    var uid = "v12s3";
    el.innerHTML = boxShell("図 — 領域 S",
      '<div id="' + uid + '-svg"></div>',
      "S は y ≧ x²/2 かつ x²/4 + 4y² ≦ 1/8 を満たす点全体。放物線と楕円は (±1/2, 1/8) で交わる。");
    var P = Plot(-1.05, 1.05, -0.32, 0.42, 360, 280);
    var par = P.sample(function (x) { return x * x / 2; }, -0.5, 0.5, 30);
    var arc = [];
    for (var i = 0; i <= 40; i++) {
      var th = Math.PI * 0.75 - (Math.PI / 2) * i / 40; /* from 135deg to 45deg over the top */
      arc.push([Math.cos(th) / Math.SQRT2, Math.sin(th) / (4 * Math.SQRT2)]);
    }
    /* arc currently goes (0.5,0.125)->(-0.5,0.125) over top when traversed 45->135; fix order below */
    arc = [];
    for (var j = 0; j <= 40; j++) {
      var th2 = Math.PI / 4 + (Math.PI / 2) * j / 40;
      arc.push([Math.cos(th2) / Math.SQRT2, Math.sin(th2) / (4 * Math.SQRT2)]);
    }
    var fill = par.concat(arc);
    var s = P.open();
    s += P.axes(
      [{ v: -0.5, s: "−1/2" }, { v: 0, s: "0" }, { v: 0.5, s: "1/2" }],
      [{ v: 0, s: "0" }, { v: 0.125, s: "1/8" }, { v: 0.25, s: "1/4" }], "x", "y");
    s += '<g' + P.clipAttr + ">";
    s += '<polygon class="vz-fill" points="' + P.pts(fill) + '"/>';
    s += '<path class="vz-curve" d="' + P.path(P.sample(function (x) { return x * x / 2; }, -1.05, 1.05, 80)) + '"/>';
    s += '<ellipse class="vz-curve2-el" cx="' + P.X(0) + '" cy="' + P.Y(0) + '" rx="' + (P.X(1 / Math.SQRT2) - P.X(0)) + '" ry="' + (P.Y(0) - P.Y(1 / (4 * Math.SQRT2))) + '"/>';
    s += '<circle class="vz-pt2" cx="' + P.X(0.5) + '" cy="' + P.Y(0.125) + '" r="4"/>';
    s += '<circle class="vz-pt2" cx="' + P.X(-0.5) + '" cy="' + P.Y(0.125) + '" r="4"/>';
    s += "</g>";
    s += '<text class="vz-txt-b" x="' + P.X(0) + '" y="' + (P.Y(0.155)) + '" text-anchor="middle">S</text>';
    s += '<text class="vz-txt" x="' + (P.X(0.86)) + '" y="' + (P.Y(0.36)) + '" text-anchor="end">y = x²/2</text>';
    s += '<text class="vz-txt" x="' + (P.X(-1.0)) + '" y="' + (P.Y(0.13)) + '">楕円</text>';
    s += "</svg>";
    document.getElementById(uid + "-svg").innerHTML = s;
  };

  /* ---- 12. 2016-science-4 : complex plane triangle ---- */
  V2["2016-science-4"] = function (el) {
    var uid = "v16s4";
    el.innerHTML = boxShell("図 — 複素数平面上の三角形 ABC",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-re", "z の実部", -2, 2, 0.05, 0.5) +
      sliderCtl(uid + "-im", "z の虚部", -2, 2, 0.05, 1.2) + "</div>" +
      '<p class="viz-verdict" id="' + uid + '-verdict"></p>',
      "A は 1、B は z、C は z²。点 B は図をドラッグしても動かせる。");
    var re = 0.5, im = 1.2;
    function classify(zr, zi) {
      var A = [1, 0], B = [zr, zi], C = [zr * zr - zi * zi, 2 * zr * zi];
      function sub(p, q) { return [p[0] - q[0], p[1] - q[1]]; }
      function dot(u, v) { return u[0] * v[0] + u[1] * v[1]; }
      var area2 = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]));
      if (area2 < 1e-9) return { kind: "deg", text: "3点が一直線上にあり、三角形になりません", A: A, B: B, C: C };
      var dots = [
        dot(sub(B, A), sub(C, A)),
        dot(sub(A, B), sub(C, B)),
        dot(sub(A, C), sub(B, C))
      ];
      var names = ["A", "B", "C"];
      for (var i = 0; i < 3; i++) {
        var u = [sub(B, A), sub(A, B), sub(A, C)][i], v = [sub(C, A), sub(C, B), sub(B, C)][i];
        var cos = dots[i] / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]));
        var deg = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
        if (Math.abs(deg - 90) < 0.6) return { kind: "right", text: "直角三角形（∠" + names[i] + " = 90°）", A: A, B: B, C: C };
        if (deg > 90.6) return { kind: "obtuse", text: "鈍角三角形（∠" + names[i] + " ≒ " + fmt(deg, 0) + "°）", A: A, B: B, C: C };
      }
      return { kind: "acute", text: "鋭角三角形", A: A, B: B, C: C };
    }
    function draw() {
      setVal(uid + "-re", fmt(re));
      setVal(uid + "-im", fmt(im));
      var r = classify(re, im);
      document.getElementById(uid + "-verdict").textContent =
        "z = " + fmt(re) + " + " + fmt(im) + "i , z² = " + fmt(r.C[0]) + " + " + fmt(r.C[1]) + "i → " + r.text;
      var P = Plot(-2.6, 4.6, -2.6, 2.6, 360, 300);
      var s = P.open();
      s += P.axes(ticks([-2, -1, 0, 1, 2, 3, 4]), ticks([-2, -1, 0, 1, 2]), "Re", "Im");
      s += '<g' + P.clipAttr + ">";
      s += '<polygon class="vz-fill" points="' + P.pts([r.A, r.B, r.C]) + '"/>';
      s += '<polygon class="vz-tri" points="' + P.pts([r.A, r.B, r.C]) + '"/>';
      s += '<circle class="vz-pt" cx="' + P.X(1) + '" cy="' + P.Y(0) + '" r="4.5"/>';
      s += '<circle class="vz-pt2" id="' + uid + '-ptB" cx="' + P.X(r.B[0]) + '" cy="' + P.Y(r.B[1]) + '" r="6" style="cursor:grab"/>';
      s += '<circle class="vz-pt3" cx="' + P.X(r.C[0]) + '" cy="' + P.Y(r.C[1]) + '" r="4.5"/>';
      s += "</g>";
      s += '<text class="vz-txt-b" x="' + (P.X(1) + 7) + '" y="' + (P.Y(0) + 13) + '">A(1)</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(r.B[0]) + 8) + '" y="' + (P.Y(r.B[1]) + 4) + '">B(z)</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(r.C[0]) + 8) + '" y="' + (P.Y(r.C[1]) + 4) + '">C(z²)</text>';
      s += "</svg>";
      var holder = document.getElementById(uid + "-svg");
      holder.innerHTML = s;
      var svg = holder.querySelector("svg");
      svg.addEventListener("pointerdown", function (e) {
        var d = toData(svg, e), dx = d[0] - re, dy = d[1] - im;
        if (dx * dx + dy * dy < 0.35) {
          dragOn = true;
          document.addEventListener("pointermove", docMove);
          document.addEventListener("pointerup", docUp);
          document.addEventListener("pointercancel", docUp);
          e.preventDefault();
        }
      });
    }
    var dragOn = false;
    function toData(svg, evt) {
      var rect = svg.getBoundingClientRect();
      var px = (evt.clientX - rect.left) / rect.width * 360;
      var py = (evt.clientY - rect.top) / rect.height * 300;
      var x = -2.6 + (px - 36) / (360 - 36 - 12) * (4.6 + 2.6);
      var y = 2.6 - (py - 12) / (300 - 12 - 28) * (2.6 + 2.6);
      return [x, y];
    }
    function docMove(e) {
      if (!dragOn) return;
      var holder = document.getElementById(uid + "-svg");
      var svg = holder && holder.querySelector("svg");
      if (!svg) return;
      var d = toData(svg, e);
      re = Math.max(-2, Math.min(2, Math.round(d[0] * 20) / 20));
      im = Math.max(-2, Math.min(2, Math.round(d[1] * 20) / 20));
      document.getElementById(uid + "-re").value = re;
      document.getElementById(uid + "-im").value = im;
      draw();
    }
    function docUp() {
      dragOn = false;
      document.removeEventListener("pointermove", docMove);
      document.removeEventListener("pointerup", docUp);
      document.removeEventListener("pointercancel", docUp);
    }
    onDispose(docUp);
    bindSlider(uid + "-re", function (v) { re = v; draw(); });
    bindSlider(uid + "-im", function (v) { im = v; draw(); });
    draw();
  };

  /* ---- 13. 2020-humanities-1 : cubic with b = 4a^3 ---- */
  V2["2020-humanities-1"] = function (el) {
    var uid = "v20h1";
    el.innerHTML = boxShell("図 — y = x³ − 3a²x² + 4a³（b = 4a³ の場合）",
      '<div id="' + uid + '-svg"></div><div class="viz-controls">' +
      sliderCtl(uid + "-a", "a", 0.2, 2, 0.02, 1) + "</div>",
      "曲線は (x − 2a)²(x + a) と因数分解でき、x 軸に x = 2a で接し、x = −a で交わる。塗った領域内の格子点を数える。");
    function draw(a) {
      setVal(uid + "-a", "a = " + fmt(a));
      var f = function (x) { return (x - 2 * a) * (x - 2 * a) * (x + a); };
      var ymax = 4 * a * a * a + Math.max(1, a);
      var P = Plot(-a - 1.1, 2 * a + 1.6, -Math.max(1.2, a), ymax, 360, 300);
      var region = P.sample(f, -a, 2 * a, 80).concat([[2 * a, 0], [-a, 0]]);
      var lat = [];
      for (var m = Math.floor(-a) - 1; m <= Math.ceil(2 * a) + 1; m++) {
        if (m <= -a || m >= 2 * a) continue;
        var top = f(m);
        for (var n = 1; n < top - 1e-9; n++) lat.push([m, n]);
      }
      var xt = ticks([-a, 0, a, 2 * a].map(function (v) { return Math.round(v * 100) / 100; }));
      var s = P.open();
      s += P.axes(xt, ticks([0, Math.round(ymax / 2), Math.round(ymax)]), "x", "y");
      s += '<g' + P.clipAttr + ">";
      s += '<polygon class="vz-fill" points="' + P.pts(region) + '"/>';
      s += '<path class="vz-curve" d="' + P.path(P.sample(f, P.xmin, P.xmax, 140)) + '"/>';
      lat.forEach(function (p) {
        s += '<circle class="vz-lat" cx="' + P.X(p[0]) + '" cy="' + P.Y(p[1]) + '" r="2.6"/>';
      });
      s += '<circle class="vz-pt2" cx="' + P.X(2 * a) + '" cy="' + P.Y(0) + '" r="4.5"/>';
      s += '<circle class="vz-pt2" cx="' + P.X(-a) + '" cy="' + P.Y(0) + '" r="4.5"/>';
      s += "</g>";
      s += '<text class="vz-txt" x="' + (P.X(2 * a)) + '" y="' + (P.Y(0) + 14) + '" text-anchor="middle">2a（接する）</text>';
      s += '<text class="vz-txt" x="' + (P.X(-a)) + '" y="' + (P.Y(0) + 14) + '" text-anchor="middle">−a</text>';
      s += '<text class="vz-txt-b" x="' + (P.X(P.xmax) - 6) + '" y="' + (P.Y(ymax * 0.62)) + '" text-anchor="end">領域内の格子点は ' + lat.length + " 個</text>";
      s += "</svg>";
      document.getElementById(uid + "-svg").innerHTML = s;
    }
    bindSlider(uid + "-a", draw);
    draw(1);
  };

  /* =====================================================================
     3D framework (Three.js r128, local bundle)
     math coords (x, y, z) -> three coords (x, z, y)  [z is up]
     ===================================================================== */
  function V3(x, y, z) { return new THREE.Vector3(x, z, y); }

  function make3D(el, opts) {
    opts = opts || {};
    var pal = palette();
    var holder = document.createElement("div");
    holder.className = "viz-3d";
    el.appendChild(holder);
    var W = Math.max(280, holder.clientWidth || el.clientWidth || 340);
    var H = W < 480 ? 290 : 340;
    holder.style.height = H + "px";
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.setClearColor(0x000000, 0);
    holder.appendChild(renderer.domElement);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 200);
    var dist = opts.dist || 7;
    camera.position.set(0, dist * 0.42, dist);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 0.95));
    var dl = new THREE.DirectionalLight(0xffffff, 0.55);
    dl.position.set(4, 7, 3);
    scene.add(dl);
    var root = new THREE.Group();
    var world = new THREE.Group();
    var c = opts.center || [0, 0, 0];
    world.position.copy(V3(-c[0], -c[1], -c[2]));
    root.add(world);
    scene.add(root);
    root.rotation.set(opts.rx != null ? opts.rx : -0.45, 0, opts.rz != null ? opts.rz : 0.5);
    var targetRef = world;
    function tgt() { return targetRef; }

    var dragging = false, px = 0, py = 0, idle = 0;
    var dom = renderer.domElement;
    dom.style.touchAction = "none";
    dom.style.display = "block";
    function down(e) { dragging = true; px = e.clientX; py = e.clientY; idle = 0; dom.setPointerCapture && e.pointerId != null && dom.setPointerCapture(e.pointerId); }
    function move(e) {
      if (!dragging) return;
      root.rotation.z += (e.clientX - px) * 0.008;
      root.rotation.x += (e.clientY - py) * 0.008;
      root.rotation.x = Math.max(-1.5, Math.min(1.5, root.rotation.x));
      px = e.clientX; py = e.clientY;
    }
    function up() { dragging = false; }
    dom.addEventListener("pointerdown", down);
    dom.addEventListener("pointermove", move);
    dom.addEventListener("pointerup", up);
    dom.addEventListener("pointercancel", up);
    var raf = 0, alive = true;
    function loop() {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (!dragging) { idle++; if (idle > 50) root.rotation.z += 0.0016; }
      renderer.render(scene, camera);
    }
    loop();
    function onResize() {
      var w = holder.clientWidth || W;
      if (w && Math.abs(w - W) > 4) {
        W = w; H = W < 480 ? 290 : 340;
        holder.style.height = H + "px";
        camera.aspect = W / H; camera.updateProjectionMatrix();
        renderer.setSize(W, H);
      }
    }
    window.addEventListener("resize", onResize);
    onDispose(function () {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      dom.removeEventListener("pointerdown", down);
      dom.removeEventListener("pointermove", move);
      dom.removeEventListener("pointerup", up);
      dom.removeEventListener("pointercancel", up);
      scene.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.dispose(); }); }
      });
      renderer.dispose();
      if (holder.parentNode) holder.parentNode.removeChild(holder);
    });

    function mat(color, opacity, extra) {
      var m = new THREE.MeshStandardMaterial(Object.assign({
        color: new THREE.Color(color), transparent: opacity < 1, opacity: opacity,
        roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide, depthWrite: opacity >= 0.9
      }, extra || {}));
      return m;
    }
    function addMesh(geo, color, opacity) {
      var mesh = new THREE.Mesh(geo, mat(color, opacity));
      tgt().add(mesh);
      return mesh;
    }
    function addEdges(geo, color, opacity) {
      var e = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 18),
        new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: opacity == null ? 0.9 : opacity }));
      tgt().add(e);
      return e;
    }
    function line(pts, color, opacity) {
      var g = new THREE.BufferGeometry().setFromPoints(pts.map(function (p) { return V3(p[0], p[1], p[2]); }));
      var l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: opacity == null ? 1 : opacity }));
      tgt().add(l);
      return l;
    }
    function lineLoop(pts, color, opacity) {
      var g = new THREE.BufferGeometry().setFromPoints(pts.map(function (p) { return V3(p[0], p[1], p[2]); }));
      var l = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: opacity == null ? 1 : opacity }));
      tgt().add(l);
      return l;
    }
    function face(pts, color, opacity) {
      /* convex polygon fan, math coords */
      var vs = pts.map(function (p) { return V3(p[0], p[1], p[2]); });
      var pos = [];
      for (var i = 1; i < vs.length - 1; i++) {
        pos.push(vs[0].x, vs[0].y, vs[0].z, vs[i].x, vs[i].y, vs[i].z, vs[i + 1].x, vs[i + 1].y, vs[i + 1].z);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      var mesh = new THREE.Mesh(g, mat(color, opacity));
      tgt().add(mesh);
      return mesh;
    }
    function polyhedron(verts, faces, color, opacity, edgeColor) {
      var pos = [];
      faces.forEach(function (f) {
        for (var i = 1; i < f.length - 1; i++) {
          [f[0], f[i], f[i + 1]].forEach(function (vi) {
            var v = verts[vi];
            var t = V3(v[0], v[1], v[2]);
            pos.push(t.x, t.y, t.z);
          });
        }
      });
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      var mesh = new THREE.Mesh(g, mat(color, opacity));
      tgt().add(mesh);
      addEdges(g, edgeColor || pal.ink, 0.85);
      return mesh;
    }
    function ball(p, r, color, opacity) {
      var mesh = addMesh(new THREE.SphereGeometry(r, 20, 14), color, opacity == null ? 1 : opacity);
      mesh.position.copy(V3(p[0], p[1], p[2]));
      return mesh;
    }
    function axes3(len) {
      line([[0, 0, 0], [len, 0, 0]], pal.ink2, 0.55);
      line([[0, 0, 0], [0, len, 0]], pal.ink2, 0.55);
      line([[0, 0, 0], [0, 0, len]], pal.ink2, 0.55);
    }
    /* intersection polygon of plane n.p = d with a polyhedron (verts/faces, math coords) */
    function section(verts, faces, n, d) {
      var pts = [];
      function val(p) { return n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - d; }
      function push(p) {
        for (var i = 0; i < pts.length; i++) {
          var q = pts[i];
          if (Math.abs(q[0] - p[0]) < 1e-7 && Math.abs(q[1] - p[1]) < 1e-7 && Math.abs(q[2] - p[2]) < 1e-7) return;
        }
        pts.push(p);
      }
      faces.forEach(function (f) {
        for (var i = 0; i < f.length; i++) {
          var a = verts[f[i]], b = verts[f[(i + 1) % f.length]];
          var va = val(a), vb = val(b);
          if (Math.abs(va) < 1e-9) push(a);
          if ((va < 0) !== (vb < 0)) {
            var t = va / (va - vb);
            push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
          }
        }
      });
      if (pts.length < 3) return pts;
      var cen = [0, 0, 0];
      pts.forEach(function (p) { cen[0] += p[0] / pts.length; cen[1] += p[1] / pts.length; cen[2] += p[2] / pts.length; });
      var nl = Math.hypot(n[0], n[1], n[2]);
      var nn = [n[0] / nl, n[1] / nl, n[2] / nl];
      var ref = Math.abs(nn[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      var u = [nn[1] * ref[2] - nn[2] * ref[1], nn[2] * ref[0] - nn[0] * ref[2], nn[0] * ref[1] - nn[1] * ref[0]];
      var ul = Math.hypot(u[0], u[1], u[2]); u = [u[0] / ul, u[1] / ul, u[2] / ul];
      var v = [nn[1] * u[2] - nn[2] * u[1], nn[2] * u[0] - nn[0] * u[2], nn[0] * u[1] - nn[1] * u[0]];
      pts.sort(function (p, q) {
        function ang(r) {
          var d0 = [r[0] - cen[0], r[1] - cen[1], r[2] - cen[2]];
          return Math.atan2(d0[0] * v[0] + d0[1] * v[1] + d0[2] * v[2], d0[0] * u[0] + d0[1] * u[1] + d0[2] * u[2]);
        }
        return ang(p) - ang(q);
      });
      return pts;
    }
    /* plane patch: intersection of plane with box centered cc half hh */
    function planePatch(n, d, cc, hh, color, opacity) {
      var corners = [];
      [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sy) { [-1, 1].forEach(function (sz) {
        corners.push([cc[0] + sx * hh, cc[1] + sy * hh, cc[2] + sz * hh]);
      }); }); });
      var edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
      var verts = corners, faces = edges.map(function (e) { return [e[0], e[1], e[1]]; });
      /* reuse section machinery with degenerate faces: instead compute directly */
      function val(p) { return n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - d; }
      var pts = [];
      edges.forEach(function (e) {
        var a = corners[e[0]], b = corners[e[1]], va = val(a), vb = val(b);
        if ((va < 0) !== (vb < 0)) {
          var t = va / (va - vb);
          pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        } else if (Math.abs(va) < 1e-9) pts.push(a);
      });
      if (pts.length < 3) return null;
      var cen = [0, 0, 0];
      pts.forEach(function (p) { cen[0] += p[0] / pts.length; cen[1] += p[1] / pts.length; cen[2] += p[2] / pts.length; });
      var nl = Math.hypot(n[0], n[1], n[2]), nn = [n[0] / nl, n[1] / nl, n[2] / nl];
      var ref = Math.abs(nn[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      var u = [nn[1] * ref[2] - nn[2] * ref[1], nn[2] * ref[0] - nn[0] * ref[2], nn[0] * ref[1] - nn[1] * ref[0]];
      var ul = Math.hypot(u[0], u[1], u[2]); u = [u[0] / ul, u[1] / ul, u[2] / ul];
      var v = [nn[1] * u[2] - nn[2] * u[1], nn[2] * u[0] - nn[0] * u[2], nn[0] * u[1] - nn[1] * u[0]];
      pts.sort(function (p, q) {
        function ang(r) {
          var d0 = [r[0] - cen[0], r[1] - cen[1], r[2] - cen[2]];
          return Math.atan2(d0[0] * v[0] + d0[1] * v[1] + d0[2] * v[2], d0[0] * u[0] + d0[1] * u[1] + d0[2] * u[2]);
        }
        return ang(p) - ang(q);
      });
      return face(pts, color, opacity);
    }
    function circleLine(center, r, color, seg) {
      var pts = [];
      var n = seg || 64;
      for (var i = 0; i < n; i++) {
        var t = 2 * Math.PI * i / n;
        pts.push([center[0] + r * Math.cos(t), center[1] + r * Math.sin(t), center[2]]);
      }
      return lineLoop(pts, color, 1);
    }
    return {
      scene: scene, world: world, root: root, pal: pal,
      setTarget: function (g) { targetRef = g; },
      getTarget: function () { return targetRef; },
      addMesh: addMesh, addEdges: addEdges, line: line, lineLoop: lineLoop,
      face: face, polyhedron: polyhedron, ball: ball, axes3: axes3,
      section: section, planePatch: planePatch, circleLine: circleLine,
      mat: mat
    };
  }
  function dynGroup(ctx) {
    var g = new THREE.Group();
    ctx.world.add(g);
    return {
      group: g,
      clear: function () {
        while (g.children.length) {
          var o = g.children.pop();
          g.remove(o);
          o.traverse(function (c) {
            if (c.geometry) c.geometry.dispose();
            if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach(function (m) { m.dispose(); });
          });
        }
      }
    };
  }
  /* temporarily redirect ctx adders into a dynamic group */
  function withGroup(ctx, g, fn) {
    var prev = ctx.getTarget();
    ctx.setTarget(g);
    try { fn(); } finally { ctx.setTarget(prev); }
  }

  var V3D = {};

  /* ---- 3D-1. 2004-science-5 : two spheres ---- */
  V3D["2004-science-5-3d"] = function (el) {
    var uid = "w04s5";
    el.innerHTML = boxShell("立体 — 半径1の球2つ（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-r", "中心間の距離 r", 0, 3, 0.02, 1.5) + "</div>",
      "球 A は中心 O(0,0,0)、球 B は中心 P(r,0,0)。どちらも半径1で半透明。上の図1の V(r) が2球の合併の体積。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 6.4, center: [0.75, 0, 0] });
    var pal = ctx.pal;
    var gA = new THREE.SphereGeometry(1, 40, 28);
    var mA = ctx.addMesh(gA, pal.accent, 0.42); ctx.addEdges(gA, pal.accent, 0.35);
    var dyn = dynGroup(ctx);
    function draw(r) {
      setVal(uid + "-r", "r = " + fmt(r));
      dyn.clear();
      withGroup(ctx, dyn.group, function () {
        var gB = new THREE.SphereGeometry(1, 40, 28);
        var mesh = new THREE.Mesh(gB, ctx.mat(pal.hum, 0.42));
        mesh.position.copy(V3(r, 0, 0));
        dyn.group.add(mesh);
        var eg = new THREE.LineSegments(new THREE.EdgesGeometry(gB, 24),
          new THREE.LineBasicMaterial({ color: new THREE.Color(pal.hum), transparent: true, opacity: 0.35 }));
        eg.position.copy(V3(r, 0, 0));
        dyn.group.add(eg);
        ctx.line([[0, 0, 0], [r, 0, 0]], pal.ink, 0.8);
        ctx.ball([0, 0, 0], 0.045, pal.ink, 1);
        ctx.ball([r, 0, 0], 0.045, pal.ink, 1);
      });
    }
    bindSlider(uid + "-r", draw);
    draw(1.5);
  };

  /* ---- 3D-2. 2020-science-5 : cone and plane z=1 ---- */
  V3D["2020-science-5"] = function (el) {
    var uid = "w20s5";
    el.innerHTML = boxShell("立体 — 円錐 S と平面 z = 1（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div>',
      "S は底面が z = 0 平面の半径1の円、頂点 (0,0,2) の円錐。点 A(1,0,2) を中心とする側の切り口が T の切り口。z = 1 での切り口は S が中心 O′(0,0,1)・半径 1/2、T が中心 (1/2,0,1)・半径 1/2 の円。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 6.2, center: [0.2, 0, 0.9] });
    var pal = ctx.pal;
    var coneGeo = new THREE.CylinderGeometry(0.001, 1, 2, 48, 1, true);
    var cone = ctx.addMesh(coneGeo, pal.accent, 0.4);
    cone.position.set(0, 1, 0);
    ctx.addEdges(new THREE.CylinderGeometry(0.001, 1, 2, 24, 3, true), pal.accent, 0.3).position.set(0, 1, 0);
    ctx.circleLine([0, 0, 0], 1, pal.accent);
    /* plane z=1 patch */
    ctx.face([[-1.5, -1.5, 1], [1.9, -1.5, 1], [1.9, 1.5, 1], [-1.5, 1.5, 1]], pal.ink2, 0.13);
    ctx.lineLoop([[-1.5, -1.5, 1], [1.9, -1.5, 1], [1.9, 1.5, 1], [-1.5, 1.5, 1]], pal.ink2, 0.5);
    ctx.circleLine([0, 0, 1], 0.5, pal.accent);
    ctx.circleLine([0.5, 0, 1], 0.5, pal.hum);
    ctx.ball([1, 0, 2], 0.06, pal.hum, 1);
    ctx.ball([0, 0, 1], 0.04, pal.accent, 1);
    ctx.ball([0.5, 0, 1], 0.04, pal.hum, 1);
    ctx.line([[1, 0, 2], [0.5, 0, 1]], pal.hum, 0.6);
    ctx.axes3(1.6);
  };

  /* ---- 3D-3. 2019-science-3 : octahedron-like solid + cutting plane ---- */
  V3D["2019-science-3"] = function (el) {
    var uid = "w19s3";
    el.innerHTML = boxShell("立体 — 八面体 PABCDE と切断面 α（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-p", "p（点 P は (p, 0, 2)）", 2, 4, 0.02, 3) + "</div>",
      "頂点 A(2,0,0), B(0,2,0), C(−2,0,0), D(0,−2,0), E(0,0,−2), P(p,0,2)。半透明の面が切断面 α: z = x + y − 2 で、太く示した多角形が八面体との切り口。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 8.4, center: [0, 0, 0] });
    var pal = ctx.pal;
    ctx.planePatch([-1, -1, 1], -2, [0, 0, 0], 2.9, pal.viz3, 0.16);
    var dyn = dynGroup(ctx);
    function facesOf() { return [[5, 0, 1], [5, 1, 2], [5, 2, 3], [5, 3, 0], [4, 1, 0], [4, 2, 1], [4, 3, 2], [4, 0, 3]]; }
    function draw(p) {
      setVal(uid + "-p", "p = " + fmt(p));
      dyn.clear();
      var verts = [[2, 0, 0], [0, 2, 0], [-2, 0, 0], [0, -2, 0], [0, 0, -2], [p, 0, 2]];
      var faces = facesOf();
      withGroup(ctx, dyn.group, function () {
        ctx.polyhedron(verts, faces, pal.accent, 0.34, pal.ink);
        var sec = ctx.section(verts, faces, [-1, -1, 1], -2);
        if (sec.length >= 3) {
          ctx.face(sec, pal.hum, 0.5);
          ctx.lineLoop(sec.concat([]), pal.hum, 1);
        }
        verts.forEach(function (v) { ctx.ball(v, 0.05, pal.ink, 1); });
      });
    }
    bindSlider(uid + "-p", draw);
    draw(3);
  };

  /* ---- 3D-4. 2010-science-6 : tetrahedron + moving section ---- */
  V3D["2010-science-6"] = function (el) {
    var uid = "w10s6";
    var SQ3 = Math.sqrt(3);
    el.innerHTML = boxShell("立体 — 四面体 OABC と切断面（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-t", "t", 0, 1, 0.005, 2 / 9) + '</div><p class="viz-note" id="' + uid + '-note"></p>',
      "座標は答案の設定どおり O(0,0,0), A(3,0,0), B(2,√3,0), C(1,−1/√3,2√6/3)。切断面は平面 (x + y/√3)/3 = t。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 7.6, center: [1.5, 0.3, 0.6] });
    var pal = ctx.pal;
    var verts = [[0, 0, 0], [3, 0, 0], [2, SQ3, 0], [1, -1 / SQ3, 2 * Math.sqrt(6) / 3]];
    var faces = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];
    ctx.polyhedron(verts, faces, pal.accent, 0.3, pal.ink);
    verts.forEach(function (v) { ctx.ball(v, 0.05, pal.ink, 1); });
    var dyn = dynGroup(ctx);
    function draw(t) {
      setVal(uid + "-t", "t = " + fmt(t, 3) + (Math.abs(t - 2 / 9) < 0.006 ? "（= 2/9）" : ""));
      document.getElementById(uid + "-note").textContent =
        Math.abs(t - 2 / 9) < 0.006 ? "t = 2/9 のとき、切断面は点 C を通ります。" : "";
      dyn.clear();
      withGroup(ctx, dyn.group, function () {
        ctx.planePatch([1, 1 / SQ3, 0], 3 * t, [1.5, 0.3, 0.8], 2.6, pal.viz3, 0.15);
        var sec = ctx.section(verts, faces, [1, 1 / SQ3, 0], 3 * t);
        if (sec.length >= 3) {
          ctx.face(sec, pal.hum, 0.55);
          ctx.lineLoop(sec, pal.hum, 1);
        } else if (sec.length === 2) {
          ctx.line(sec, pal.hum, 1);
        }
      });
    }
    bindSlider(uid + "-t", draw);
    draw(2 / 9);
  };

  /* ---- 3D-5. 2013-science-6 : square rotated about diagonal ---- */
  V3D["2013-science-6"] = function (el) {
    var uid = "w13s6";
    el.innerHTML = boxShell("立体 — 正方形を対角線 BD のまわりに回転（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div>',
      "正方形 A(−1,1,0), B(1,1,0), C(1,−1,0), D(−1,−1,0) を対角線 BD のまわりに回転すると、頂点を B, D とし、中心が原点で半径 √2 の円を底面とする2つの円錐を底面で合わせた立体ができる。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 6.6 });
    var pal = ctx.pal;
    var sq = [[-1, 1, 0], [1, 1, 0], [1, -1, 0], [-1, -1, 0]];
    ctx.face(sq, pal.ink2, 0.18);
    ctx.lineLoop(sq, pal.ink, 0.9);
    var dirB = V3(1, 1, 0).normalize(), dirD = V3(-1, -1, 0).normalize();
    function cone(dir, apex) {
      var h = Math.SQRT2;
      var geo = new THREE.CylinderGeometry(0.001, Math.SQRT2, h, 48, 1, true);
      var mesh = new THREE.Mesh(geo, ctx.mat(pal.accent, 0.36));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      mesh.position.copy(apex.clone().multiplyScalar(0.5));
      ctx.world.add(mesh);
      var eg = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.001, Math.SQRT2, h, 24, 1, true), 20),
        new THREE.LineBasicMaterial({ color: new THREE.Color(pal.accent), transparent: true, opacity: 0.3 }));
      eg.quaternion.copy(mesh.quaternion);
      eg.position.copy(mesh.position);
      ctx.world.add(eg);
      return mesh;
    }
    cone(dirB, V3(1, 1, 0));
    cone(dirD, V3(-1, -1, 0));
    /* base circle: center origin, radius sqrt2, in plane x + y = 0 */
    var base = [];
    var e1 = [1 / Math.SQRT2, -1 / Math.SQRT2, 0], e2 = [0, 0, 1];
    for (var i = 0; i < 72; i++) {
      var t = 2 * Math.PI * i / 72;
      base.push([
        Math.SQRT2 * (Math.cos(t) * e1[0] + Math.sin(t) * e2[0]),
        Math.SQRT2 * (Math.cos(t) * e1[1] + Math.sin(t) * e2[1]),
        Math.SQRT2 * (Math.cos(t) * e1[2] + Math.sin(t) * e2[2])
      ]);
    }
    ctx.lineLoop(base, pal.accent, 0.9);
    var ax1 = V3(1, 1, 0).multiplyScalar(1.45), ax2 = V3(-1, -1, 0).multiplyScalar(1.45);
    var axisGeo = new THREE.BufferGeometry().setFromPoints([ax2, ax1]);
    ctx.world.add(new THREE.Line(axisGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(pal.hum), transparent: true, opacity: 0.95 })));
    sq.forEach(function (v) { ctx.ball(v, 0.05, pal.ink, 1); });
  };

  /* ---- 3D-6. 2008-science-3 : regular octahedron + axis ---- */
  V3D["2008-science-3"] = function (el) {
    var uid = "w08s3";
    el.innerHTML = boxShell("立体 — 一辺1の正八面体と回転軸（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div>',
      "頂点は (±1/√2, 0, 0), (0, ±1/√2, 0), (0, 0, ±1/√2)。直線は互いに平行な2面の重心を通る回転軸で、方向は (1,1,1)。小さい球がその2面の重心。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 4.6 });
    var pal = ctx.pal;
    var a = 1 / Math.SQRT2;
    var verts = [[a, 0, 0], [-a, 0, 0], [0, a, 0], [0, -a, 0], [0, 0, a], [0, 0, -a]];
    var faces = [];
    [0, 1].forEach(function (xi) { [2, 3].forEach(function (yi) { [4, 5].forEach(function (zi) { faces.push([xi, yi, zi]); }); }); });
    ctx.polyhedron(verts, faces, pal.accent, 0.36, pal.ink);
    ctx.line([[-0.95, -0.95, -0.95], [0.95, 0.95, 0.95]], pal.hum, 1);
    ctx.ball([a / 3, a / 3, a / 3], 0.045, pal.hum, 1);
    ctx.ball([-a / 3, -a / 3, -a / 3], 0.045, pal.hum, 1);
    verts.forEach(function (v) { ctx.ball(v, 0.04, pal.ink, 1); });
  };

  /* ---- 3D-7. 2016-science-6 : segment AB of length 2 ---- */
  V3D["2016-science-6"] = function (el) {
    var uid = "w16s6";
    el.innerHTML = boxShell("立体 — 長さ2の線分 AB の運動（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-x", "A の x 座標", -1.7, 1.7, 0.02, 1) +
      sliderCtl(uid + "-y", "A の y 座標", -1.7, 1.7, 0.02, 0.5) + "</div>",
      "点 C(0,0,1) は線分 AB 上にあり、A は平面 z = 0 上、|AB| = 2。A を動かすと B は自動で決まる（x² + y² ≦ 3 の範囲で自動調整）。薄い面が z = 0 と z = 1。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 7.2, center: [0, 0, 0.7] });
    var pal = ctx.pal;
    ctx.face([[-2.2, -2.2, 0], [2.2, -2.2, 0], [2.2, 2.2, 0], [-2.2, 2.2, 0]], pal.ink2, 0.1);
    ctx.lineLoop([[-2.2, -2.2, 0], [2.2, -2.2, 0], [2.2, 2.2, 0], [-2.2, 2.2, 0]], pal.ink2, 0.45);
    ctx.face([[-1.6, -1.6, 1], [1.6, -1.6, 1], [1.6, 1.6, 1], [-1.6, 1.6, 1]], pal.viz3, 0.1);
    ctx.lineLoop([[-1.6, -1.6, 1], [1.6, -1.6, 1], [1.6, 1.6, 1], [-1.6, 1.6, 1]], pal.viz3, 0.45);
    ctx.ball([0, 0, 1], 0.06, pal.hum, 1);
    var dyn = dynGroup(ctx);
    var ax = 1, ay = 0.5;
    function draw() {
      var r2 = ax * ax + ay * ay;
      if (r2 > 3) {
        var sc = Math.sqrt(3 / r2);
        ax *= sc; ay *= sc;
        document.getElementById(uid + "-x").value = ax;
        document.getElementById(uid + "-y").value = ay;
      }
      setVal(uid + "-x", fmt(ax));
      setVal(uid + "-y", fmt(ay));
      var A = [ax, ay, 0], C = [0, 0, 1];
      var d = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      var len = Math.hypot(d[0], d[1], d[2]);
      var B = [A[0] + 2 * d[0] / len, A[1] + 2 * d[1] / len, A[2] + 2 * d[2] / len];
      dyn.clear();
      withGroup(ctx, dyn.group, function () {
        ctx.line([A, B], pal.accent, 1);
        ctx.line([A, C], pal.hum, 0.85);
        ctx.ball(A, 0.06, pal.accent, 1);
        ctx.ball(B, 0.06, pal.accent, 1);
      });
      var note = document.getElementById(uid + "-cv").parentNode.querySelector(".viz-note");
      if (note) note.innerHTML = "点 C(0,0,1) は線分 AB 上にあり、A は平面 z = 0 上、|AB| = 2。現在 A = (" + fmt(ax) + ", " + fmt(ay) + ", 0)、B = (" + fmt(B[0]) + ", " + fmt(B[1]) + ", " + fmt(B[2]) + ")。薄い面が z = 0 と z = 1。";
    }
    bindSlider(uid + "-x", function (v) { ax = v; draw(); });
    bindSlider(uid + "-y", function (v) { ay = v; draw(); });
    draw();
  };

  /* ---- 3D-8. 2003-science-3 : cone and cylinder ---- */
  V3D["2003-science-3"] = function (el) {
    var uid = "w03s3";
    el.innerHTML = boxShell("立体 — 円錐 A と円柱 B（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-t", "平面 z = t", 0, 1, 0.01, 0.5) + "</div>",
      "円錐 A は底面が z = 0 の半径2の円、頂点 (0,0,1)。円柱 B は中心軸 x = 1、半径1、0 ≦ z ≦ 1。半透明の平面が z = t。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 7.6, center: [0.4, 0, 0.45] });
    var pal = ctx.pal;
    var coneGeo = new THREE.CylinderGeometry(0.001, 2, 1, 48, 1, true);
    var cone = ctx.addMesh(coneGeo, pal.accent, 0.36);
    cone.position.set(0, 0.5, 0);
    ctx.circleLine([0, 0, 0], 2, pal.accent);
    var cylGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
    var cyl = ctx.addMesh(cylGeo, pal.hum, 0.36);
    cyl.position.set(1, 0.5, 0);
    ctx.addEdges(cylGeo, pal.hum, 0.25).position.set(1, 0.5, 0);
    ctx.circleLine([1, 0, 0], 1, pal.hum);
    ctx.circleLine([1, 0, 1], 1, pal.hum);
    var dyn = dynGroup(ctx);
    function draw(t) {
      setVal(uid + "-t", "t = " + fmt(t));
      dyn.clear();
      withGroup(ctx, dyn.group, function () {
        ctx.face([[-2.3, -2.3, t], [2.9, -2.3, t], [2.9, 2.3, t], [-2.3, 2.3, t]], pal.viz3, 0.14);
        ctx.lineLoop([[-2.3, -2.3, t], [2.9, -2.3, t], [2.9, 2.3, t], [-2.3, 2.3, t]], pal.viz3, 0.55);
        ctx.circleLine([0, 0, t], 2 * (1 - t), pal.accent);
        ctx.circleLine([1, 0, t], 1, pal.hum);
      });
    }
    bindSlider(uid + "-t", draw);
    draw(0.5);
  };

  /* ---- 3D-9. 2005-science-6 : three cylinders, r = 1 ---- */
  V3D["2005-science-6"] = function (el) {
    var uid = "w05s6";
    el.innerHTML = boxShell("立体 — 3つの円柱（r = 1）（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div>',
      "円柱は x² + y² ≦ 1（z軸方向）、z² + x² ≦ 1（y軸方向）、y² + z² ≦ 1（x軸方向）。求める立体は、はじめの2つを満たし、3つ目の内部には入らない点全体。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 5.6 });
    var pal = ctx.pal;
    var cols = [pal.accent, pal.hum, pal.viz3];
    var rots = [
      function (g) { return g; },                                   /* axis z: three Y */
      function (g) { g.rotateX(Math.PI / 2); return g; },           /* axis y: three Z */
      function (g) { g.rotateZ(Math.PI / 2); return g; }            /* axis x: three X */
    ];
    rots.forEach(function (rot, i) {
      var geo = rot(new THREE.CylinderGeometry(1, 1, 2.5, 44, 1, true));
      ctx.addMesh(geo, cols[i], 0.3);
      var eg = rot(new THREE.CylinderGeometry(1, 1, 2.5, 20, 1, true));
      ctx.addEdges(eg, cols[i], 0.3);
    });
    ctx.axes3(1.7);
  };

  /* ---- 3D-10. 2018-science-6 : ball swept along broken line ---- */
  V3D["2018-science-6"] = function (el) {
    var uid = "w18s6";
    el.innerHTML = boxShell("立体 — 折れ線に沿って球が通過する立体（ドラッグで回転）",
      '<div id="' + uid + '-cv"></div><div class="viz-controls">' +
      sliderCtl(uid + "-r", "球の半径 r", 0.5, 1, 0.01, 0.75) + "</div>",
      "折れ線 O(0,0,0) → A(1,0,0) → B(1,1,0) → C(1,1,1) に沿って半径 r の球が動くときの通過部分が V1, V2, V3（各区間がカプセル形）。薄い枠は単位立方体。");
    var ctx = make3D(document.getElementById(uid + "-cv"), { dist: 6.4, center: [0.5, 0.5, 0.5] });
    var pal = ctx.pal;
    var cubeGeo = new THREE.BoxGeometry(1, 1, 1);
    var cube = new THREE.LineSegments(new THREE.EdgesGeometry(cubeGeo),
      new THREE.LineBasicMaterial({ color: new THREE.Color(pal.ink2), transparent: true, opacity: 0.5 }));
    cube.position.copy(V3(0.5, 0.5, 0.5));
    ctx.world.add(cube);
    var path = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]];
    ctx.line(path, pal.ink, 0.9);
    path.forEach(function (p) { ctx.ball(p, 0.035, pal.ink, 1); });
    var dyn = dynGroup(ctx);
    var cols = [pal.accent, pal.hum, pal.viz3];
    function capsule(a, b, r, color) {
      var A = V3(a[0], a[1], a[2]), B = V3(b[0], b[1], b[2]);
      var dir = B.clone().sub(A);
      var len = dir.length();
      var geo = new THREE.CylinderGeometry(r, r, len, 28, 1, true);
      var mesh = new THREE.Mesh(geo, ctx.mat(color, 0.34));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      mesh.position.copy(A.clone().add(B).multiplyScalar(0.5));
      dyn.group.add(mesh);
      [A, B].forEach(function (P) {
        var sm = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18), ctx.mat(color, 0.34));
        sm.position.copy(P);
        dyn.group.add(sm);
      });
      var eg = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(r, r, len, 14, 1, true), 24),
        new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.3 }));
      eg.quaternion.copy(mesh.quaternion);
      eg.position.copy(mesh.position);
      dyn.group.add(eg);
    }
    function draw(r) {
      setVal(uid + "-r", "r = " + fmt(r));
      dyn.clear();
      for (var i = 0; i < 3; i++) capsule(path[i], path[i + 1], r, cols[i]);
    }
    bindSlider(uid + "-r", draw);
    draw(0.75);
  };

  /* =====================================================================
     Registry: problem id -> list of builder keys
     ===================================================================== */
  var REGISTRY = {
    "2004-science-5": ["2004-science-5-v", "2004-science-5-3d"],
    "2004-humanities-2": ["2004-humanities-2"],
    "2018-science-4": ["2018-science-4"],
    "2017-science-5": ["2017-science-5"],
    "2020-science-3": ["2020-science-3"],
    "2013-science-2": ["2013-science-2"],
    "2006-science-6": ["2006-science-6"],
    "2007-science-3": ["2007-science-3"],
    "2014-science-6": ["2014-science-6"],
    "2019-humanities-2": ["2019-humanities-2"],
    "2012-science-3": ["2012-science-3"],
    "2016-science-4": ["2016-science-4"],
    "2020-humanities-1": ["2020-humanities-1"],
    "2020-science-5": ["2020-science-5"],
    "2019-science-3": ["2019-science-3"],
    "2010-science-6": ["2010-science-6"],
    "2013-science-6": ["2013-science-6"],
    "2008-science-3": ["2008-science-3"],
    "2016-science-6": ["2016-science-6"],
    "2003-science-3": ["2003-science-3"],
    "2005-science-6": ["2005-science-6"],
    "2018-science-6": ["2018-science-6"]
  };
  var BUILDERS = {};
  Object.keys(V2).forEach(function (k) { BUILDERS[k] = { kind: "2d", build: V2[k] }; });
  Object.keys(V3D).forEach(function (k) { BUILDERS[k] = { kind: "3d", build: V3D[k] }; });

  function mount(id, container) {
    unmount();
    if (!container) return;
    var keys = REGISTRY[id];
    if (!keys) { container.innerHTML = ""; container.style.display = "none"; return; }
    mountedId = id;
    container.style.display = "";
    container.innerHTML = '<p class="sec-label">図 — 触って確かめる</p>';
    keys.forEach(function (k) {
      var slot = document.createElement("div");
      slot.className = "viz-slot";
      container.appendChild(slot);
      try { BUILDERS[k].build(slot); }
      catch (e) { slot.innerHTML = '<div class="viz-box"><p class="viz-note">図を表示できませんでした。</p></div>'; }
    });
  }
  function unmount() {
    runDisposers();
    mountedId = null;
  }
  window.Viz = { mount: mount, unmount: unmount, registry: REGISTRY };
})();
