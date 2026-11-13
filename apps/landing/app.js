(function () {
  "use strict";
  var UI = window.YeetUI;
  var doc = document, root = doc.documentElement;
  var RM = UI.reduced;
  var params = new URLSearchParams(location.search);
  var startState = params.get("state");            // "yeet" opens the manual; "skeet" breaks the page
  var freezeAt = params.has("at") ? Math.max(0, +params.get("at") || 0) : null;   // with state=skeet: hold the break at this many ms
  function $(s, r) { return (r || doc).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }

  UI.init(doc);

  // ---------- the wheel behind the page: the in-chat XP wheel, muted, spinning itself every few seconds ----------
  // One slice per XP value the daily spin can pay (base 5 plus each bonus in the contract's x-yeet-spin table).
  var XP = [5, 7, 10, 12, 14, 17, 20, 24, 29, 36, 45];
  var SKIN = [
    { color: "#FFE03A", deep: "#B88A00", ink: "#0F1240" },
    { color: "#2430FF", deep: "#12189A", ink: "#FFFFFF" },
    { color: "#EEF0FF", deep: "#9EA6E8", ink: "#0F1240" },
    { color: "#1820C4", deep: "#0C1070", ink: "#FFFFFF" },
    { color: "#4A55FF", deep: "#1D27B8", ink: "#FFFFFF" }
  ];
  var holder = $("#xp-wheel"), wheel = null;
  if (holder && window.YeetWheel) {
    try {
      wheel = window.YeetWheel.createWheel(holder, {
        slices: XP.map(function (xp, i) {
          var c = i === 5 ? { color: "#22E27A", deep: "#0B8742", ink: "#0F1240" } : i === 10 ? { color: "#FF4D8D", deep: "#A8194F", ink: "#0F1240" } : SKIN[i % SKIN.length];
          return { label: "+" + xp, sub: "XP", color: c.color, deep: c.deep, ink: c.ink, tier: xp === 45 ? 5 : 0 };
        }),
        sound: false,
        ambient: false,
        cssBulbs: true,
        // a longer gap than before: each stop holds about 2.5 s more for the coin rain and the XP count
        idle: RM || freezeAt !== null ? 0 : 16500,
        labels: "level",
        hubLabel: "XP",
        onStopped: function (slice) { coinRain(); countXP(XP[slice]); }
      });
    } catch (e) { wheel = null; /* the page reads the same without its background */ }
  }
  // ---------- each stop: meme coin logos burst out of the hub and rain down (capped, transform-only) ----------
  var rainLive = 0;
  function coinRain() {
    var C = window.YeetCoins, hub = $("#xp-wheel .wheel-hub");
    if (RM || !C || !hub || doc.hidden || rainLive) return;
    var r = hub.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    var keys = Object.keys(C), n = window.innerWidth < 600 ? 14 : 20, cx = r.left + r.width / 2, cy = r.top + r.height / 2, H = window.innerHeight;
    for (var i = 0; i < n; i++) {
      var img = doc.createElement("img");
      img.className = "coin-drop"; img.alt = ""; img.src = C[keys[i % keys.length]];
      doc.body.appendChild(img); rainLive++;
      var a = -Math.PI / 2 + UI.rnd(-1.25, 1.25), sp = UI.rnd(90, 230), dx = Math.cos(a) * sp, up = Math.sin(a) * sp - UI.rnd(30, 110);
      var fall = H - cy + UI.rnd(60, 160), drift = dx * UI.rnd(1.3, 1.9), rot = UI.rnd(-540, 540), s = UI.rnd(.7, 1.15);
      var anim = img.animate([
        { transform: "translate3d(" + cx + "px," + cy + "px,0) scale(.2) rotate(0deg)", opacity: 0 },
        { transform: "translate3d(" + (cx + dx) + "px," + (cy + up) + "px,0) scale(" + s + ") rotate(" + rot * .3 + "deg)", opacity: 1, offset: .22, easing: "cubic-bezier(.3,0,.8,.4)" },
        { transform: "translate3d(" + (cx + drift) + "px," + (cy + fall) + "px,0) scale(" + s + ") rotate(" + rot + "deg)", opacity: .9 }
      ], { duration: UI.rnd(1700, 2400), delay: i * 28, easing: "cubic-bezier(.2,.7,.4,1)", fill: "both" });
      anim.onfinish = (function (el) { return function () { el.remove(); rainLive--; }; })(img);
    }
  }
  // ---------- the XP count: the number winds up, rises and lands (Marlin's spin result) ----------
  function countXP(base) {
    var res = $("#spinResult");
    if (!res || !base) return;
    var total = Math.round(base * 1.4);
    res.innerHTML = '<span data-xp>+0</span> XP<small>' + base + ' XP × 1.4 streak bonus.</small>';
    res.getAnimations && res.getAnimations().forEach(function (a) { a.cancel(); });
    if (!RM) {
      res.animate([{ opacity: 0, transform: "translate3d(-16px,26px,0) skewX(-10deg) scale(.7)" }, { opacity: 1, transform: "scale(1.08)", offset: .6 }, { opacity: 1, transform: "none" }], { duration: 700, easing: "cubic-bezier(.2,.9,.15,1.25)" });
      var xp = res.querySelector("[data-xp]"), t0 = performance.now();
      (function step(now) { var k = Math.min(1, (now - t0) / 800); xp.textContent = "+" + Math.round(total * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); })(t0);
      for (var j = 0; j < 10; j++) setTimeout(function () { window.__yeetSparkle && window.__yeetSparkle(res); }, j * 90);
    } else res.querySelector("[data-xp]").textContent = "+" + total;
  }
  function spinWheel() {
    if (!wheel || RM) return;
    try { if (wheel.start(1250, true)) wheel.land(Math.floor(Math.random() * XP.length)); } catch (e) { /* decorative */ }
  }

  // ---------- scenes ----------
  var ask = $("#ask"), how = $("#how");
  function enter(scene) {
    $$(".yw, .rv", scene).forEach(function (el, i) { el.style.setProperty("--i", i); });
    void scene.offsetWidth;
    scene.classList.add("in");
  }
  // the document scrolls: positions are page coordinates
  function pageTop(el) { return el.getBoundingClientRect().top + (window.pageYOffset || root.scrollTop || 0); }
  function scrollToEl(el, instant) {
    var top = pageTop(el);
    try { window.scrollTo({ top: top, behavior: instant || RM ? "auto" : "smooth" }); } catch (e) { window.scrollTo(0, top); }
  }
  function toHow(instant) {
    if (!how) return;
    scrollToEl(how, instant);
    var h = $("#how-h");
    if (h && !instant) setTimeout(function () { try { h.focus({ preventScroll: true }); } catch (e) { /* older engines */ } }, RM ? 0 : 700);
  }

  // the entrance motion below the fold is marlin.js (ported from the Marlin entry)
  var IO = window.IntersectionObserver;

  // "win?" twinkles now and then; the hero lands it with a burst of stars
  var winWord = $("#ask-h .yw.em");
  if (winWord && !RM) {
    [[12, 8, 14, 3.6, .4], [78, -4, 11, 4.4, 1.9], [96, 52, 9, 5.2, 3.1], [40, 70, 10, 4.8, 2.4]].forEach(function (t, i) {
      var s = doc.createElement("i");
      s.className = "tw";
      s.style.cssText = "--x:" + t[0] + "%;--y:" + t[1] + "%;--s:" + t[2] + "px;--t:" + t[3] + "s;--dl:" + (t[4] + 1.6) + "s;--c:" + (i % 2 ? "#FFFFFF" : "#FFE03A");
      winWord.appendChild(s);
    });
    setTimeout(function () { var r = winWord.getBoundingClientRect(); if (r.width) UI.burst(r.left + r.width / 2, r.top + r.height / 2, UI.GOLD, 14, 90); }, 1250);
  }
  // the YEET and SKEET buttons on the hero shimmer once as they land
  if (!RM) setTimeout(function () { $$("#ask .btn").forEach(function (b, i) { setTimeout(function () { UI.glint(b); }, i * 260); }); }, 2050);

  // ---------- chat input: types a prompt, "@yeet" turns into a chip, sends, the text drops away ----------
  var PROMPTS = ["@yeet me a win", "@yeet 20 USDC into WIF", "@yeet spin the wheel", "@yeet show my coins"];
  var typed = $("#typed"), send = $("#send"), composing = false;
  // the typing only runs while its sheet is on screen, and waits while the reader scrolls
  var compVis = !window.IntersectionObserver, compWait = null;
  function composerVisible(v) { compVis = v; if (v && compWait) { var f = compWait; compWait = null; f(); } }
  function later(fn, ms) {
    setTimeout(function run() {
      if (!compVis) { compWait = fn; return; }
      if (root.classList.contains("scrolling")) { setTimeout(run, 200); return; }
      fn();
    }, ms);
  }
  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
  function render(s, caret) {
    var chip = s.length > 5;
    typed.innerHTML = (chip ? '<span class="mention">' + s.slice(0, 5) + "</span> " + esc(s.slice(6)) : esc(s)) + (caret ? '<span class="caret"></span>' : "");
    if (chip) { var m = typed.firstChild; if (render.done) m.style.animation = "none"; render.done = true; }
  }
  function startComposer() {
    if (composing || !typed) return;
    composing = true;
    if (RM) { render.done = true; render(PROMPTS[0], false); return; }
    var li = 0;
    (function type() {
      var s = PROMPTS[li++ % PROMPTS.length], i = 0;
      typed.classList.remove("out");
      render.done = false;
      render("", true);
      (function step() {
        i++;
        render(s.slice(0, i), true);
        if (i < s.length) { later(step, i === 6 ? 420 : UI.rnd(55, 120)); return; }
        later(function () {
          send.classList.add("go");
          setTimeout(function () {
            send.classList.remove("go");
            typed.classList.add("out");
            later(type, 520);
          }, 420);
        }, 1700);
      })();
    })();
  }

  // ---------- SKEET: glass ----------
  var broken = false;
  function paintDom(ctx) {
    // the parts of the page that sit above the ground: type and buttons, drawn from the same outlines
    $$(".top .logo img").forEach(function (img) {
      var r = img.getBoundingClientRect();
      try { if (img.complete && img.naturalWidth) ctx.drawImage(img, r.left, r.top, r.width, r.height); } catch (e) { /* skip */ }
    });
    $$("#ask .btn").forEach(function (b) {
      var r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      ctx.fillStyle = cs.getPropertyValue("--f0").trim() || "#FFE03A";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(r.left, r.top, r.width, r.height, 22); else ctx.rect(r.left, r.top, r.width, r.height);
      ctx.fill();
    });
    $$("#ask svg").forEach(function (svg) {
      var p = svg.querySelector("path"); if (!p) return;
      var r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
      if (!r.width || !vb.width) return;
      var k = r.width / vb.width;
      ctx.save();
      ctx.translate(r.left - vb.x * k, r.top - vb.y * k);
      ctx.scale(k, k);
      ctx.fillStyle = svg.closest(".em") ? "#FFE03A" : svg.closest(".btn") ? "#0F1240" : "#FFFFFF";
      try { ctx.fill(new Path2D(p.getAttribute("d"))); } catch (e) { /* skip */ }
      ctx.restore();
    });
  }
  function snapshot(W, H, dpr) {
    var c = doc.createElement("canvas");
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    var ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#06071C"; ctx.fillRect(0, 0, W, H);
    var rg = ctx.createRadialGradient(W, H * .52, 0, W, H * .52, Math.max(W * .7, H * .8));
    rg.addColorStop(0, "rgba(36,48,255,.98)"); rg.addColorStop(.45, "rgba(36,48,255,.5)"); rg.addColorStop(.8, "rgba(36,48,255,0)");
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    var rotor = $(".wheel-rotor"), face = rotor && rotor.querySelector("canvas");
    if (rotor && face && wheel) {
      var r = rotor.getBoundingClientRect(), size = rotor.offsetWidth;
      ctx.save();
      ctx.translate(r.left + r.width / 2, r.top + r.height / 2);
      ctx.rotate(wheel.rotation() * Math.PI / 180);
      try { ctx.drawImage(face, -size / 2, -size / 2, size, size); } catch (e) { /* skip */ }
      ctx.restore();
    }
    var lg = ctx.createLinearGradient(0, 0, W, 0);
    // the same scrim stops as styles.css, phone and desktop
    (W < 900 ? [[0, 1], [.4, .95], [.7, .75], [.92, .3], [1, 0]] : [[0, 1], [.3, .95], [.58, .55], [.86, .08], [1, 0]]).forEach(function (st) { lg.addColorStop(st[0], "rgba(6,7,28," + st[1] + ")"); });
    ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    if (how) {
      var hr = how.getBoundingClientRect();
      if (hr.top < H) { ctx.fillStyle = "#F4F5FF"; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(0, hr.top, W, H - hr.top + 40, [28, 28, 0, 0]); else ctx.rect(0, hr.top, W, H - hr.top); ctx.fill(); }
    }
    paintDom(ctx);
    return c;
  }
  function makeShards(ox, oy, W, H) {
    var far = Math.max(Math.hypot(ox, oy), Math.hypot(W - ox, oy), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy));
    var rays = W < 600 ? 11 : 14, rings = [.07, .17, .32, .52, .78, 1.12];
    var a0 = Math.random() * 6.283, V = [];
    for (var i = 0; i < rays; i++) {
      var a = a0 + (i + UI.rnd(-.28, .28)) / rays * 6.283, col = [[ox, oy]];
      for (var j = 0; j < rings.length; j++) {
        var rr = rings[j] * far * (j === rings.length - 1 ? 1 : UI.rnd(.84, 1.16));
        col.push([ox + Math.cos(a) * rr, oy + Math.sin(a) * rr]);
      }
      V.push(col);
    }
    var shards = [];
    function add(pts) {
      var cx = 0, cy = 0;
      pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
      cx /= pts.length; cy /= pts.length;
      var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      pts.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
      if (maxX < 0 || maxY < 0 || minX > W || minY > H) return;
      var dist = Math.hypot(cx - ox, cy - oy), ang = Math.atan2(cy - oy, cx - ox);
      shards.push({
        pts: pts.map(function (p) { return [p[0] - cx, p[1] - cy]; }), cx: cx, cy: cy,
        box: [Math.max(0, minX), Math.max(0, minY), Math.min(W, maxX), Math.min(H, maxY)],
        delay: 30 + dist / far * 260 + UI.rnd(0, 90),
        vx: Math.cos(ang) * UI.rnd(60, 260) * (1 - dist / far * .6), vy: Math.sin(ang) * UI.rnd(60, 220) * (1 - dist / far * .6) - UI.rnd(20, 120),
        spin: UI.rnd(-2.6, 2.6), flip: UI.rnd(1.6, 4.2), axis: UI.rnd(0, 3.14), dist: dist
      });
    }
    for (var m = 0; m < rays; m++) {
      var A = V[m], B = V[(m + 1) % rays];
      for (var n = 0; n < rings.length; n++) {
        if (n === 0) { add([A[0], A[1], B[1]]); continue; }
        if (n < 3) { add([A[n], B[n], B[n + 1], A[n + 1]]); continue; }
        if (Math.random() < .5) { add([A[n], B[n], B[n + 1]]); add([A[n], B[n + 1], A[n + 1]]); }
        else { add([A[n], B[n], A[n + 1]]); add([B[n], B[n + 1], A[n + 1]]); }
      }
    }
    shards.sort(function (a, b) { return b.dist - a.dist; });
    var cross = V.map(function (col) { return col.map(function (p, k) { return Math.random() < (k < 3 ? .8 : .45); }); });
    return { shards: shards, V: V, far: far, cross: cross };
  }
  function shatter(ox, oy) {
    if (broken) return;
    broken = true;
    var theme = $('meta[name="theme-color"]');
    function white() {
      root.classList.add("gone");
      if (theme) theme.setAttribute("content", "#FFFFFF");
      var poor = doc.createElement("p");
      poor.className = "poor";
      poor.appendChild(doc.createTextNode("Have fun staying poor."));
      var back = doc.createElement("a");
      back.className = "poor-back";
      back.href = location.pathname;
      back.textContent = "wait, I don't want to be poor!";
      back.addEventListener("click", function (e) { e.preventDefault(); location.href = location.pathname; });
      poor.appendChild(back);
      doc.body.appendChild(poor);
    }
    if (RM) { white(); return; }
    var W = window.innerWidth, H = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, W < 600 ? 2 : 1.5);
    var snap = snapshot(W, H, dpr);
    var cv = doc.createElement("canvas");
    cv.id = "shatter"; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.setAttribute("aria-hidden", "true");
    doc.body.appendChild(cv);
    var ctx = cv.getContext("2d");
    var G = makeShards(ox, oy, W, H), CRACK = 190, FALL = 1500, GRAV = 1500;
    root.classList.add("hit");

    function cracks(p, alpha) {
      // rays run out from the tap; the cross lines appear as the front passes them
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      [[5, "rgba(190,205,255," + (.22 * alpha) + ")"], [1.3, "rgba(255,255,255," + (.95 * alpha) + ")"]].forEach(function (pass) {
        ctx.lineWidth = pass[0]; ctx.strokeStyle = pass[1];
        ctx.beginPath();
        var reach = p * 6.2;
        G.V.forEach(function (col, i) {
          ctx.moveTo(col[0][0], col[0][1]);
          for (var j = 1; j < col.length; j++) {
            if (j <= reach) ctx.lineTo(col[j][0], col[j][1]);
            else if (j - 1 < reach) { var f = reach - (j - 1); ctx.lineTo(col[j - 1][0] + (col[j][0] - col[j - 1][0]) * f, col[j - 1][1] + (col[j][1] - col[j - 1][1]) * f); break; }
            else break;
          }
          var nx = G.V[(i + 1) % G.V.length];
          for (var k = 1; k < col.length && k <= reach; k++) { if (!G.cross[i][k]) continue; ctx.moveTo(col[k][0], col[k][1]); ctx.lineTo(nx[k][0], nx[k][1]); }
        });
        ctx.stroke();
      });
    }
    function frame(t) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (t < CRACK) { cracks(t / CRACK, 1); return true; }
      if (!root.classList.contains("gone")) { white(); root.classList.remove("hit"); }
      var u = t - CRACK, alive = false;
      for (var i = 0; i < G.shards.length; i++) {
        var s = G.shards[i], v = Math.max(0, u - s.delay) / 1000;
        var x = s.cx + s.vx * v, y = s.cy + s.vy * v + .5 * GRAV * v * v;
        if (y - 200 > H || u > FALL) continue;
        alive = true;
        var fl = Math.cos(s.flip * v * 2.2), a = v > .75 ? Math.max(0, 1 - (v - .75) / .45) : 1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(x, y);
        ctx.rotate(s.spin * v);
        ctx.rotate(s.axis); ctx.scale(1, v ? Math.max(.08, Math.abs(fl)) : 1); ctx.rotate(-s.axis);
        ctx.beginPath();
        ctx.moveTo(s.pts[0][0], s.pts[0][1]);
        for (var k = 1; k < s.pts.length; k++) ctx.lineTo(s.pts[k][0], s.pts[k][1]);
        ctx.closePath();
        ctx.save();
        ctx.clip();
        var b = s.box;
        if (b[2] > b[0] && b[3] > b[1]) ctx.drawImage(snap, b[0] * dpr, b[1] * dpr, (b[2] - b[0]) * dpr, (b[3] - b[1]) * dpr, b[0] - s.cx, b[1] - s.cy, b[2] - b[0], b[3] - b[1]);
        if (v) { ctx.fillStyle = "rgba(255,255,255," + (.34 * (1 - Math.abs(fl))).toFixed(3) + ")"; ctx.fill(); }
        ctx.restore();
        ctx.lineWidth = 1.2; ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.stroke();
        ctx.restore();
      }
      if (u < 90) { ctx.globalAlpha = 1; ctx.fillStyle = "rgba(255,255,255," + (.75 * (1 - u / 90)).toFixed(3) + ")"; ctx.fillRect(0, 0, W, H); }
      return alive;
    }
    if (freezeAt !== null) { frame(freezeAt); return; }
    var t0 = performance.now();
    (function tick(now) {
      if (frame(now - t0)) requestAnimationFrame(tick); else cv.remove();
    })(t0);
  }

  // ---------- wiring ----------
  var goYeet = $("#go-yeet"), goSkeet = $("#go-skeet");
  if (goYeet) goYeet.addEventListener("click", function (e) {
    UI.pressBurst(e, goYeet);
    toHow(false);
    setTimeout(spinWheel, RM ? 0 : 600);
  });
  var sideYeet = $("#side-yeet"), sideSkeet = $("#side-skeet");
  if (sideYeet) sideYeet.addEventListener("click", function (e) {
    UI.pressBurst(e, sideYeet);
    var go = $("#go");
    if (go) scrollToEl(go, false);
  });
  if (sideSkeet) sideSkeet.addEventListener("click", function (e) {
    var r = sideSkeet.getBoundingClientRect();
    shatter(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2);
  });
  if (goSkeet) goSkeet.addEventListener("click", function (e) {
    var r = goSkeet.getBoundingClientRect();
    shatter(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2);
  });
  doc.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-press], .btn.act");
    if (b) { UI.pressBurst(e, b); UI.glint(b); }
  });

  var copyBtn = $("#copy-url"), status = $("#status");
  if (copyBtn) {
    var label = copyBtn.querySelector(".cpt"), timer;
    copyBtn.addEventListener("click", function (e) {
      UI.copy(copyBtn.getAttribute("data-copy")).then(function (ok) {
        clearTimeout(timer);
        copyBtn.classList.toggle("done", ok);
        if (!ok) {
          // the clipboard said no: select the link so a long-press copies it
          var url = copyBtn.querySelector(".url"), sel = window.getSelection && window.getSelection();
          if (url && sel) try { sel.selectAllChildren(url); } catch (err) { /* nothing to select with */ }
        }
        if (label) label.textContent = ok ? label.dataset.done : "Selected";
        if (status) status.textContent = ok ? "Copied chatgpt.yeet.win" : "Link selected. Copy it from the menu.";
        if (ok) { var r = copyBtn.getBoundingClientRect(); UI.burst(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2, UI.GOLD, 10, 50); }
        if (ok && done < 1) { setDone(1); reveal(2); }
        timer = setTimeout(function () {
          copyBtn.classList.remove("done");
          if (label) label.textContent = label.dataset.idle;
        }, 2200);
      });
    });
  }

  // ---------- three steps: each one opens when the one before it is done ----------
  var KEY = "yeet-steps";
  var done = 0;
  try { done = Math.max(0, Math.min(3, parseInt(localStorage.getItem(KEY), 10) || 0)); } catch (e) { done = 0; }
  if (params.has("step")) done = Math.max(0, Math.min(3, (+params.get("step") || 1) - 1));
  var stepEls = $$("#steps .st");
  function paintSteps() {
    stepEls.forEach(function (li, i) {
      var off = i > done && i > 0, isDone = i < done && i < stepEls.length - 1;
      li.classList.toggle("off", off);
      li.classList.toggle("done", isDone);
      $$("button, a", li).forEach(function (c) { if (off) { c.setAttribute("tabindex", "-1"); c.setAttribute("aria-disabled", "true"); } else { c.removeAttribute("tabindex"); c.removeAttribute("aria-disabled"); } });
      if (off) li.setAttribute("inert", ""); else li.removeAttribute("inert");
    });
    paintCta();
  }
  function setDone(n) {
    if (n <= done) return;
    done = n;
    try { localStorage.setItem(KEY, String(done)); } catch (e) { /* private mode: this visit only */ }
    paintSteps();
  }
  function reveal(n) {
    var li = stepEls[n - 1];
    if (!li) return;
    setTimeout(function () { try { li.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" }); } catch (e) { li.scrollIntoView(); } }, RM ? 0 : 350);
  }

  // the copy button sparkles while it is the thing to press: gold stars on its top and bottom edges, CSS only
  if (!RM && copyBtn) [[14, -8, 9, 5.4, .2], [62, -10, 7, 6.2, 2.1], [36, 92, 8, 5.8, 3.4], [88, 88, 10, 6.6, 1.2]].forEach(function (t, i) {
    var s = doc.createElement("i");
    s.className = "tw";
    s.setAttribute("aria-hidden", "true");
    s.style.cssText = "--x:" + t[0] + "%;--y:" + t[1] + "%;--s:" + t[2] + "px;--t:" + t[3] + "s;--dl:" + t[4] + "s;--c:" + (i % 2 ? "#FFFFFF" : "#FFE03A");
    copyBtn.appendChild(s);
  });

  // ---------- add-to-ChatGPT modal ----------
  var modal = $("#add-modal"), card = modal && $(".modal-card", modal), openGpt = $("#open-gpt"), addBtn = $("#add-btn"), lastFocus = null, opened = false;
  function focusables() { return $$('a[href], button:not([disabled])', card).filter(function (el) { return el.offsetParent !== null; }); }
  function loadVideo() {
    var box = $("#vid");
    if (!box || box.querySelector("video")) return;
    var v = doc.createElement("video");
    v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
    v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-label", "Adding YEET in ChatGPT");
    v.addEventListener("loadeddata", function () { box.classList.add("has-video"); try { v.play(); } catch (e) { /* stays on its first frame */ } });
    v.addEventListener("error", function () { v.remove(); });
    v.src = "/media/add-to-chatgpt.mp4";
    box.insertBefore(v, box.firstChild);
  }
  function openModal() {
    if (!modal) return;
    lastFocus = doc.activeElement;
    // every opening starts fresh: the big button opens ChatGPT again
    opened = false;
    if (openGpt) { openGpt.textContent = "Open ChatGPT"; openGpt.target = "_blank"; openGpt.removeAttribute("role"); }
    modal.hidden = false;
    loadVideo();
    void modal.offsetWidth;
    modal.classList.add("open");
    setTimeout(function () { try { (openGpt || card).focus(); } catch (e) { /* no focus */ } }, 30);
  }
  function closeModal() {
    if (!modal || modal.hidden) return;
    modal.classList.remove("open");
    setTimeout(function () { modal.hidden = true; }, RM ? 0 : 320);
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    if (done < 2) { setDone(2); reveal(3); }
  }
  if (addBtn) addBtn.addEventListener("click", openModal);
  if (modal) {
    $$("[data-close]", modal).forEach(function (el) { el.addEventListener("click", closeModal); });
    modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); closeModal(); return; }
      if (e.key !== "Tab") return;
      var f = focusables(); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }
  if (openGpt) openGpt.addEventListener("click", function (e) {
    if (opened) { e.preventDefault(); closeModal(); return; }
    opened = true;
    setTimeout(function () { openGpt.textContent = "I'm done"; openGpt.removeAttribute("target"); openGpt.setAttribute("role", "button"); }, 60);
  });
  var startBtn = $("#start-btn");
  if (startBtn) startBtn.addEventListener("click", function () { setDone(3); });

  // ---------- the sticky call to action: the current step's action ----------
  var cta = $("#cta"), ctaT = $("#cta-t"), pastFold = false, stepsSeen = false, footSeen = false;
  function paintCta() {
    if (!cta) return;
    var lbl = done < 1 ? "Copy YEET's address" : done < 2 ? "Add YEET to ChatGPT" : "Let's start winning";
    if (ctaT) ctaT.textContent = lbl;
    if (done >= 2) { cta.href = startBtn ? startBtn.href : "#steps"; cta.target = "_blank"; cta.rel = "noopener noreferrer"; } else { cta.href = "#steps"; cta.removeAttribute("target"); }
    var on = pastFold && !stepsSeen && !footSeen && !(modal && !modal.hidden) && !broken;
    cta.classList.toggle("on", on);
    cta.setAttribute("aria-hidden", on ? "false" : "true");
    if (on) cta.removeAttribute("tabindex"); else cta.setAttribute("tabindex", "-1");
  }
  if (cta) cta.addEventListener("click", function (e) {
    if (done < 1) { e.preventDefault(); copyBtn.click(); return; }
    if (done < 2) { e.preventDefault(); openModal(); return; }
    setDone(3);
  });
  // ---------- decoration rests off screen and while the reader scrolls ----------
  var glintDefs = doc.querySelector("body > svg"), climb = $("#climb"), smilOn = true;
  function syncSmil() {
    // the "win?" shimmer is an SVG gradient animation: CSS cannot pause it, so it pauses with the hero
    var on = !pastFold && !root.classList.contains("scrolling");
    if (!glintDefs || !glintDefs.pauseAnimations || on === smilOn) return;
    smilOn = on;
    try { if (on) glintDefs.unpauseAnimations(); else glintDefs.pauseAnimations(); } catch (e) { /* no SMIL */ }
  }
  function replayClimb() {
    if (!climb || RM) return;
    climb.classList.remove("play"); void climb.offsetWidth; climb.classList.add("play");
  }
  if (climb) climb.classList.add("play");
  var scrollT = 0;
  window.addEventListener("scroll", function () {
    if (!scrollT) { root.classList.add("scrolling"); syncSmil(); } else clearTimeout(scrollT);
    scrollT = setTimeout(function () { scrollT = 0; root.classList.remove("scrolling"); syncSmil(); }, 160);
  }, { passive: true });
  var wheelOn = true;
  if (IO) {
    // each block pauses its loops while it is off screen; the chat row also gates the typing and the wheel's idle spins
    var chatRow = $(".chat-row");
    var hIO = new IO(function (es) {
      es.forEach(function (e) {
        e.target.classList.toggle("hid", !e.isIntersecting);
        if (e.target === chatRow) {
          if (wheel && wheel.setIdle) { wheelOn = e.isIntersecting; wheel.setIdle(wheelOn); }
          composerVisible(e.isIntersecting);
        }
      });
    }, { threshold: 0, rootMargin: "40px 0px" });
    [chatRow, $(".spin-card"), $(".callout"), $("#go")].forEach(function (el) { if (el) hIO.observe(el); });
    new IO(function (es) {
      var was = pastFold;
      pastFold = !es[0].isIntersecting; root.classList.toggle("below", pastFold); paintCta(); syncSmil();
      if (was && !pastFold) replayClimb();
    }, { threshold: 0, rootMargin: "0px 0px -40% 0px" }).observe(ask);
    var stepsBox = $("#steps"), foot = $(".foot");
    var seenSet = new Set();
    var sIO = new IO(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) seenSet.add(e.target); else seenSet.delete(e.target); });
      stepsSeen = seenSet.size > 0; paintCta();
    }, { threshold: 0, rootMargin: "0px 0px 140px 0px" });
    [$("#steps-h"), stepsBox, $(".slogan")].forEach(function (el) { if (el) sIO.observe(el); });
    if (foot) new IO(function (es) { footSeen = es[0].isIntersecting; paintCta(); }, { threshold: 0, rootMargin: "0px 0px 80px 0px" }).observe(foot);
  }
  paintSteps();

  // ---------- first paint ----------
  enter(ask);
  startComposer();
  if (startState === "yeet") {
    requestAnimationFrame(function () { toHow(true); });
  } else if (startState === "skeet") {
    window.addEventListener("load", function () {
      setTimeout(function () {
        var r = goSkeet.getBoundingClientRect();
        shatter(r.left + r.width / 2, r.top + r.height / 2);
      }, freezeAt !== null ? 1700 : 1500);
    });
  }
  if (params.get("modal") === "1") window.addEventListener("load", function () { setTimeout(openModal, 300); });
})();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
}
