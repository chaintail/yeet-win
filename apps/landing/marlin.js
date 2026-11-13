/* Below the fold: Marlin's entrance system, sparkles and glints, ported from the bake-off entry
   yeet-brand-marlin/index.html (reveal observer, splitWords, sparkle, the sparkle and glint schedulers). */
(function () {
  "use strict";
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var NS = "http://www.w3.org/2000/svg";
  var doc = document;
  function $$(q, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(q)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* words: headings are already one svg per word (.yw); paragraphs get one span per word, links kept whole */
  $$("h2.mr").forEach(function (h) {
    $$(".yw", h).forEach(function (w, i) { w.style.setProperty("--w", i); });
    h.classList.add("split");
  });
  function splitWords(el) {
    var n = 0;
    Array.prototype.slice.call(el.childNodes).forEach(function (c) {
      if (c.nodeType === 3) {
        var frag = doc.createDocumentFragment();
        c.textContent.split(/(\s+)/).forEach(function (w) {
          if (!w) return;
          if (/^\s+$/.test(w)) { frag.appendChild(doc.createTextNode(" ")); return; }
          var s = doc.createElement("span"); s.className = "wd"; s.style.setProperty("--w", n++); s.textContent = w; frag.appendChild(s);
        });
        el.replaceChild(frag, c);
      } else if (c.nodeType === 1) { c.classList.add("wd"); c.style.setProperty("--w", n++); }
    });
    el.classList.add("split-p");
  }
  $$(".mr-t").forEach(splitWords);

  /* enter and exit (Marlin): every block below the fold, staggered within its parent */
  var RV = [".how .mr", ".go .mr", ".chat-row .composer", ".side-pair .btn", ".streak .day", ".co-row", ".privy", ".st", ".foot nav a"];
  RV.forEach(function (q) {
    var seen = new Map();
    $$(q).forEach(function (e) { var p = e.parentNode, n = seen.get(p) || 0; seen.set(p, n + 1); e.setAttribute("data-r", ""); e.style.setProperty("--i", Math.min(n, 7)); });
  });
  if (window.IntersectionObserver) {
    var rIO = new IntersectionObserver(function (es) {
      // each block enters once and then stays put: no exit move and no replay, so scrolling back does no restyle work
      es.forEach(function (e) {
        var t = e.target;
        if (e.isIntersecting && e.intersectionRatio >= .12) { t.classList.add("in"); rIO.unobserve(t); }
        else if (e.boundingClientRect.bottom < 0) { t.classList.add("in"); rIO.unobserve(t); }
      });
    }, { threshold: [0, .12, .3, .6] });
    $$("[data-r]").forEach(function (e) { rIO.observe(e); });
  } else $$("[data-r]").forEach(function (e) { e.classList.add("in"); });

  $$(".wm .bolt").forEach(function (c) { c.style.setProperty("--cd", rnd(0, 4).toFixed(2) + "s"); });
  $$(".day").forEach(function (d, i) { d.style.setProperty("--di", i); });

  /* sparkles (Marlin) */
  var live = 0;
  function sparkle(host, near) {
    if (reduce || live > 48 || doc.hidden) return;
    var w = host.offsetWidth, h = host.offsetHeight; if (!w || !h) return;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    var cols = (host.getAttribute("data-sp") || "#FFE23D,#FFFFFF").split(","), x, y, edge = near || host.hasAttribute("data-edge");
    if (edge) {
      var side = Math.random() * 4 | 0, t = Math.random();
      if (side === 0) { x = t * w; y = -rnd(2, 12); } else if (side === 1) { x = w + rnd(2, 10); y = t * h; } else if (side === 2) { x = t * w; y = h + rnd(2, 12); } else { x = -rnd(2, 10); y = t * h; }
    } else { x = Math.random() * w; y = Math.random() * h * (host.getAttribute("data-zone") === "top" ? .62 : 1); }
    var size = edge ? rnd(8, 17) : rnd(7, 20);
    var sv = doc.createElementNS(NS, "svg"); sv.setAttribute("class", "sp"); sv.setAttribute("viewBox", "0 0 24 24"); sv.setAttribute("aria-hidden", "true");
    var u = doc.createElementNS(NS, "use"); u.setAttribute("href", "#i-spark"); sv.appendChild(u);
    sv.style.cssText = "left:" + (x - size / 2).toFixed(1) + "px;top:" + (y - size / 2).toFixed(1) + "px;width:" + size.toFixed(1) + "px;height:" + size.toFixed(1) + "px;color:" + cols[Math.random() * cols.length | 0];
    host.appendChild(sv); live++;
    var r = rnd(50, 140) * (Math.random() < .5 ? -1 : 1);
    sv.animate([{ transform: "scale(0) rotate(0deg)", opacity: 0 }, { transform: "scale(1) rotate(" + (r / 2) + "deg)", opacity: 1, offset: .35 }, { transform: "scale(0) rotate(" + r + "deg)", opacity: 0 }],
      { duration: rnd(800, 1300), easing: "ease-in-out" }).onfinish = function () { sv.remove(); live--; };
  }
  window.__yeetSparkle = sparkle;

  /* standing sparkles: placed once per card, each twinkles on its own CSS clock (no timers; paused off screen and
     while scrolling by the page's classes). About as many per card as the old random rate gave. */
  if (!reduce) $$("[data-sp]").forEach(function (host) {
    var rate = +host.getAttribute("data-rate") || 0, n = Math.round(rate * 10);
    if (!n) return;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    var cols = (host.getAttribute("data-sp") || "#FFE23D,#FFFFFF").split(",");
    for (var i = 0; i < n; i++) {
      var size = rnd(7, 20), sv = doc.createElementNS(NS, "svg");
      sv.setAttribute("class", "sp cs"); sv.setAttribute("viewBox", "0 0 24 24"); sv.setAttribute("aria-hidden", "true");
      var u = doc.createElementNS(NS, "use"); u.setAttribute("href", "#i-spark"); sv.appendChild(u);
      var t = rnd(6, 10);
      sv.style.cssText = "left:calc(" + rnd(4, 96).toFixed(1) + "% - " + (size / 2).toFixed(1) + "px);top:calc(" + rnd(4, 92).toFixed(1) + "% - " + (size / 2).toFixed(1) + "px);width:" + size.toFixed(1) + "px;height:" + size.toFixed(1) + "px;color:" + cols[i % cols.length] +
        ";--t:" + t.toFixed(2) + "s;--d:" + (-rnd(0, t)).toFixed(2) + "s;--r:" + Math.round(rnd(50, 140) * (Math.random() < .5 ? -1 : 1)) + "deg";
      host.appendChild(sv);
    }
  });

  /* the slogan's shimmer crosses once each time it comes into view */
  if (!window.IntersectionObserver || reduce) return;
  var glIO = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var el = e.target;
      if (!e.isIntersecting) { el._armed = true; return; }
      if (!el._armed) return;
      el._armed = false; el.classList.remove("glint"); void el.offsetWidth; el.classList.add("glint");
    });
  }, { threshold: .4 });
  $$("[data-gg],[data-gl]").forEach(function (h) { h._armed = true; glIO.observe(h); });
})();
