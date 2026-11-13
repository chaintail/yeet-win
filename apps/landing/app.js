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
  var holder = $("#bg-wheel"), wheel = null;
  if (holder && window.YeetWheel) {
    try {
      wheel = window.YeetWheel.createWheel(holder, {
        slices: XP.map(function (xp, i) {
          var c = i === 5 ? { color: "#22E27A", deep: "#0B8742", ink: "#0F1240" } : i === 10 ? { color: "#FF4D8D", deep: "#A8194F", ink: "#0F1240" } : SKIN[i % SKIN.length];
          return { label: "+" + xp, color: c.color, deep: c.deep, ink: c.ink, tier: xp === 45 ? 5 : 0 };
        }),
        sound: false,
        ambient: false,
        idle: RM || freezeAt !== null ? 0 : 9000,
        flipLabels: true,
        hubLabel: "XP"
      });
    } catch (e) { wheel = null; /* the page reads the same without its background */ }
  }
  function spinWheel() {
    if (!wheel || RM) return;
    try { if (wheel.start(1250, true)) wheel.land(Math.floor(Math.random() * XP.length)); } catch (e) { /* decorative */ }
  }

  // ---------- scenes ----------
  var ask = $("#ask"), how = $("#how"), scroller = $("#scroller");
  function order(scene) {
    $$(".yw, .rv", scene).forEach(function (el, i) { el.style.setProperty("--i", i); });
  }
  function enter(scene) {
    order(scene);
    scene.hidden = false;
    void scene.offsetWidth;
    scene.classList.remove("out");
    scene.classList.add("in");
  }
  function showHow(instant) {
    root.classList.add("s-how");
    function swap() {
      ask.hidden = true;
      if (scroller) scroller.scrollTop = 0;
      enter(how);
      startComposer();
      var h = $("#how-h");
      if (h && !instant) try { h.focus({ preventScroll: true }); } catch (e) { /* older engines */ }
    }
    if (instant) { swap(); return; }
    order(ask);
    ask.classList.remove("in");
    ask.classList.add("out");
    setTimeout(swap, RM ? 0 : 760);
  }

  // ---------- chat input: types a prompt, "@yeet" turns into a chip, sends, the text drops away ----------
  var PROMPTS = ["@yeet me a win", "@yeet 20 USDC into WIF", "@yeet spin the wheel", "@yeet show my coins"];
  var typed = $("#typed"), send = $("#send"), composing = false;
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
        if (i < s.length) { setTimeout(step, i === 6 ? 420 : UI.rnd(55, 120)); return; }
        setTimeout(function () {
          send.classList.add("go");
          setTimeout(function () {
            send.classList.remove("go");
            typed.classList.add("out");
            setTimeout(type, 520);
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
    if (broken || root.classList.contains("s-how")) return;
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
    if (goYeet.disabled) return;
    goYeet.disabled = goSkeet.disabled = true;
    UI.pressBurst(e, goYeet);
    spinWheel();
    showHow(false);
  });
  if (goSkeet) goSkeet.addEventListener("click", function (e) {
    var r = goSkeet.getBoundingClientRect();
    shatter(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2);
  });
  doc.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-press], #lets-win");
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
        timer = setTimeout(function () {
          copyBtn.classList.remove("done");
          if (label) label.textContent = label.dataset.idle;
        }, 2200);
      });
    });
  }

  // ---------- steps strip: dots follow the scroll on phones ----------
  var strip = $(".steps"), dots = $$("#dots i");
  if (strip && dots.length) {
    var cards = $$(".ph", strip), dotRaf = 0;
    strip.addEventListener("scroll", function () {
      if (dotRaf) return;
      dotRaf = requestAnimationFrame(function () {
        dotRaf = 0;
        var x = strip.scrollLeft, best = 0, bd = 1e9;
        cards.forEach(function (c, i) { var d = Math.abs(c.offsetLeft - cards[0].offsetLeft - x); if (d < bd) { bd = d; best = i; } });
        if (x + strip.clientWidth >= strip.scrollWidth - 4) best = cards.length - 1;
        dots.forEach(function (d, i) { d.classList.toggle("on", i === best); });
      });
    }, { passive: true });
  }

  // ---------- first paint ----------
  if (startState === "yeet") {
    showHow(true);
  } else {
    enter(ask);
    if (startState === "skeet") {
      window.addEventListener("load", function () {
        setTimeout(function () {
          var r = goSkeet.getBoundingClientRect();
          shatter(r.left + r.width / 2, r.top + r.height / 2);
        }, freezeAt !== null ? 1700 : 1500);
      });
    }
  }
})();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
}
