/* Privacy page opening: "Ha. You think there's privacy online?", a small dance, then broken glass.
   Loaded in <head>. The policy is already in the document; with JavaScript off none of this runs.
   Skipped for reduced motion, ?plain=1, any #anchor, and after the first play in a browser session. */
(function () {
  "use strict";
  var doc = document, root = doc.documentElement;
  var RM = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var q = location.search || "";
  if (RM || /[?&]plain=1(&|$)/.test(q) || location.hash.length > 1) return;
  var KEY = "yeet-privacy-ha";
  try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, "1"); } catch (e) { /* storage blocked: play anyway */ }

  root.classList.add("ha-on");                       // covers the page until the overlay exists
  var HOLD = 4000, done = false, timer = 0;
  var failsafe = setTimeout(finish, 9000);           // never leave the policy covered

  var WORDS = ["Never", "gonna", "give", "you", "up"];
  var FIG = '<svg class="ha-fig" viewBox="0 0 120 160" aria-hidden="true" focusable="false">' +
    '<g class="ha-body">' +
      '<g class="ha-leg ha-leg-l"><path d="M60 98 L44 148" /></g>' +
      '<g class="ha-leg ha-leg-r"><path d="M60 98 L76 148" /></g>' +
      '<path class="ha-torso" d="M60 50 L60 100" />' +
      '<g class="ha-arm ha-arm-in"><path d="M60 62 L44 82 L56 92" /></g>' +
      '<g class="ha-arm ha-arm-out"><path d="M60 62 L104 50" /><circle cx="106" cy="49" r="4" /></g>' +
      '<g class="ha-head"><circle cx="60" cy="32" r="16" /><path class="ha-cap" d="M43 28 Q60 10 77 28 Z" /></g>' +
    '</g>' +
    '<ellipse class="ha-shadow" cx="60" cy="152" rx="28" ry="4" />' +
    '</svg>';

  function build() {
    if (done) return;
    var o = doc.createElement("div");
    o.className = "ha";
    o.id = "ha";
    var words = WORDS.map(function (w, i) { return '<span style="--i:' + i + '">' + w + "</span>"; }).join(" ");
    o.innerHTML = '<div class="ha-in">' +
      '<p class="ha-line">Ha. You think there’s privacy online?</p>' +
      FIG +
      '<p class="ha-words" aria-hidden="true">' + words + "</p>" +
      "</div>" +
      '<button class="ha-skip" type="button">Skip</button>';
    doc.body.appendChild(o);
    o.querySelector(".ha-skip").addEventListener("click", finish);
    doc.addEventListener("keydown", onKey);
    root.classList.add("ha-up");
    timer = setTimeout(breakGlass, HOLD);
  }
  function onKey(e) { if (e.key === "Escape") finish(); }

  // paint the overlay as it looks now, for the shards to carry
  function paint(o, W, H, dpr) {
    var c = doc.createElement("canvas");
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    var ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#06071C"; ctx.fillRect(0, 0, W, H);
    var rg = ctx.createRadialGradient(W, H * .2, 0, W, H * .2, Math.max(W * .8, H * .7));
    rg.addColorStop(0, "rgba(36,48,255,.85)"); rg.addColorStop(.5, "rgba(36,48,255,.3)"); rg.addColorStop(1, "rgba(36,48,255,0)");
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    function text(el, color) {
      if (!el) return;
      var cs = getComputedStyle(el), r = el.getBoundingClientRect();
      ctx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      ctx.fillStyle = color || cs.color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if ("letterSpacing" in ctx) ctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
      var lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.1;
      var words = el.textContent.split(/\s+/), lines = [], cur = "";
      words.forEach(function (w) { var t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > r.width && cur) { lines.push(cur); cur = w; } else cur = t; });
      if (cur) lines.push(cur);
      var y0 = r.top + r.height / 2 - (lines.length - 1) * lh / 2;
      lines.forEach(function (l, i) { ctx.fillText(l, r.left + r.width / 2, y0 + i * lh); });
    }
    text(o.querySelector(".ha-line"));
    text(o.querySelector(".ha-words"), "#FFE03A");
    var fig = o.querySelector(".ha-fig");
    if (fig) {
      var r = fig.getBoundingClientRect(), s = r.width / 120;
      ctx.save(); ctx.translate(r.left, r.top); ctx.scale(s, s);
      ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 7; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      [[60, 98, 44, 148], [60, 98, 76, 148], [60, 50, 60, 100], [60, 62, 104, 50]].forEach(function (l) { ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); });
      ctx.moveTo(60, 62); ctx.lineTo(44, 82); ctx.lineTo(56, 92);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(60, 32, 16, 0, 6.283); ctx.stroke();
      ctx.fillStyle = "#FFE03A"; ctx.beginPath(); ctx.moveTo(43, 28); ctx.quadraticCurveTo(60, 10, 77, 28); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    return c;
  }

  function breakGlass() {
    var o = doc.getElementById("ha");
    if (done || !o) return;
    var S = window.YeetShatter;
    if (!S) { finish(); return; }
    var W = window.innerWidth, H = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, W < 600 ? 2 : 1.5);
    var fig = o.querySelector(".ha-fig"), fr = fig ? fig.getBoundingClientRect() : null;
    var ox = fr ? fr.left + fr.width / 2 : W / 2, oy = fr ? fr.top + fr.height * .4 : H / 2;
    var snap;
    try { snap = paint(o, W, H, dpr); } catch (e) { finish(); return; }
    o.classList.add("ha-hit");
    S.play(snap, ox, oy, W, H, dpr, { onBreak: finish });
  }

  function finish() {
    if (done) return;
    done = true;
    clearTimeout(timer); clearTimeout(failsafe);
    doc.removeEventListener("keydown", onKey);
    var o = doc.getElementById("ha");
    if (o) o.remove();
    root.classList.remove("ha-on", "ha-up");
    root.classList.add("ha-done");
    var sc = doc.getElementById("scroller");
    if (sc) sc.scrollTop = 0;
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", build); else build();
})();
