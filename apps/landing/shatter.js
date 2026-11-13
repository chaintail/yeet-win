/* YEET broken glass: one shared engine for the SKEET button and the privacy opening. No libraries. */
window.YeetShatter = (function () {
  "use strict";
  var doc = document;
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function makeShards(ox, oy, W, H) {
    var far = Math.max(Math.hypot(ox, oy), Math.hypot(W - ox, oy), Math.hypot(ox, H - oy), Math.hypot(W - ox, H - oy));
    var rays = W < 600 ? 11 : 14, rings = [.07, .17, .32, .52, .78, 1.12];
    var a0 = Math.random() * 6.283, V = [];
    for (var i = 0; i < rays; i++) {
      var a = a0 + (i + rnd(-.28, .28)) / rays * 6.283, col = [[ox, oy]];
      for (var j = 0; j < rings.length; j++) {
        var rr = rings[j] * far * (j === rings.length - 1 ? 1 : rnd(.84, 1.16));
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
        delay: 30 + dist / far * 260 + rnd(0, 90),
        vx: Math.cos(ang) * rnd(60, 260) * (1 - dist / far * .6), vy: Math.sin(ang) * rnd(60, 220) * (1 - dist / far * .6) - rnd(20, 120),
        spin: rnd(-2.6, 2.6), flip: rnd(1.6, 4.2), axis: rnd(0, 3.14), dist: dist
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

  // Break a painted snapshot canvas (W x H CSS px at dpr) from the point ox, oy.
  // o.onBreak runs once when the cracks finish and the glass starts to fall;
  // o.freezeAt (ms) paints one frame and holds it; o.onDone runs when the last shard is gone.
  function play(snap, ox, oy, W, H, dpr, o) {
    o = o || {};
    var cv = doc.createElement("canvas");
    cv.id = "shatter"; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.setAttribute("aria-hidden", "true");
    doc.body.appendChild(cv);
    var ctx = cv.getContext("2d");
    var G = makeShards(ox, oy, W, H), CRACK = 190, FALL = 1500, GRAV = 1500, broke = false;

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
      if (!broke) { broke = true; if (o.onBreak) o.onBreak(); }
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
    if (o.freezeAt != null) { frame(o.freezeAt); return cv; }
    var t0 = performance.now();
    (function tick(now) {
      if (frame(now - t0)) requestAnimationFrame(tick); else { cv.remove(); if (o.onDone) o.onDone(); }
    })(t0);
    return cv;
  }

  return { makeShards: makeShards, play: play };
})();
