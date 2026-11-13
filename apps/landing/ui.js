/* YEET shared behaviour: display type, living buttons, stars, sparks, copy. No libraries. */
window.YeetUI = (function () {
  "use strict";
  var doc = document;
  var RM = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var NS = "http://www.w3.org/2000/svg";
  var D = window.YeetTypeData || null;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function $$(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }

  // ---------- display type ----------
  function shift(d, dx) {
    return d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, function (m, x, y) { return (Math.round((+x + dx) * 10) / 10) + " " + y; });
  }
  function setLine(set, text, track, kern) {
    var x = 0, d = "", prev = "";
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i), g = set[ch];
      if (!g) { x += D.space; prev = ""; continue; }
      if (kern && prev && D.kern[prev + ch]) x += D.kern[prev + ch];
      d += shift(g[1], x);
      x += g[0] + track;
      prev = ch;
    }
    return { d: d, w: x - track };
  }
  function svgEl(box, d) {
    var s = doc.createElementNS(NS, "svg");
    s.setAttribute("viewBox", box);
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var p = doc.createElementNS(NS, "path");
    p.setAttribute("d", d);
    s.appendChild(p);
    return s;
  }
  function canSet(text) {
    for (var i = 0; i < text.length; i++) { var c = text.charAt(i); if (c !== " " && !D.wide[c]) return false; }
    return true;
  }
  /** Replace an element's words with Archivo outlines, one svg per word. Keeps <br> and marks words inside <em>. */
  function setType(el) {
    if (!D || el.classList.contains("set")) return;
    if (!canSet(el.textContent.replace(/\s+/g, " "))) return;
    var out = doc.createDocumentFragment(), n = 0, words = [];
    (function walk(node, em) {
      Array.prototype.forEach.call(node.childNodes, function (c) {
        if (c.nodeType === 3) {
          c.textContent.split(/\s+/).forEach(function (w) {
            if (!w) return;
            words.push(w);
            var L = setLine(D.wide, w, -34, true);
            var span = doc.createElement("span");
            span.className = "yw" + (em ? " em" : "");
            span.style.setProperty("--k", n++);
            var s = svgEl("0 0 " + Math.round(L.w) + " " + D.em, L.d);
            s.style.width = (L.w / D.em).toFixed(3) + "em";
            span.appendChild(s);
            out.appendChild(span);
            out.appendChild(doc.createTextNode(" "));
          });
        } else if (c.nodeName === "BR") {
          out.appendChild(doc.createElement("br"));
        } else if (c.nodeType === 1) {
          walk(c, em || c.nodeName === "EM");
        }
      });
    })(el, false);
    el.setAttribute("aria-label", words.join(" "));
    el.textContent = "";
    el.appendChild(out);
    el.classList.add("set");
  }
  /**
   * The word on a YEET or SKEET button: outlines that run between the narrow and the wide cut.
   * The icon lives in the same svg and rides the same clock, so it keeps one small gap after the word at every frame;
   * word and icon together stay centred in the box.
   */
  function setLabel(btn, offset, icon) {
    var text = btn.getAttribute("data-label");
    if (!D || !text || btn.querySelector(".lbl")) return;
    var A = setLine(D.wide, text, -6, true), B = setLine(D.narrow, text, 10, false);
    var half = Math.round((A.w - B.w) / 2);
    var dB = shift(B.d, half);
    // icon box in label units (720 units = .82em): bolt .8em, skeet mark .72em; the gap is about .2em
    var iw = icon ? Math.round((icon === "i-skeet" ? .72 : .8) / .82 * 720) : 0, gap = icon ? 180 : 0;
    var W = Math.round(A.w) + gap + iw;
    var s = svgEl("0 " + (D.base - 700) + " " + W + " 720", A.d);
    s.firstChild.setAttribute("class", "w");
    s.style.aspectRatio = W + " / 720";
    s.style.width = (W / 720 * .82).toFixed(3) + "em";
    var mover = null;
    if (icon) {
      mover = doc.createElementNS(NS, "g");
      var u = doc.createElementNS(NS, "use");
      u.setAttribute("href", "#" + icon);
      u.setAttribute("class", "ico-in");
      u.setAttribute("x", Math.round(A.w) + gap);
      u.setAttribute("y", D.base - 340 - iw / 2);
      u.setAttribute("width", iw);
      u.setAttribute("height", iw);
      mover.appendChild(u);
      s.appendChild(mover);
    }
    if (!RM) {
      // one narrow-and-back run when the button lands and on hover or press (glint starts it); never a loop,
      // because a morphing path repaints every frame
      var timing = function (el) {
        el.setAttribute("dur", "5.2s");
        el.setAttribute("begin", "indefinite");
        el.setAttribute("fill", "remove");
        el.setAttribute("calcMode", "spline");
        el.setAttribute("keyTimes", "0;0.5;1");
        el.setAttribute("keySplines", ".45 0 .2 1;.45 0 .2 1");
        return el;
      };
      var a = timing(doc.createElementNS(NS, "animate"));
      a.setAttribute("attributeName", "d");
      a.setAttribute("values", A.d + ";" + dB + ";" + A.d);
      s.firstChild.appendChild(a);
      if (mover) {
        // the narrow word ends `half` units before the wide one: the icon moves left by the same amount
        var t = timing(doc.createElementNS(NS, "animateTransform"));
        t.setAttribute("attributeName", "transform");
        t.setAttribute("type", "translate");
        t.setAttribute("values", "0 0;" + (-half) + " 0;0 0");
        mover.appendChild(t);
      }
    }
    var wrap = doc.createElement("span");
    wrap.className = "lbl";
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(s);
    btn.setAttribute("aria-label", text);
    btn.textContent = "";
    btn.appendChild(wrap);
  }

  // ---------- living buttons ----------
  var live = [];
  function liven(root) {
    $$(".btn", root).forEach(function (b, i) {
      if (b.classList.contains("zap")) return;
      var ic = b.getAttribute("data-icon");
      if (b.hasAttribute("data-label")) setLabel(b, b.classList.contains("skeet") ? -2.6 : 0, ic);
      b.classList.add("zap");
      if (ic && !b.querySelector(".ico, .ico-in")) b.insertAdjacentHTML("beforeend", '<svg class="ico" aria-hidden="true" focusable="false"><use href="#' + ic + '"/></svg>');
      // flat button: one thin light runs part of the edge now and then, idle the rest of the time
      var fx = doc.createElement("span");
      fx.className = "fx";
      fx.setAttribute("aria-hidden", "true");
      fx.innerHTML = '<i class="fx-edge"><b></b></i>';
      b.insertBefore(fx, b.firstChild);
      // the edge light's own CSS loop: start angle, first run and period fixed once per button
      b.style.setProperty("--sa", Math.round(rnd(0, 360)) + "deg");
      b.style.setProperty("--gd", rnd(1.5, 5.5).toFixed(2) + "s");
      b.style.setProperty("--gp", rnd(5.6, 9.6).toFixed(2) + "s");
      b.addEventListener("pointerenter", function () { glint(b); });
    });
  }
  function morph(el) {
    var anims = el.querySelectorAll(".lbl animate, .lbl animateTransform");
    if (!anims.length || el.__morphing) return;
    el.__morphing = true;
    for (var i = 0; i < anims.length; i++) try { anims[i].beginElement(); } catch (e) { /* no SMIL */ }
    setTimeout(function () { el.__morphing = false; }, 5300);
  }
  function glint(el) {
    if (RM) return;
    morph(el);
    el.classList.remove("glint");
    el.style.setProperty("--sa", Math.round(rnd(0, 360)) + "deg");
    void el.offsetWidth;
    el.classList.add("glint");
    clearTimeout(el.__gt);
    el.__gt = setTimeout(function () { el.classList.remove("glint"); }, 1300);
  }

  // ---------- stars and sparks ----------
  function seedStars(holder, n) {
    for (var i = 0; i < n; i++) {
      var t = doc.createElement("i");
      t.className = "tw";
      t.style.cssText = "--x:" + rnd(2, 96).toFixed(1) + "%;--y:" + rnd(4, 92).toFixed(1) + "%;--s:" + rnd(6, 14).toFixed(1) + "px;--t:" + rnd(3.5, 7).toFixed(2) + "s;--dl:" + rnd(-7, 0).toFixed(2) + "s;--c:" + (Math.random() < .35 ? "#FFE03A" : "#FFFFFF");
      holder.appendChild(t);
    }
  }
  var fxLayer = null, liveFx = 0;
  function addFx(el, ms) {
    if (!fxLayer) { fxLayer = doc.createElement("div"); fxLayer.className = "fx-layer"; fxLayer.setAttribute("aria-hidden", "true"); doc.body.appendChild(fxLayer); }
    fxLayer.appendChild(el); liveFx++;
    var gone = false;
    function kill() { if (gone) return; gone = true; el.remove(); liveFx--; }
    el.addEventListener("animationend", kill, { once: true });
    setTimeout(kill, ms);
  }
  function spark(x, y, o) {
    if (RM || liveFx > 44) return;
    o = o || {};
    var s = doc.createElement("i"), z = o.s || rnd(7, 13), t = o.t || 900;
    s.className = "spk";
    s.style.cssText = "--s:" + z.toFixed(1) + "px;--x:" + (x - z / 2).toFixed(1) + "px;--y:" + (y - z / 2).toFixed(1) + "px;--dx:" + (o.dx || 0).toFixed(1) + "px;--dy:" + (o.dy || 0).toFixed(1) + "px;--c:" + (o.c || "#FFE03A") + ";--g:" + (o.g || "rgba(255,224,58,.9)") + ";--t:" + (t | 0) + "ms";
    addFx(s, t + 250);
  }
  function ring(x, y, c, k) {
    if (RM) return;
    var r = doc.createElement("i");
    r.className = "ring";
    r.style.cssText = "--x:" + (x - 12).toFixed(1) + "px;--y:" + (y - 12).toFixed(1) + "px;--c:" + c + ";--k:" + (k || 4);
    addFx(r, 900);
  }
  function burst(x, y, cols, n, spread) {
    n = n || 10; spread = spread || 52;
    ring(x, y, cols[0], spread / 9);
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2 + rnd(-.25, .25), d = rnd(.55, 1) * spread;
      spark(x, y, { dx: Math.cos(a) * d, dy: Math.sin(a) * d, c: cols[i % cols.length], s: rnd(7, 13), t: rnd(600, 950) });
    }
  }
  var GREEN = ["#22E27A", "#FFFFFF", "#FFE03A", "#8AF7B6"], PINK = ["#FF4D8D", "#FFFFFF", "#FF88B4", "#FFE03A"], GOLD = ["#FFE03A", "#FFFFFF", "#FFE03A", "#4A55FF"];
  function pressBurst(e, btn) {
    var r = btn.getBoundingClientRect();
    var x = e && e.clientX ? e.clientX : r.left + r.width / 2, y = e && e.clientY ? e.clientY : r.top + r.height / 2;
    burst(x, y, btn.classList.contains("skeet") ? PINK : btn.classList.contains("yeet") ? GREEN : GOLD, btn.classList.contains("big") ? 14 : 10, btn.classList.contains("big") ? 70 : 50);
  }

  // ---------- clipboard ----------
  function fallbackCopy(text) {
    var ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    doc.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = doc.execCommand("copy"); } catch (e) { ok = false; }
    doc.body.removeChild(ta);
    return ok;
  }
  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function init(root) {
    $$("[data-type]", root).forEach(setType);
    liveInit(root);
    $$("[data-tw]", root).forEach(function (h) { if (!h.firstChild) seedStars(h, +h.getAttribute("data-tw")); });
  }
  function liveInit(root) { liven(root); }

  return { reduced: RM, init: init, setType: setType, liven: liven, glint: glint, seedStars: seedStars, spark: spark, burst: burst, pressBurst: pressBurst, copy: copy, rnd: rnd, GREEN: GREEN, PINK: PINK, GOLD: GOLD };
})();
