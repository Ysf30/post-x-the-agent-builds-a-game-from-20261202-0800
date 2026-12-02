// GRAVITY FLIP — a tiny browser game built from one prompt.
// "Build me a tiny browser game: a robot that runs and flips gravity
// to dodge the spikes. 45 seconds. Go."
// A little robot auto-runs to the right on one of two rails — floor or
// ceiling. One input flips gravity: the robot arcs across the gap and
// lands on the other rail. Spikes sit on the rails, mines float mid-air
// (they only hurt while flipping), bolts are worth points. 45 seconds,
// 3 hearts. Pure logic + drawing through a tiny pixel API `P`, so the
// same code runs in the browser (game.html, canvas adapter) and in the
// video renderer (video/render-game.mjs, raw-buffer adapter).
// In a browser `self` is the window; under Node's ESM loader top-level
// `this` is undefined, so fall back to globalThis (never bare `this`).
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.GravityFlip = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  var W = 1080;
  var H = 1920;
  var FLOOR_Y = 1480;   // the floor rail's top edge
  var CEIL_Y = 560;     // the ceiling rail's bottom edge
  var PLAYER_X = 300;
  var PLAYER_W = 96;
  var PLAYER_H = 120;
  var FLIP_TIME = 0.3;  // seconds to arc from one rail to the other
  var FLIP_COOLDOWN = 0.35;
  var GAME_SECONDS = 45;

  // Deterministic RNG so a recorded run replays exactly.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Centre y of the robot when settled on a rail.
  function railCentre(surface) {
    return surface === 'floor' ? FLOOR_Y - PLAYER_H / 2 : CEIL_Y + PLAYER_H / 2;
  }

  function createGame(seed) {
    var rng = mulberry32(seed || 7);
    return {
      width: W, height: H,
      timeLeft: GAME_SECONDS,
      score: 0,
      boltScore: 0,
      dist: 0,
      hearts: 3,
      bolts: 0,
      flips: 0,
      hits: 0,
      over: false,
      surface: 'floor',   // rail the robot is settled on
      flipT: 0,           // 0 = settled; 0..1 = mid-flip progress
      flipFrom: 'floor',
      flipCd: 0,
      speed: 540,
      spikes: [],
      mines: [],
      pickups: [],
      sparks: [],
      spawnIn: 1.0,
      elapsed: 0,
      invuln: 0,
      flash: 0,
      scroll: 0,
      rng: rng
    };
  }

  // One spawn chunk arrives at the right edge: a spike on one rail, spikes
  // on both rails (offset so a double flip is possible), a line of bolts,
  // or a mine floating mid-air to punish careless flips.
  function spawnChunk(s) {
    var roll = s.rng();
    var x = W + 120;
    if (roll < 0.34) {
      s.spikes.push({ x: x, surface: 'floor', w: 90, h: 120 });
    } else if (roll < 0.55) {
      s.spikes.push({ x: x, surface: 'ceil', w: 90, h: 120 });
    } else if (roll < 0.66) {
      s.spikes.push({ x: x, surface: 'floor', w: 90, h: 120 });
      s.spikes.push({ x: x + 430, surface: 'ceil', w: 90, h: 120 });
    } else if (roll < 0.86) {
      // A line of three bolts: on a rail, or mid-air for a flip grab.
      var mid = s.rng() < 0.4;
      var y = mid ? 1020 : (s.rng() < 0.5 ? FLOOR_Y - 120 : CEIL_Y + 120);
      for (var i = 0; i < 3; i++) {
        var gold = s.rng() < 0.14;
        s.pickups.push({
          x: x + i * 80, y: y,
          r: gold ? 40 : 30, gold: gold,
          phase: s.rng() * 6.28
        });
      }
    } else {
      // Mines drift at slightly different heights so no two flips are alike.
      s.mines.push({ x: x, y: 980 + s.rng() * 80, r: 56, rot: s.rng() * 6.28, spin: (s.rng() - 0.5) * 2.4 });
    }
  }

  function burst(s, x, y, color) {
    for (var i = 0; i < 12; i++) {
      var a = s.rng() * 6.28;
      var sp = 140 + s.rng() * 300;
      s.sparks.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100,
        life: 0.4 + s.rng() * 0.4, age: 0,
        color: color
      });
    }
  }

  // Robot centre y right now (mid-flip it arcs between the rails).
  function playerY(s) {
    if (s.flipT <= 0) return railCentre(s.surface);
    var from = railCentre(s.flipFrom);
    var to = railCentre(s.flipFrom === 'floor' ? 'ceil' : 'floor');
    var t = s.flipT;
    var smooth = t * t * (3 - 2 * t);
    return from + (to - from) * smooth;
  }

  // input: { flip: true } on the frame the player taps / presses space.
  function step(s, input, dt) {
    if (s.over) return;
    s.elapsed += dt;
    s.timeLeft -= dt;
    if (s.timeLeft <= 0) { s.timeLeft = 0; s.over = true; }
    if (s.invuln > 0) s.invuln -= dt;
    if (s.flash > 0) s.flash -= dt;
    if (s.flipCd > 0) s.flipCd -= dt;

    // The world scrolls faster as the clock runs down.
    var pressure = 1 - s.timeLeft / GAME_SECONDS;
    s.speed = 540 + pressure * 180 + s.elapsed * 2;
    var dx = s.speed * dt;
    s.scroll += dx;
    s.dist += dx;
    s.score = s.boltScore + Math.floor(s.dist / 40);

    // Start a flip: only from a settled rail, and only off cooldown.
    if (input && input.flip && s.flipT <= 0 && s.flipCd <= 0) {
      s.flipFrom = s.surface;
      s.flipT = 0.0001;
      s.flips += 1;
    }
    if (s.flipT > 0) {
      s.flipT += dt / FLIP_TIME;
      if (s.flipT >= 1) {
        s.flipT = 0;
        s.surface = s.flipFrom === 'floor' ? 'ceil' : 'floor';
        s.flipCd = FLIP_COOLDOWN;
      }
    }

    // Spawn chunks on a steady beat, tighter as pressure rises.
    s.spawnIn -= dt;
    if (s.spawnIn <= 0) {
      spawnChunk(s);
      s.spawnIn = 0.95 - pressure * 0.25;
    }

    var py = playerY(s);
    var midFlip = s.flipT > 0;
    var settled = !midFlip;

    // Spikes: hurt only a settled robot on their own rail.
    for (var i = s.spikes.length - 1; i >= 0; i--) {
      var sp = s.spikes[i];
      sp.x -= dx;
      if (settled && sp.surface === s.surface && s.invuln <= 0 &&
        Math.abs(sp.x - PLAYER_X) < sp.w * 0.5 + PLAYER_W * 0.42) {
        s.hearts -= 1;
        s.hits += 1;
        s.invuln = 1.4;
        s.flash = 0.35;
        burst(s, PLAYER_X, py, [255, 90, 90]);
        s.spikes.splice(i, 1);
        if (s.hearts <= 0) { s.hearts = 0; s.over = true; }
        continue;
      }
      if (sp.x < -160) s.spikes.splice(i, 1);
    }

    // Mines: hurt only mid-flip, while the robot crosses their height.
    for (var j = s.mines.length - 1; j >= 0; j--) {
      var mn = s.mines[j];
      mn.x -= dx;
      mn.rot += mn.spin * dt;
      if (midFlip && s.flipT > 0.25 && s.flipT < 0.75 && s.invuln <= 0 &&
        Math.abs(mn.x - PLAYER_X) < mn.r + PLAYER_W * 0.42 &&
        Math.abs(py - mn.y) < mn.r + PLAYER_H * 0.4) {
        s.hearts -= 1;
        s.hits += 1;
        s.invuln = 1.4;
        s.flash = 0.35;
        burst(s, PLAYER_X, py, [255, 90, 90]);
        s.mines.splice(j, 1);
        if (s.hearts <= 0) { s.hearts = 0; s.over = true; }
        continue;
      }
      if (mn.x < -160) s.mines.splice(j, 1);
    }

    // Bolts: grabbed by touch, on a rail or mid-flip.
    for (var k = s.pickups.length - 1; k >= 0; k--) {
      var o = s.pickups[k];
      o.x -= dx;
      var bob = Math.sin(s.elapsed * 3 + o.phase) * 8;
      if (Math.abs(o.x - PLAYER_X) < PLAYER_W * 0.5 + o.r * 0.7 &&
        Math.abs((o.y + bob) - py) < PLAYER_H * 0.5 + o.r * 0.7) {
        s.boltScore += o.gold ? 25 : 10;
        s.bolts += 1;
        burst(s, o.x, o.y, o.gold ? [255, 176, 32] : [255, 220, 80]);
        s.pickups.splice(k, 1);
      } else if (o.x < -120) {
        s.pickups.splice(k, 1);
      }
    }

    // Sparks fade and fall.
    for (var m = s.sparks.length - 1; m >= 0; m--) {
      var p = s.sparks[m];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.age >= p.life) s.sparks.splice(m, 1);
    }
  }

  // Draw the whole frame through the pixel API P:
  //   P.bg()  P.circle(cx, cy, r, color)  P.rect(x, y, w, h, color)
  //   P.text(str, x, y, px, color, align)  P.poly(points, color)
  // Colors are [r, g, b] arrays (0-255) or [r, g, b, a] with a 0..1.
  function draw(s, P) {
    P.bg();
    // Parallax skyline: two layers of rooftop silhouettes.
    for (var layer = 0; layer < 2; layer++) {
      var speed = layer === 0 ? 0.25 : 0.55;
      var baseY = layer === 0 ? 1180 : 1360;
      var bh = layer === 0 ? 300 : 220;
      var off = (s.scroll * speed) % 260;
      for (var b = -1; b < 6; b++) {
        var bx = b * 260 - off;
        var hgt = bh * (0.6 + 0.28 * Math.sin(b * 2.7 + layer * 5));
        var col = layer === 0 ? [38, 18, 58, 0.85] : [56, 26, 72, 0.9];
        P.rect(bx, baseY - hgt, 200, hgt + 400, col);
        P.rect(bx + 60, baseY - hgt - 46, 80, 46, col);
      }
    }
    // Stars above the ceiling rail, fixed by index so they never flicker.
    for (var i = 0; i < 40; i++) {
      var sx = (i * 197 + 53) % W;
      var sy = (i * 349 + 113) % 480;
      var tw = 0.5 + 0.5 * Math.sin(s.elapsed * 1.6 + i);
      P.circle(sx, sy, 2 + tw * 2, [255, 255, 255, 0.25 + tw * 0.45]);
    }
    // The two rails: glowing lines the robot runs on.
    P.rect(0, FLOOR_Y, W, 14, [255, 120, 80]);
    P.rect(0, FLOOR_Y + 14, W, 6, [255, 120, 80, 0.4]);
    P.rect(0, CEIL_Y - 14, W, 14, [255, 120, 80]);
    P.rect(0, CEIL_Y - 20, W, 6, [255, 120, 80, 0.4]);
    // Rail ties scrolling past, so the speed reads on screen.
    var tieOff = s.scroll % 130;
    for (var t = -1; t < 10; t++) {
      var tx = t * 130 - tieOff;
      P.rect(tx, FLOOR_Y + 20, 26, 26, [255, 120, 80, 0.35]);
      P.rect(tx, CEIL_Y - 46, 26, 26, [255, 120, 80, 0.35]);
    }
    // Bolts: a glowing disc with a lightning zigzag.
    for (var k = 0; k < s.pickups.length; k++) {
      var o = s.pickups[k];
      var bob = Math.sin(s.elapsed * 3 + o.phase) * 8;
      var oy = o.y + bob;
      var col = o.gold ? [255, 176, 32] : [255, 220, 80];
      P.circle(o.x, oy, o.r + 16, [col[0], col[1], col[2], 0.18]);
      P.circle(o.x, oy, o.r, col);
      var bx = o.x;
      P.poly([[bx + 6, oy - o.r * 0.55], [bx - 12, oy + 4], [bx - 1, oy + 4],
        [bx - 6, oy + o.r * 0.55], [bx + 12, oy - 4], [bx + 1, oy - 4]],
        [120, 60, 10]);
    }
    // Spikes: orange-red triangles on their rail.
    for (var q = 0; q < s.spikes.length; q++) {
      var sp = s.spikes[q];
      if (sp.surface === 'floor') {
        P.poly([[sp.x - sp.w / 2, FLOOR_Y], [sp.x + sp.w / 2, FLOOR_Y],
          [sp.x, FLOOR_Y - sp.h]], [255, 80, 60]);
        P.poly([[sp.x - sp.w / 4, FLOOR_Y], [sp.x + sp.w / 4, FLOOR_Y],
          [sp.x, FLOOR_Y - sp.h * 0.55]], [200, 40, 40]);
      } else {
        P.poly([[sp.x - sp.w / 2, CEIL_Y], [sp.x + sp.w / 2, CEIL_Y],
          [sp.x, CEIL_Y + sp.h]], [255, 80, 60]);
        P.poly([[sp.x - sp.w / 4, CEIL_Y], [sp.x + sp.w / 4, CEIL_Y],
          [sp.x, CEIL_Y + sp.h * 0.55]], [200, 40, 40]);
      }
    }
    // Mines: dark spiky balls with a hot core, spinning slowly.
    for (var n = 0; n < s.mines.length; n++) {
      var mn = s.mines[n];
      for (var v = 0; v < 8; v++) {
        var ang = mn.rot + (v / 8) * 6.2832;
        var tip = mn.r + 22;
        P.poly([[mn.x + Math.cos(ang - 0.12) * mn.r * 0.7, mn.y + Math.sin(ang - 0.12) * mn.r * 0.7],
          [mn.x + Math.cos(ang + 0.12) * mn.r * 0.7, mn.y + Math.sin(ang + 0.12) * mn.r * 0.7],
          [mn.x + Math.cos(ang) * tip, mn.y + Math.sin(ang) * tip]], [60, 50, 70]);
      }
      P.circle(mn.x, mn.y, mn.r, [60, 50, 70]);
      P.circle(mn.x, mn.y, mn.r * 0.45, [255, 60, 60]);
    }
    // Sparks from catches and hits.
    for (var j = 0; j < s.sparks.length; j++) {
      var p = s.sparks[j];
      var fade = 1 - p.age / p.life;
      P.circle(p.x, p.y, 5 + fade * 7, [p.color[0], p.color[1], p.color[2], fade]);
    }
    // The robot, blinking while invulnerable after a hit.
    var py = playerY(s);
    var midFlip = s.flipT > 0;
    var blink = s.invuln > 0 && Math.floor(s.elapsed * 12) % 2 === 0;
    if (!blink) {
      var up = s.surface === 'ceil' || (s.flipT > 0 && s.flipFrom === 'floor');
      var top = py - PLAYER_H / 2;
      // Body, visor, antenna, little feet — mirrored when upside down.
      P.rect(PLAYER_X - PLAYER_W / 2, top, PLAYER_W, PLAYER_H, [64, 224, 255]);
      P.rect(PLAYER_X - PLAYER_W / 2, top, PLAYER_W, 22, [16, 120, 160]);
      var visorY = up ? top + PLAYER_H - 58 : top + 26;
      P.rect(PLAYER_X - 34, visorY, 68, 26, [10, 30, 46]);
      P.circle(PLAYER_X - 14, visorY + 13, 7, [255, 255, 255, 0.95]);
      P.circle(PLAYER_X + 14, visorY + 13, 7, [255, 255, 255, 0.95]);
      var antY = up ? top + PLAYER_H : top;
      var antDir = up ? 1 : -1;
      P.rect(PLAYER_X - 4, antY + (antDir > 0 ? 0 : -26), 8, 26, [255, 255, 255, 0.9]);
      P.circle(PLAYER_X, antY + antDir * 34, 10, [255, 176, 32]);
      var feetY = up ? top : top + PLAYER_H;
      var feetDir = up ? -1 : 1;
      P.rect(PLAYER_X - 38, feetY + (feetDir > 0 ? 0 : -14), 30, 14, [16, 120, 160]);
      P.rect(PLAYER_X + 8, feetY + (feetDir > 0 ? 0 : -14), 30, 14, [16, 120, 160]);
      // Flip trail: a fading ghost of where the robot just was.
      if (midFlip) {
        var ghostY = railCentre(s.flipFrom);
        P.rect(PLAYER_X - PLAYER_W / 2, ghostY - PLAYER_H / 2, PLAYER_W, PLAYER_H,
          [64, 224, 255, 0.25 * (1 - s.flipT)]);
      }
    }
    // Hit flash washes the frame red for a beat.
    if (s.flash > 0) {
      P.rect(0, 0, W, H, [255, 40, 40, s.flash * 0.5]);
    }
    // HUD: labels clear of the big numbers, above the badge zone (y 272+).
    P.rect(0, 0, W, 400, [20, 8, 38, 0.45]);
    P.text('SCORE', 70, 100, 48, [255, 255, 255, 0.85], 'left');
    P.text(String(s.score), 70, 215, 96, [255, 220, 80], 'left');
    P.text('TIME', W - 70, 100, 48, [255, 255, 255, 0.85], 'right');
    P.text(String(Math.ceil(s.timeLeft)), W - 70, 215, 96, [255, 255, 255], 'right');
    // Hearts as three small cyan squares under the timer.
    for (var l = 0; l < 3; l++) {
      var lx = W - 70 - l * 74;
      var alive = l < s.hearts;
      P.rect(lx - 32, 306, 44, 44, alive ? [64, 224, 255] : [255, 255, 255, 0.25]);
    }
    if (s.over) {
      P.rect(0, 760, W, 400, [20, 8, 38, 0.82]);
      P.text(s.hearts > 0 ? 'TIME UP!' : 'ROBOT DOWN!', W / 2, 900, 120, [255, 220, 80], 'center');
      P.text('SCORE ' + s.score + '  ·  BOLTS ' + s.bolts + '  ·  FLIPS ' + s.flips, W / 2, 1030, 56, [255, 255, 255], 'center');
    }
  }

  return {
    W: W, H: H, GAME_SECONDS: GAME_SECONDS,
    FLOOR_Y: FLOOR_Y, CEIL_Y: CEIL_Y, PLAYER_X: PLAYER_X,
    createGame: createGame, step: step, draw: draw, playerY: playerY,
    spawnChunk: spawnChunk
  };
});
