"use strict";
var VERSION = "yeet-landing-v11";
var SHELL = [
  "/", "/tokens.css?v=11", "/ui.css?v=11", "/styles.css?v=11", "/pages.css?v=11", "/type-data.js?v=11", "/ui.js?v=11", "/shatter.js?v=11", "/app.js?v=11", "/wheel.css?v=11", "/wheel.js?v=11", "/marlin.css?v=11", "/marlin.js?v=11", "/coins.js?v=11", "/fonts/tilt-warp-yeet.woff2?v=11", "/manifest.json",
  "/docs/", "/icons/logo.svg", "/icons/mark.svg", "/icons/app-icon.svg",
  "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png", "/icons/favicon.svg", "/icons/favicon-32.png", "/icons/favicon-16.png",
  "/icons/favicon-32-light.png", "/icons/favicon-16-light.png", "/favicon.ico"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (ks) {
      return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function store(req, res) {
  if (res && res.ok && res.type === "basic") {
    var copy = res.clone();
    caches.open(VERSION).then(function (c) { c.put(req, copy); });
  }
  return res;
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch or cache other origins
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (res) { return store(req, res); }).catch(function () {
        return caches.match(req).then(function (m) { return m || caches.match("/"); });
      })
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(function (m) {
      return m || fetch(req).then(function (res) { return store(req, res); });
    })
  );
});
