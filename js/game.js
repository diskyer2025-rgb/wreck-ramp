/* Wreck Ramp — vanilla Canvas + Matter.js */
(function () {
  "use strict";

  var Engine = Matter.Engine;
  var World = Matter.World;
  var Bodies = Matter.Bodies;
  var Body = Matter.Body;
  var Constraint = Matter.Constraint;
  var Composite = Matter.Composite;
  var Events = Matter.Events;
  var Vector = Matter.Vector;

  var PX_PER_METER = 48;
  var BEST_KEY = "wreckRamp.bestMeters";
  var HINT_MS = 3000;
  var WRECK_FREEZE_MS = 520;
  var RV_FAKE_MS = 1500;
  var MAX_RV_PER_RUN = 1;

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var elDistance = document.getElementById("distance");
  var elBest = document.getElementById("best");
  var elHint = document.getElementById("hint");
  var elWreck = document.getElementById("wreck-overlay");
  var elWreckStats = document.getElementById("wreck-stats");
  var elRetry = document.getElementById("btn-retry");
  var elContinue = document.getElementById("btn-continue");
  var elAd = document.getElementById("ad-overlay");
  var elAdTimer = document.getElementById("ad-timer");

  var dpr = 1;
  var W = 800;
  var H = 450;

  var engine;
  var world;
  var chassis;
  var wheelA;
  var wheelB;
  var roofSensor;
  var carConstraints = [];
  var terrainBodies = [];
  var terrainFrom = 0;
  var terrainTo = 0;
  var SEGMENT = 32;
  var TERRAIN_DEPTH = 140;

  var gassing = false;
  var runStart = 0;
  var startX = 0;
  var maxX = 0;
  var distanceM = 0;
  var bestM = 0;
  var wrecked = false;
  var wreckFreezeUntil = 0;
  var wreckOffered = false;
  var rvUsedThisRun = 0;
  var adPlaying = false;
  var paused = false;

  var camera = { x: 0, y: 0 };
  var shake = 0;
  var dust = [];
  var clouds = [];
  var lastT = 0;
  var roofHit = false;
  var upsideMs = 0;

  try {
    bestM = Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0);
  } catch (e) {
    bestM = 0;
  }
  elBest.textContent = "BEST " + bestM + " m";

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  /* ---- procedural ground (y-down: smaller y = higher hill) ---- */
  function hash01(n) {
    var s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function groundY(x) {
    var n = x * 0.00215;
    var rise = 0;
    rise += Math.sin(n * 1.15) * 42;
    rise += Math.sin(n * 0.41 + 1.7) * 78;
    rise += Math.sin(n * 2.55 + 4.2) * 16;
    var zone = Math.floor(x / 620);
    var r = hash01(zone + 9);
    var frac = (x - zone * 620) / 620;
    if (r > 0.28) {
      var peak = 40 + r * 72;
      var up = 0.28 + r * 0.1;
      var down = up + 0.16;
      if (frac < up) {
        var t = frac / up;
        t = t * t;
        rise += peak * t;
      } else if (frac < down) {
        var t2 = (frac - up) / (down - up);
        rise += peak * (1 - t2 * 0.35);
      } else {
        var t3 = (frac - down) / (1 - down);
        rise += peak * 0.65 * (1 - t3);
      }
    }
    var base = 380;
    return base - rise;
  }

  function buildTerrainRange(fromX, toX) {
    fromX = Math.floor(fromX / SEGMENT) * SEGMENT;
    toX = Math.ceil(toX / SEGMENT) * SEGMENT;
    if (toX <= terrainTo && fromX >= terrainFrom && terrainBodies.length) return;
    var start = terrainTo;
    if (!terrainBodies.length) start = fromX;
    if (fromX < terrainFrom && terrainBodies.length) {
      /* rebuild if we somehow go backwards */
      clearTerrain();
      start = fromX;
    }
    for (var x = start; x < toX; x += SEGMENT) {
      var x1 = x;
      var x2 = x + SEGMENT;
      var y1 = groundY(x1);
      var y2 = groundY(x2);
      var verts = [
        { x: x1 - 2, y: y1 },
        { x: x2 + 2, y: y2 },
        { x: x2 + 2, y: y2 + TERRAIN_DEPTH },
        { x: x1 - 2, y: y1 + TERRAIN_DEPTH },
      ];
      var cx = (x1 + x2) / 2;
      var cy = (y1 + y2) / 2 + TERRAIN_DEPTH * 0.5;
      var body = Bodies.fromVertices(cx, cy, verts, {
        isStatic: true,
        friction: 1,
        frictionStatic: 1.2,
        restitution: 0,
        slop: 0.03,
        label: "ground",
      }, true);
      if (!body) {
        var dx = x2 - x1;
        var dy = y2 - y1;
        var len = Math.sqrt(dx * dx + dy * dy);
        var angle = Math.atan2(dy, dx);
        body = Bodies.rectangle(cx, (y1 + y2) / 2 + 40, len + 8, 80, {
          isStatic: true,
          angle: angle,
          friction: 1,
          restitution: 0,
          label: "ground",
        });
      }
      terrainBodies.push(body);
      Composite.add(world, body);
    }
    terrainFrom = terrainBodies.length ? Math.min(terrainFrom, fromX) : fromX;
    if (!terrainBodies.length) terrainFrom = fromX;
    terrainTo = toX;
    pruneTerrain(fromX);
  }

  function pruneTerrain(keepFrom) {
    var cut = keepFrom - 900;
    while (terrainBodies.length > 4) {
      var b = terrainBodies[0];
      if (b.position.x > cut) break;
      Composite.remove(world, b);
      terrainBodies.shift();
    }
    if (terrainBodies.length) terrainFrom = terrainBodies[0].position.x;
  }

  function clearTerrain() {
    for (var i = 0; i < terrainBodies.length; i++) Composite.remove(world, terrainBodies[i]);
    terrainBodies = [];
    terrainFrom = 0;
    terrainTo = 0;
  }

  function makeWheel(x, y) {
    return Bodies.circle(x, y, 15, {
      friction: 1.2,
      frictionStatic: 1.5,
      restitution: 0.05,
      density: 0.0035,
      slop: 0.02,
      label: "wheel",
    });
  }

  function createCar(x, y) {
    var group = Body.nextGroup(true);
    chassis = Bodies.rectangle(x, y, 70, 16, {
      density: 0.002,
      friction: 0.3,
      restitution: 0.05,
      chamfer: { radius: 4 },
      collisionFilter: { group: group },
      label: "chassis",
    });
    wheelA = makeWheel(x - 26, y + 18);
    wheelB = makeWheel(x + 28, y + 18);
    wheelA.collisionFilter.group = group;
    wheelB.collisionFilter.group = group;
    roofSensor = Bodies.rectangle(x, y - 16, 64, 8, {
      isSensor: true,
      density: 0.00001,
      collisionFilter: { group: group },
      label: "roof",
    });
    var axelA = Constraint.create({
      bodyA: chassis,
      bodyB: wheelA,
      pointA: { x: -26, y: 18 },
      stiffness: 0.7,
      damping: 0.15,
      length: 0,
    });
    var axelB = Constraint.create({
      bodyA: chassis,
      bodyB: wheelB,
      pointA: { x: 28, y: 18 },
      stiffness: 0.7,
      damping: 0.15,
      length: 0,
    });
    var roofJoin = Constraint.create({
      bodyA: chassis,
      bodyB: roofSensor,
      pointA: { x: 0, y: -16 },
      stiffness: 1,
      length: 0,
    });
    var roofJoin2 = Constraint.create({
      bodyA: chassis,
      bodyB: roofSensor,
      pointA: { x: 20, y: -16 },
      pointB: { x: 20, y: 0 },
      stiffness: 1,
      length: 0,
    });
    carConstraints = [axelA, axelB, roofJoin, roofJoin2];
    Composite.add(world, [chassis, wheelA, wheelB, roofSensor, axelA, axelB, roofJoin, roofJoin2]);
  }

  function removeCar() {
    if (!chassis) return;
    Composite.remove(world, [chassis, wheelA, wheelB, roofSensor].concat(carConstraints));
    chassis = wheelA = wheelB = roofSensor = null;
    carConstraints = [];
  }

  function seedClouds() {
    clouds = [];
    for (var i = 0; i < 10; i++) {
      clouds.push({
        x: i * 280 + hash01(i * 3) * 120,
        y: 40 + hash01(i * 7) * 110,
        s: 0.7 + hash01(i * 11) * 0.8,
        par: 0.35 + hash01(i) * 0.4,
      });
    }
  }

  function startRun(revive) {
    if (!engine) {
      engine = Engine.create({
        gravity: { x: 0, y: 1.0 },
        enableSleeping: false,
      });
      world = engine.world;
      engine.positionIterations = 12;
      engine.velocityIterations = 10;
      Events.on(engine, "collisionStart", onCollision);
    }
    gassing = false;
    wrecked = false;
    wreckOffered = false;
    adPlaying = false;
    paused = false;
    shake = 0;
    dust = [];
    roofHit = false;
    upsideMs = 0;
    elWreck.classList.add("hidden");
    elWreck.setAttribute("aria-hidden", "true");
    elAd.classList.add("hidden");
    elHint.classList.remove("gone");

    if (!revive) {
      rvUsedThisRun = 0;
      runStart = performance.now();
      clearTerrain();
      removeCar();
      seedClouds();
      var spawnX = 160;
      var gy = groundY(spawnX);
      createCar(spawnX, gy - 42);
      startX = chassis.position.x;
      maxX = startX;
      distanceM = 0;
      buildTerrainRange(spawnX - 400, spawnX + 2200);
      camera.x = chassis.position.x - W * 0.32;
      camera.y = chassis.position.y - H * 0.58;
    } else {
      /* stand the car back up near current x */
      var x = chassis.position.x;
      var y = groundY(x) - 44;
      Body.setPosition(chassis, { x: x, y: y });
      Body.setAngle(chassis, 0);
      Body.setVelocity(chassis, { x: 2.2, y: 0 });
      Body.setAngularVelocity(chassis, 0);
      Body.setPosition(wheelA, { x: x - 26, y: y + 18 });
      Body.setPosition(wheelB, { x: x + 28, y: y + 18 });
      Body.setAngle(wheelA, 0);
      Body.setAngle(wheelB, 0);
      Body.setVelocity(wheelA, { x: 2.2, y: 0 });
      Body.setVelocity(wheelB, { x: 2.2, y: 0 });
      Body.setAngularVelocity(wheelA, 0.3);
      Body.setAngularVelocity(wheelB, 0.3);
      Body.setPosition(roofSensor, { x: x, y: y - 16 });
      Body.setAngle(roofSensor, 0);
      Body.setVelocity(roofSensor, { x: 2.2, y: 0 });
      Body.setAngularVelocity(roofSensor, 0);
      roofHit = false;
      upsideMs = 0;
      wrecked = false;
    }
    updateHud();
  }

  function onCollision(evt) {
    if (wrecked) return;
    var pairs = evt.pairs;
    for (var i = 0; i < pairs.length; i++) {
      var a = pairs[i].bodyA;
      var b = pairs[i].bodyB;
      var labels = a.label + "+" + b.label;
      if (labels.indexOf("roof") !== -1 && labels.indexOf("ground") !== -1) {
        roofHit = true;
      }
    }
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function spawnDust(x, y, n, speed) {
    for (var i = 0; i < n; i++) {
      dust.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.4) * 8,
        vx: -1.5 - Math.random() * (2 + speed),
        vy: -Math.random() * 2.4,
        life: 1,
        r: 3 + Math.random() * 6,
      });
    }
  }

  function capSpeeds() {
    var bodies = [chassis, wheelA, wheelB, roofSensor];
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (!b) continue;
      var sp = Math.sqrt(b.velocity.x * b.velocity.x + b.velocity.y * b.velocity.y);
      if (sp > 16) {
        Body.setVelocity(b, { x: (b.velocity.x / sp) * 16, y: (b.velocity.y / sp) * 16 });
      }
    }
  }

  function applyGas(dt) {
    if (!gassing || wrecked || !chassis) return;
    var maxSpin = 0.38;
    var kick = 0.022;
    [wheelA, wheelB].forEach(function (w, idx) {
      var extra = idx === 1 ? 1.06 : 1;
      if (w.angularVelocity < maxSpin) {
        Body.setAngularVelocity(w, Math.min(maxSpin, w.angularVelocity + kick * extra));
      }
    });
    var forward = { x: 0.00045 * chassis.mass, y: 0 };
    Body.applyForce(chassis, chassis.position, forward);
    if (Math.random() < 0.45) {
      spawnDust(wheelA.position.x, wheelA.position.y + 12, 1, Math.abs(wheelA.angularVelocity));
    }
  }

  function checkWreck(dt) {
    if (wrecked || !chassis) return;
    var ang = Math.abs(wrapAngle(chassis.angle));
    if (ang > 1.05) upsideMs += dt;
    else upsideMs = Math.max(0, upsideMs - dt * 2);

    var flipped = ang > 2.15 || (ang > 1.45 && upsideMs > 380);
    var buried = chassis.position.y > groundY(chassis.position.x) + 40;
    if (flipped || roofHit || buried) {
      doWreck();
    }
  }

  function doWreck() {
    if (wrecked) return;
    wrecked = true;
    gassing = false;
    wreckOffered = false;
    wreckFreezeUntil = performance.now() + WRECK_FREEZE_MS;
    shake = 18;
    spawnDust(chassis.position.x, chassis.position.y, 18, 4);
    saveBest();
  }

  function saveBest() {
    if (distanceM > bestM) {
      bestM = distanceM;
      try {
        localStorage.setItem(BEST_KEY, String(bestM));
      } catch (e) {}
    }
    updateHud();
  }

  function updateHud() {
    elDistance.textContent = distanceM + " m";
    elBest.textContent = "BEST " + bestM + " m";
    var age = performance.now() - runStart;
    if (age > HINT_MS || wrecked) elHint.classList.add("gone");
    else elHint.classList.remove("gone");
  }

  function offerWreckUi() {
    if (wreckOffered) return;
    wreckOffered = true;
    elWreckStats.textContent = distanceM + " m  ·  best " + bestM + " m";
    var canRv = rvUsedThisRun < MAX_RV_PER_RUN;
    elContinue.classList.toggle("hidden", !canRv);
    elWreck.classList.remove("hidden");
    elWreck.setAttribute("aria-hidden", "false");
  }

  // Rewarded continue — AT MOST ONCE per run.
  // CrazyGames Rewarded (SDK) plugs in HERE (inside offerRewardedContinue):
  //   Replace the fake 1.5s timeout with CrazyGames.SDK.ad.requestAd("rewarded", ...).
  //   On adFinished: revive upright. On adError: do not grant revive (retry only).
  //   Keep rvUsedThisRun / MAX_RV_PER_RUN so a run never grants more than one revive.
  function offerRewardedContinue() {
    if (rvUsedThisRun >= MAX_RV_PER_RUN || adPlaying) return;
    adPlaying = true;
    paused = true;
    elWreck.classList.add("hidden");
    elAd.classList.remove("hidden");
    var t0 = performance.now();
    function tickAd() {
      var left = Math.max(0, RV_FAKE_MS - (performance.now() - t0));
      elAdTimer.textContent = (left / 1000).toFixed(1) + "s";
      if (left > 0) {
        requestAnimationFrame(tickAd);
      } else {
        elAd.classList.add("hidden");
        adPlaying = false;
        paused = false;
        rvUsedThisRun += 1;
        startRun(true);
      }
    }
    tickAd();
  }

  function retryNow() {
    elWreck.classList.add("hidden");
    startRun(false);
  }

  elRetry.addEventListener("click", function (e) {
    e.preventDefault();
    retryNow();
  });
  elContinue.addEventListener("click", function (e) {
    e.preventDefault();
    offerRewardedContinue();
  });

  function setGas(on) {
    if (adPlaying) return;
    if (wrecked) {
      if (on && wreckOffered && performance.now() >= wreckFreezeUntil) {
        retryNow();
      }
      return;
    }
    gassing = !!on;
  }

  window.addEventListener("keydown", function (e) {
    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      setGas(true);
    }
    if ((e.code === "KeyR" || e.key === "r") && wrecked && wreckOffered) retryNow();
  });
  window.addEventListener("keyup", function (e) {
    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      setGas(false);
    }
  });
  canvas.addEventListener("mousedown", function (e) {
    e.preventDefault();
    setGas(true);
  });
  window.addEventListener("mouseup", function () {
    setGas(false);
  });
  canvas.addEventListener(
    "touchstart",
    function (e) {
      e.preventDefault();
      setGas(true);
    },
    { passive: false }
  );
  window.addEventListener(
    "touchend",
    function (e) {
      e.preventDefault();
      setGas(false);
    },
    { passive: false }
  );
  window.addEventListener("blur", function () {
    setGas(false);
  });

  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#5ec8ff");
    g.addColorStop(0.55, "#b8e4ff");
    g.addColorStop(1, "#f4e2a8");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawClouds() {
    ctx.fillStyle = "rgba(255,255,255,0.82)";
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      var sx = c.x - camera.x * c.par;
      sx = ((sx % (W + 400)) + (W + 400)) % (W + 400) - 80;
      var sy = c.y;
      var s = c.s;
      ctx.beginPath();
      ctx.arc(sx, sy, 22 * s, 0, Math.PI * 2);
      ctx.arc(sx + 24 * s, sy - 8 * s, 18 * s, 0, Math.PI * 2);
      ctx.arc(sx + 46 * s, sy + 2 * s, 20 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGround() {
    var x0 = camera.x - 40;
    var x1 = camera.x + W + 40;
    ctx.beginPath();
    ctx.moveTo(x0 - camera.x, H + 20);
    for (var x = x0; x <= x1; x += 10) {
      var y = groundY(x) - camera.y;
      ctx.lineTo(x - camera.x, y);
    }
    ctx.lineTo(x1 - camera.x, H + 40);
    ctx.closePath();
    ctx.fillStyle = "#6fb43c";
    ctx.fill();

    ctx.beginPath();
    var dirtTop = 14;
    ctx.moveTo(x0 - camera.x, H + 20);
    for (var x = x0; x <= x1; x += 10) {
      ctx.lineTo(x - camera.x, groundY(x) - camera.y + dirtTop);
    }
    ctx.lineTo(x1 - camera.x, H + 40);
    ctx.closePath();
    ctx.fillStyle = "#8a5a32";
    ctx.fill();

    ctx.strokeStyle = "#3d7a1e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (var x = x0; x <= x1; x += 10) {
      var y = groundY(x) - camera.y;
      if (x === x0) ctx.moveTo(x - camera.x, y);
      else ctx.lineTo(x - camera.x, y);
    }
    ctx.stroke();
  }

  function drawWheel(w) {
    ctx.save();
    ctx.translate(w.position.x - camera.x, w.position.y - camera.y);
    ctx.rotate(w.angle);
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = "#2b2430";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fillStyle = "#f0c94a";
    ctx.fill();
    ctx.strokeStyle = "#2b2430";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.moveTo(0, -8);
    ctx.lineTo(0, 8);
    ctx.stroke();
    ctx.restore();
  }

  function drawCar() {
    if (!chassis) return;
    drawWheel(wheelA);
    drawWheel(wheelB);
    ctx.save();
    ctx.translate(chassis.position.x - camera.x, chassis.position.y - camera.y);
    ctx.rotate(chassis.angle);
    /* body */
    ctx.fillStyle = "#ff5a32";
    roundRect(ctx, -40, -16, 80, 26, 6);
    ctx.fill();
    ctx.fillStyle = "#ffd56a";
    roundRect(ctx, -8, -28, 36, 16, 5);
    ctx.fill();
    ctx.fillStyle = "#7ad3ff";
    roundRect(ctx, -2, -25, 24, 11, 3);
    ctx.fill();
    /* lights */
    ctx.fillStyle = "#fff1a8";
    ctx.fillRect(32, -8, 8, 8);
    ctx.fillStyle = "#ff8a6a";
    ctx.fillRect(-40, -8, 6, 8);
    /* spoiler */
    ctx.fillStyle = "#2b2430";
    ctx.fillRect(-40, -22, 16, 5);
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawDust() {
    for (var i = 0; i < dust.length; i++) {
      var p = dust[i];
      ctx.globalAlpha = Math.max(0, p.life) * 0.45;
      ctx.fillStyle = "#c9a06a";
      ctx.beginPath();
      ctx.arc(p.x - camera.x, p.y - camera.y, p.r * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawGasFlame() {
    if (!gassing || wrecked || !chassis) return;
    ctx.save();
    ctx.translate(chassis.position.x - camera.x, chassis.position.y - camera.y);
    ctx.rotate(chassis.angle);
    ctx.fillStyle = Math.random() > 0.5 ? "#ffd24a" : "#ff7a2d";
    ctx.beginPath();
    ctx.moveTo(-40, 2);
    ctx.lineTo(-52 - Math.random() * 10, 6);
    ctx.lineTo(-40, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function step(now) {
    requestAnimationFrame(step);
    if (!lastT) lastT = now;
    var dt = Math.min(32, now - lastT);
    lastT = now;

    if (!paused && engine) {
      applyGas(dt);
      Engine.update(engine, dt);
      capSpeeds();
      if (chassis) {
        maxX = Math.max(maxX, chassis.position.x);
        distanceM = Math.max(0, Math.floor((maxX - startX) / PX_PER_METER));
        buildTerrainRange(chassis.position.x - 500, chassis.position.x + 2400);
        var tx = chassis.position.x - W * 0.32;
        var ty = chassis.position.y - H * 0.55;
        camera.x += (tx - camera.x) * 0.12;
        camera.y += (ty - camera.y) * 0.08;
        checkWreck(dt);
      }
      for (var i = dust.length - 1; i >= 0; i--) {
        var p = dust[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.06;
        p.life -= 0.03;
        if (p.life <= 0) dust.splice(i, 1);
      }
    }

    if (wrecked && shake > 0) shake *= 0.86;
    else shake *= 0.8;
    if (wrecked && !wreckOffered && now >= wreckFreezeUntil) offerWreckUi();
    updateHud();

    var sx = wrecked ? (Math.random() - 0.5) * shake : 0;
    var sy = wrecked ? (Math.random() - 0.5) * shake : 0;
    ctx.save();
    ctx.translate(sx, sy);
    drawSky();
    drawClouds();
    drawGround();
    drawDust();
    drawCar();
    drawGasFlame();
    ctx.restore();
  }

  startRun(false);
  requestAnimationFrame(step);
})();
