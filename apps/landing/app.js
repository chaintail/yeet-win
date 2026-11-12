(function () {
  "use strict";

  // ----- decorative wheel segments -----
  var labels = ["WIF", "XP", "BOME", "2X", "PENGU", "XP", "TURBO", "⚡", "SPX", "XP", "LOUD", "WIN"];
  var colors = ["#ffe14d", "#ff3d8b", "#3ee8ff", "#7b4dff", "#9dff4f", "#ff8a2e"];
  var segs = document.getElementById("segs");
  if (segs) {
    var NS = "http://www.w3.org/2000/svg";
    var n = labels.length, r = 95, step = (Math.PI * 2) / n;
    for (var i = 0; i < n; i++) {
      var a0 = i * step - Math.PI / 2, a1 = a0 + step;
      var p = document.createElementNS(NS, "path");
      p.setAttribute("d",
        "M0 0L" + (r * Math.cos(a0)).toFixed(2) + " " + (r * Math.sin(a0)).toFixed(2) +
        "A" + r + " " + r + " 0 0 1 " + (r * Math.cos(a1)).toFixed(2) + " " + (r * Math.sin(a1)).toFixed(2) + "Z");
      p.setAttribute("fill", colors[i % colors.length]);
      p.setAttribute("stroke", "#0b0814");
      p.setAttribute("stroke-width", "1.5");
      segs.appendChild(p);

      var mid = (a0 + a1) / 2, deg = mid * 180 / Math.PI;
      var g = document.createElementNS(NS, "g");
      g.setAttribute("transform", "rotate(" + deg.toFixed(2) + ") translate(62 0)");
      var t = document.createElementNS(NS, "text");
      t.setAttribute("class", "seg-label");
      t.setAttribute("x", "0");
      t.setAttribute("y", "0");
      t.style.setProperty("--d", (-deg).toFixed(2) + "deg");
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("dominant-baseline", "central");
      t.setAttribute("font-size", labels[i].length > 3 ? "10" : "13");
      t.setAttribute("font-weight", "900");
      t.setAttribute("font-family", "system-ui, sans-serif");
      t.setAttribute("fill", "#0b0814");
      t.textContent = labels[i];
      g.appendChild(t);
      segs.appendChild(g);
    }
  }

  // ----- clipboard -----
  var CONNECTOR_URL = "https://chatgpt.yeet.win";
  var AGENT_PROMPT =
    "Please add a custom connector to my ChatGPT. " +
    "Open ChatGPT Settings, go to Connectors, and choose to add a custom connector. " +
    "Name it YEET and paste this address as the URL: " + CONNECTOR_URL + " . " +
    "Save it, accept the prompts to connect, and tell me when YEET shows up in my connectors. " +
    "Do not change any other settings.";

  var status = document.getElementById("status");

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return fallbackCopy(text); }
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function wire(btn, text, doneMsg) {
    if (!btn) return;
    var label = btn.querySelector(".copy-label");
    var timer;
    btn.addEventListener("click", function () {
      copy(text).then(function (ok) {
        clearTimeout(timer);
        btn.classList.toggle("done", ok);
        if (label) label.textContent = ok ? label.dataset.done : "Copy failed, select it by hand";
        if (status) status.textContent = ok ? doneMsg : "Copy failed";
        timer = setTimeout(function () {
          btn.classList.remove("done");
          if (label) label.textContent = label.dataset.idle;
        }, 2200);
      });
    });
  }

  wire(document.getElementById("copy-url"), CONNECTOR_URL, "Copied chatgpt.yeet.win");
  wire(document.getElementById("copy-agent"), AGENT_PROMPT, "Setup prompt copied");
})();
