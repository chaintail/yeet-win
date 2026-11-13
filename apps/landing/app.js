(function () {
  "use strict";

  // ----- background wheel: the in-chat XP wheel, muted, spinning itself every few seconds -----
  var labels = ["WIF", "XP", "BOME", "2X", "PENGU", "XP", "TURBO", "⚡", "SPX", "XP", "LOUD", "WIN"];
  var colors = [
    { color: "#ffe14d", deep: "#a87a05", ink: "#0b0814" },
    { color: "#ff3d8b", deep: "#8a0f4f", ink: "#0b0814" },
    { color: "#3ee8ff", deep: "#0a6378", ink: "#0b0814" },
    { color: "#7b4dff", deep: "#2f1785", ink: "#ffffff" },
    { color: "#9dff4f", deep: "#2f6b08", ink: "#0b0814" },
    { color: "#ff8a2e", deep: "#9a3a06", ink: "#0b0814" }
  ];
  var holder = document.getElementById("bg-wheel");
  if (holder && window.YeetWheel) {
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      window.YeetWheel.createWheel(holder, {
        slices: labels.map(function (label, i) {
          var c = colors[i % colors.length];
          return { label: label, color: c.color, deep: c.deep, ink: c.ink, tier: label === "WIN" ? 5 : 0 };
        }),
        sound: false,
        ambient: false,
        idle: still ? 0 : 9000,
        flipLabels: true,
        hubLabel: "⚡"
      });
    } catch (e) { /* the page reads the same without its background */ }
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

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
}
