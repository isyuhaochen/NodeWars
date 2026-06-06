(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const TAU = NW.TAU;
  const game = NW.game;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  let DPR = 1;
  let bgCanvas = null;
  let minimapCanvas = null;
  let minimapStamp = "";
  let minimapLastBuild = -Infinity;
  const armySpriteCache = new Map();

  function setupCanvas() {
    DPR = Math.min(2.25, window.devicePixelRatio || 1);
    canvas.width = Math.round(CONFIG.W * DPR);
    canvas.height = Math.round(CONFIG.H * DPR);
    canvas.style.width = CONFIG.W + "px";
    canvas.style.aspectRatio = CONFIG.W + " / " + CONFIG.H;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (game.castles.length) renderBackgroundLayer();
  }

  function mapDensity() {
    const count = game.castles.length || game.settings.castleCount || 0;
    return Math.max(0, Math.min(1, (count - 70) / 130));
  }

  function hexA(hex, a) {
    const h = hex.replace("#", "");
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
  }

  function shade(hex, f) {
    const h = hex.replace("#", "");
    let r = parseInt(h.slice(0, 2), 16);
    let g = parseInt(h.slice(2, 4), 16);
    let b = parseInt(h.slice(4, 6), 16);
    if (f >= 0) {
      r += (255 - r) * f;
      g += (255 - g) * f;
      b += (255 - b) * f;
    } else {
      r *= 1 + f;
      g *= 1 + f;
      b *= 1 + f;
    }
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }

  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function label(g, text, x, y, size, color) {
    g.font = `bold ${size}px "Noto Sans SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 3.2;
    g.strokeStyle = "rgba(0,0,0,0.56)";
    g.strokeText(text, x, y);
    g.fillStyle = color || "#fff";
    g.fillText(text, x, y);
  }

  function drawPolyline(g, points) {
    if (!points || !points.length) return;
    g.beginPath();
    g.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, points[i].y);
  }

  function drawLake(g, lake, water, bank) {
    g.save();
    g.translate(lake.x, lake.y);
    g.rotate(lake.a || 0);
    g.beginPath();
    g.ellipse(0, 0, lake.rx + 13, lake.ry + 10, 0, 0, TAU);
    g.fillStyle = bank;
    g.fill();
    g.beginPath();
    g.ellipse(0, 0, lake.rx + 5, lake.ry + 4, 0, 0, TAU);
    g.fillStyle = water.dark;
    g.fill();
    g.beginPath();
    g.ellipse(0, 0, lake.rx, lake.ry, 0, 0, TAU);
    g.fillStyle = water.light;
    g.fill();
    g.beginPath();
    g.ellipse(lake.rx * -0.16, lake.ry * -0.18, lake.rx * 0.58, lake.ry * 0.34, 0, 0, TAU);
    g.strokeStyle = "rgba(255,255,255,0.20)";
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  }

  function drawRiverLine(g, river, water, bank) {
    if (!river || !river.points || river.points.length < 2) return;
    drawPolyline(g, river.points);
    g.strokeStyle = bank;
    g.lineWidth = river.width + 19;
    g.stroke();

    drawPolyline(g, river.points);
    g.strokeStyle = water.dark;
    g.lineWidth = river.width + 7;
    g.stroke();

    drawPolyline(g, river.points);
    g.strokeStyle = water.light;
    g.lineWidth = river.width;
    g.stroke();

    g.setLineDash([18, 22]);
    drawPolyline(g, river.points);
    g.strokeStyle = "rgba(255,255,255,0.22)";
    g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
  }

  function drawWater(g, terrain) {
    if (!terrain) return;
    const M = CONFIG.map;
    const water = {
      dark: hexA(M.waterDark, 0.85),
      light: hexA(M.water, 0.92),
    };
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const lake of terrain.lakes || []) drawLake(g, lake, water, M.bank);
    for (const river of terrain.rivers || []) drawRiverLine(g, river, water, M.bank);
    g.restore();
  }

  function drawMountains(g, terrain) {
    if (!terrain) return;
    const M = CONFIG.map;
    g.save();
    for (const m of terrain.mountains) {
      for (let i = 0; i < m.n; i++) {
        const r = m.r * (0.72 + i * 0.13);
        const x = m.x + (i - (m.n - 1) / 2) * r * 0.82;
        const y = m.y + i * 5;
        g.beginPath();
        g.moveTo(x - r, y + r * 0.82);
        g.lineTo(x, y - r * 0.82);
        g.lineTo(x + r, y + r * 0.82);
        g.closePath();
        g.fillStyle = hexA(M.mountain, 0.44);
        g.fill();
        g.strokeStyle = hexA(M.mountainDark, 0.42);
        g.lineWidth = 1.1;
        g.stroke();

        g.beginPath();
        g.moveTo(x, y - r * 0.82);
        g.lineTo(x + r * 0.26, y - r * 0.2);
        g.lineTo(x, y - r * 0.04);
        g.lineTo(x - r * 0.22, y - r * 0.24);
        g.closePath();
        g.fillStyle = "rgba(248,238,205,0.38)";
        g.fill();
      }
    }
    g.restore();
  }

  function drawGrovesAndFlowers(g, terrain) {
    if (!terrain) return;
    const M = CONFIG.map;
    g.save();

    for (const grove of terrain.groves) {
      for (let i = 0; i < grove.count; i++) {
        const a = (i / grove.count) * TAU + grove.r * 0.11;
        const d = grove.r * (0.25 + (i % 4) * 0.22);
        const x = grove.x + Math.cos(a) * d;
        const y = grove.y + Math.sin(a) * d;
        g.beginPath();
        g.arc(x, y, 2.2 + (i % 3), 0, TAU);
        g.fillStyle = i % 2 ? hexA(M.grass, 0.43) : hexA(M.grassDark, 0.38);
        g.fill();
      }
    }

    for (const f of terrain.flowers) {
      g.fillStyle = f.kind === "a" ? hexA(M.flowerA, 0.62) : hexA(M.flowerB, 0.58);
      g.fillRect(f.x, f.y, f.s, f.s);
    }

    g.restore();
  }

  function drawBridge(g, edge) {
    if (!edge.bridge) return;
    const M = CONFIG.map;
    const p = edge.bridge;
    let idx = 1;
    let best = Infinity;
    for (let i = 1; i < edge.points.length; i++) {
      const d = NW.dist(p, edge.points[i]);
      if (d < best) { best = d; idx = i; }
    }
    const a = edge.points[Math.max(0, idx - 1)];
    const b = edge.points[Math.min(edge.points.length - 1, idx + 1)];
    const angle = Math.atan2(b.y - a.y, b.x - a.x);

    g.save();
    g.translate(p.x, p.y);
    g.rotate(angle);
    g.fillStyle = M.bridgeWood;
    g.strokeStyle = M.bridgeEdge;
    g.lineWidth = 1.3;
    roundRect(g, -18, -9, 36, 18, 3);
    g.fill();
    g.stroke();
    g.strokeStyle = "rgba(255,226,168,0.35)";
    for (let x = -12; x <= 12; x += 8) {
      g.beginPath();
      g.moveTo(x, -8);
      g.lineTo(x, 8);
      g.stroke();
    }
    g.restore();
  }

  function drawRoadsInto(g) {
    const M = CONFIG.map;
    const dense = mapDensity();
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";

    for (const edge of game.edges) {
      drawPolyline(g, edge.points);
      g.strokeStyle = M.roadEdge;
      g.lineWidth = 9.5 + dense * 2.5;
      g.stroke();

      drawPolyline(g, edge.points);
      g.strokeStyle = M.roadBody;
      g.lineWidth = 5.8 + dense * 1.6;
      g.stroke();
    }

    g.setLineDash([3, 9]);
    g.strokeStyle = M.roadCenter;
    g.lineWidth = 1.55 + dense * 0.45;
    for (const edge of game.edges) {
      drawPolyline(g, edge.points);
      g.stroke();
    }
    g.setLineDash([]);

    for (const edge of game.edges) drawBridge(g, edge);
    g.restore();
  }

  function drawCompass(g, cx, cy, r) {
    const M = CONFIG.map;
    g.save();
    g.translate(cx, cy);
    g.globalAlpha = 0.5;
    g.strokeStyle = M.ink;
    g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
    g.beginPath(); g.arc(0, 0, r * 0.7, 0, TAU); g.stroke();
    for (let k = 0; k < 4; k++) {
      const a = k * (TAU / 4) - TAU / 4;
      g.globalAlpha = k === 0 ? 0.62 : 0.5;
      g.fillStyle = M.ink;
      g.beginPath();
      g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      g.lineTo(Math.cos(a + 0.34) * r * 0.24, Math.sin(a + 0.34) * r * 0.24);
      g.lineTo(Math.cos(a - 0.34) * r * 0.24, Math.sin(a - 0.34) * r * 0.24);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 0.7;
    g.fillStyle = M.ink;
    g.font = `bold ${Math.round(r * 0.4)}px "Noto Sans SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("N", 0, -r - r * 0.32);
    g.restore();
  }

  function renderBackgroundLayer() {
    if (!bgCanvas) bgCanvas = document.createElement("canvas");
    const W = CONFIG.W;
    const H = CONFIG.H;
    const M = CONFIG.map;
    bgCanvas.width = Math.round(W * DPR);
    bgCanvas.height = Math.round(H * DPR);
    const g = bgCanvas.getContext("2d");
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const brng = NW.rngFrom(game._seedInt || 1, "background");

    const base = g.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, M.paper1);
    base.addColorStop(0.55, M.landLight);
    base.addColorStop(1, M.paper2);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);

    for (let i = 0; i < 10; i++) {
      const x = brng() * W;
      const y = brng() * H;
      const rad = 90 + brng() * 170;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, brng() < 0.55 ? M.landLight : M.landDark);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = 0.22 + brng() * 0.12;
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;

    g.strokeStyle = M.grat;
    g.lineWidth = 1;
    for (let x = 80; x < W; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 80; y < H; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

    drawWater(g, game.terrain);
    drawMountains(g, game.terrain);
    drawGrovesAndFlowers(g, game.terrain);

    for (let i = 0, n = Math.floor(W * H / 1150); i < n; i++) {
      const x = brng() * W;
      const y = brng() * H;
      const s = brng() * 1.6 + 0.4;
      g.globalAlpha = 0.08 + brng() * 0.15;
      g.fillStyle = M.speck;
      g.fillRect(x, y, s, s);
    }
    g.globalAlpha = 1;

    drawRoadsInto(g);

    const vig = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.75);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, M.vignette);
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);

    g.globalAlpha = 0.35;
    g.strokeStyle = M.ink;
    g.lineWidth = 2;
    g.strokeRect(10, 10, W - 20, H - 20);
    g.lineWidth = 1;
    g.strokeRect(15, 15, W - 30, H - 30);
    g.globalAlpha = 1;
    drawCompass(g, W - 60, H - 60, 24);
  }

  function drawBackground() {
    if (bgCanvas) {
      ctx.drawImage(bgCanvas, 0, 0, CONFIG.W, CONFIG.H);
      return;
    }
    ctx.fillStyle = CONFIG.colors.bg || "#0e1218";
    ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
  }

  function clampCamera() {
    const cam = game.camera;
    if (!cam) return;
    cam.zoom = Math.max(cam.minZoom || 1, Math.min(cam.maxZoom || 2.8, cam.zoom || 1));
    const vw = CONFIG.W / cam.zoom;
    const vh = CONFIG.H / cam.zoom;
    cam.x = Math.max(0, Math.min(CONFIG.W - vw, cam.x || 0));
    cam.y = Math.max(0, Math.min(CONFIG.H - vh, cam.y || 0));
  }

  function applyCamera() {
    clampCamera();
    const cam = game.camera;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, CONFIG.W, CONFIG.H);
    ctx.clip();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
  }

  function restoreCamera() {
    ctx.restore();
  }

  function worldToScreen(x, y) {
    const cam = game.camera || { x: 0, y: 0, zoom: 1 };
    return {
      x: (x - cam.x) * cam.zoom,
      y: (y - cam.y) * cam.zoom,
    };
  }

  function viewBounds(pad) {
    const cam = game.camera || { x: 0, y: 0, zoom: 1 };
    const p = pad || 0;
    return {
      x0: cam.x - p,
      y0: cam.y - p,
      x1: cam.x + CONFIG.W / cam.zoom + p,
      y1: cam.y + CONFIG.H / cam.zoom + p,
    };
  }

  function pointInBounds(p, bounds) {
    return p && p.x >= bounds.x0 && p.x <= bounds.x1 && p.y >= bounds.y0 && p.y <= bounds.y1;
  }

  function polylineInBounds(points, bounds) {
    if (!points || !points.length) return false;
    for (const p of points) if (pointInBounds(p, bounds)) return true;
    return false;
  }

  function drawDispatches() {
    const bounds = viewBounds(28);
    for (const d of game.dispatches) {
      if (d.remaining <= 0) continue;
      if (!polylineInBounds(d.points, bounds)) continue;
      const meta = NW.factionMeta(d.owner);
      drawPolyline(ctx, d.points);
      ctx.strokeStyle = hexA(meta.primary, 0.14);
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 8]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawSoldierShield(g, meta) {
    g.fillStyle = meta.primary;
    g.beginPath();
    g.arc(0, 0, 5.8, Math.PI * 0.12, Math.PI * 1.88);
    g.lineTo(0, 8);
    g.closePath();
    g.fill();
    g.strokeStyle = shade(meta.dark, -0.25);
    g.lineWidth = 1.1;
    g.stroke();
    g.fillStyle = meta.accent;
    g.fillRect(-1.1, -4, 2.2, 8);
  }

  function drawSoldierSpear(g, meta) {
    g.strokeStyle = shade(meta.dark, -0.2);
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(-6, 5);
    g.lineTo(8, -6);
    g.stroke();
    g.fillStyle = meta.primary;
    g.beginPath();
    g.moveTo(8, -6);
    g.lineTo(1, -5);
    g.lineTo(5, 1);
    g.closePath();
    g.fill();
    g.fillStyle = meta.dark;
    g.beginPath();
    g.arc(-1, 1, 4.2, 0, TAU);
    g.fill();
  }

  function drawSoldierDiamond(g, meta) {
    g.fillStyle = meta.primary;
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(6, 0);
    g.lineTo(0, 7);
    g.lineTo(-6, 0);
    g.closePath();
    g.fill();
    g.strokeStyle = meta.accent;
    g.lineWidth = 1.1;
    g.stroke();
    g.fillStyle = hexA(meta.accent, 0.85);
    g.beginPath();
    g.arc(0, 0, 2.2, 0, TAU);
    g.fill();
  }

  function drawSoldierBanner(g, meta) {
    g.strokeStyle = shade(meta.dark, -0.2);
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(-4, 7);
    g.lineTo(-4, -7);
    g.stroke();
    g.fillStyle = meta.primary;
    g.beginPath();
    g.moveTo(-4, -7);
    g.lineTo(7, -4);
    g.lineTo(-4, 0);
    g.closePath();
    g.fill();
    g.fillStyle = meta.dark;
    g.beginPath();
    g.arc(1, 4, 4.5, 0, TAU);
    g.fill();
  }

  function drawSoldierIcon(g, meta) {
    if (meta.soldier === "spear") drawSoldierSpear(g, meta);
    else if (meta.soldier === "diamond") drawSoldierDiamond(g, meta);
    else if (meta.soldier === "banner") drawSoldierBanner(g, meta);
    else drawSoldierShield(g, meta);
  }

  function armySprite(owner, angle) {
    const dirs = CONFIG.armySpriteDirections;
    const dir = ((Math.round((((angle % TAU) + TAU) % TAU) / TAU * dirs) % dirs) + dirs) % dirs;
    const key = owner + ":" + dir + ":" + DPR;
    let sprite = armySpriteCache.get(key);
    if (sprite) return sprite;

    const size = Math.round(28 * DPR);
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.translate(14, 14);
    g.rotate((dir / dirs) * TAU);
    g.shadowColor = "rgba(0,0,0,0.24)";
    g.shadowBlur = 3;
    g.shadowOffsetY = 1;
    drawSoldierIcon(g, NW.factionMeta(owner));
    sprite = { canvas: c, size: 28 };
    armySpriteCache.set(key, sprite);
    return sprite;
  }

  function drawArmies() {
    const bounds = viewBounds(24);
    const dense = mapDensity();
    const cam = game.camera || { zoom: 1 };
    const dotMode = dense > 0.72 || game.armies.length > 120 || cam.zoom < 1.18;
    const showLabels = !dotMode && game.armies.length <= CONFIG.armyLabelThreshold && cam.zoom >= 1.25;
    for (const a of game.armies) {
      if (!pointInBounds({ x: a.rx, y: a.ry }, bounds)) continue;
      if (dotMode) {
        const meta = NW.factionMeta(a.owner);
        const r = Math.max(2.2, Math.min(5.2, 2.4 + Math.sqrt(Math.max(1, a.count)) * 0.18));
        ctx.beginPath();
        ctx.arc(a.rx, a.ry, r, 0, TAU);
        ctx.fillStyle = meta.primary;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = shade(meta.dark, -0.2);
        ctx.stroke();
        continue;
      }
      const sprite = armySprite(a.owner, a.angle);
      const size = sprite.size;
      ctx.drawImage(sprite.canvas, a.rx - size / 2, a.ry - size / 2, size, size);
      if (showLabels && a.count >= 10) {
        label(ctx, String(Math.floor(a.count)), a.rx, a.ry + 12, 9, "#fff");
      }
    }
  }

  function drawBattleOverlays() {
    ctx.save();
    const bounds = viewBounds(CONFIG.battleZoneRadius + 20);
    for (const z of game.battleZones) {
      if (!pointInBounds(z, bounds)) continue;
      const k = Math.max(0, Math.min(1, z.ttl / CONFIG.battleZoneTtl));
      ctx.beginPath();
      ctx.arc(z.x, z.y, CONFIG.battleZoneRadius * (1.05 - k * 0.12), 0, TAU);
      ctx.fillStyle = `rgba(220,55,42,${0.10 + k * 0.08})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255,220,150,${0.28 + k * 0.26})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const a of game.armies) {
      if (a.siegeCastleId === null || a.dead) continue;
      const c = game.castles[a.siegeCastleId];
      if (!c) continue;
      if (!pointInBounds(c, bounds)) continue;
      const meta = NW.factionMeta(a.owner);
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 12 + Math.sin(game.now / 170) * 2, 0, TAU);
      ctx.strokeStyle = hexA(meta.primary, 0.62);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFlashes() {
    const bounds = viewBounds(42);
    game.flashes = game.flashes.filter((f) => game.now - f.t0 < 460);
    for (const f of game.flashes) {
      if (!pointInBounds(f, bounds)) continue;
      const k = (game.now - f.t0) / 460;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 14 + k * 22, 0, TAU);
      ctx.strokeStyle = `rgba(255,90,77,${0.8 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    game.skirmishes = game.skirmishes.filter((f) => game.now - f.t0 < 520);
    for (const f of game.skirmishes) {
      if (!pointInBounds(f, bounds)) continue;
      const k = (game.now - f.t0) / 520;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(k * TAU * 0.15);
      ctx.strokeStyle = `rgba(255,242,190,${0.85 * (1 - k)})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 3, Math.sin(a) * 3);
        ctx.lineTo(Math.cos(a) * (12 + k * 8), Math.sin(a) * (12 + k * 8));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawPathPreview(points, color) {
    drawPolyline(ctx, points);
    ctx.strokeStyle = hexA(color, 0.88);
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (points.length > 1) {
      const b = points[points.length - 1];
      const a = points[points.length - 2];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-13, 7);
      ctx.lineTo(-13, -7);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }
  }

  function drawTargetingPreview() {
    const s = game.selected;
    if (!s || game.status !== "playing") return;
    const over = game.mouse.over;
    let show = false;
    let points = null;
    let tx = game.mouse.x;
    let ty = game.mouse.y;

    if (game.drag.active) show = true;
    if (!game.drag.active && over && over !== s) show = true;
    if (!show) return;

    let allowed = false;
    if (over && over !== s) {
      allowed = NW.canAttack(s, over);
      const pathIds = NW.deployPath ? NW.deployPath(s, over) : NW.findRoadPath(s, over);
      points = pathIds ? NW.buildPathPoints(pathIds) : null;
      tx = over.x;
      ty = over.y;
    } else {
      allowed = true;
      points = [{ x: s.x, y: s.y }, { x: tx, y: ty }];
    }

    const col = allowed ? NW.factionMeta(s.owner).primary : NW.factionMeta("enemy").primary;
    drawPathPreview(points || [{ x: s.x, y: s.y }, { x: tx, y: ty }], col);

    const cnt = Math.floor(s.troops * game.sendRatio);
    const reason = game.settings.attackRange === "adjacent" ? "无道路" : "视野外";
    label(ctx, allowed ? "-> " + cnt : reason, (s.x + tx) / 2, (s.y + ty) / 2 - 14, 13, col);
  }

  function merlons(g, x, w, topY, count, h) {
    const unit = w / (count * 2 - 1);
    for (let i = 0; i < count; i++) g.fillRect(x + i * 2 * unit, topY - h, unit, h);
  }

  function drawStoneCastle(cx, cy, R, meta) {
    const by = cy + R * 0.5;
    const wallW = R * 1.2;
    const wallH = R * 0.58;
    const wallX = cx - wallW / 2;
    const wallY = by - wallH;
    const grad = ctx.createLinearGradient(0, cy - R, 0, by);
    grad.addColorStop(0, shade(meta.accent, -0.06));
    grad.addColorStop(1, shade(meta.primary, -0.12));
    const edge = shade(meta.dark, -0.2);

    ctx.fillStyle = grad;
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.3;
    ctx.fillRect(wallX, wallY, wallW, wallH);
    ctx.strokeRect(wallX, wallY, wallW, wallH);
    merlons(ctx, wallX, wallW, wallY, 4, R * 0.18);

    for (const side of [-1, 1]) {
      const tw = R * 0.36;
      const th = R * 0.92;
      const tx = cx + side * wallW * 0.44 - tw / 2;
      ctx.fillStyle = grad;
      ctx.fillRect(tx, by - th, tw, th);
      ctx.strokeRect(tx, by - th, tw, th);
      merlons(ctx, tx, tw, by - th, 2, R * 0.16);
      ctx.fillStyle = meta.dark;
      ctx.fillRect(tx + tw * 0.34, by - th * 0.58, tw * 0.32, th * 0.18);
    }

    const keepW = R * 0.54;
    const keepH = R * 1.2;
    ctx.fillStyle = grad;
    ctx.fillRect(cx - keepW / 2, by - keepH, keepW, keepH);
    ctx.strokeRect(cx - keepW / 2, by - keepH, keepW, keepH);
    merlons(ctx, cx - keepW / 2, keepW, by - keepH, 3, R * 0.16);

    ctx.fillStyle = meta.dark;
    roundRect(ctx, cx - keepW * 0.25, by - keepH * 0.36, keepW * 0.5, keepH * 0.36, keepW * 0.25);
    ctx.fill();
    drawFlag(cx, by - keepH - R * 0.12, R, meta, 1);
  }

  function drawSpikedFort(cx, cy, R, meta) {
    const by = cy + R * 0.54;
    const edge = shade(meta.dark, -0.3);
    ctx.fillStyle = shade(meta.dark, 0.14);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4;

    ctx.beginPath();
    ctx.moveTo(cx - R * 0.72, by);
    ctx.lineTo(cx - R * 0.66, cy - R * 0.38);
    ctx.lineTo(cx - R * 0.36, cy - R * 0.2);
    ctx.lineTo(cx, cy - R * 0.72);
    ctx.lineTo(cx + R * 0.36, cy - R * 0.2);
    ctx.lineTo(cx + R * 0.66, cy - R * 0.38);
    ctx.lineTo(cx + R * 0.72, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = meta.primary;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * R * 0.26, cy - R * 0.32);
      ctx.lineTo(cx + i * R * 0.26 + R * 0.11, cy - R * 0.58);
      ctx.lineTo(cx + i * R * 0.26 + R * 0.2, cy - R * 0.32);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = shade(meta.primary, 0.08);
    ctx.fillRect(cx - R * 0.48, cy - R * 0.12, R * 0.96, R * 0.44);
    ctx.strokeRect(cx - R * 0.48, cy - R * 0.12, R * 0.96, R * 0.44);
    ctx.fillStyle = meta.dark;
    roundRect(ctx, cx - R * 0.2, by - R * 0.44, R * 0.4, R * 0.44, R * 0.18);
    ctx.fill();
    drawFlag(cx, cy - R * 0.72, R, meta, 1.1);
  }

  function drawCrystalCastle(cx, cy, R, meta) {
    const baseY = cy + R * 0.52;
    ctx.strokeStyle = shade(meta.dark, -0.2);
    ctx.lineWidth = 1.2;

    const tower = (x, h, w) => {
      const grad = ctx.createLinearGradient(x, baseY - h, x, baseY);
      grad.addColorStop(0, shade(meta.accent, -0.02));
      grad.addColorStop(0.45, meta.primary);
      grad.addColorStop(1, shade(meta.dark, 0.2));
      ctx.beginPath();
      ctx.moveTo(x, baseY - h - w * 0.55);
      ctx.lineTo(x + w / 2, baseY - h);
      ctx.lineTo(x + w / 2, baseY);
      ctx.lineTo(x - w / 2, baseY);
      ctx.lineTo(x - w / 2, baseY - h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.stroke();
    };

    tower(cx, R * 1.15, R * 0.52);
    tower(cx - R * 0.42, R * 0.78, R * 0.38);
    tower(cx + R * 0.42, R * 0.86, R * 0.38);
    ctx.fillStyle = hexA(meta.accent, 0.85);
    ctx.beginPath();
    ctx.arc(cx, cy - R * 0.6, R * 0.1, 0, TAU);
    ctx.fill();
  }

  function drawDesertCastle(cx, cy, R, meta) {
    const by = cy + R * 0.56;
    const grad = ctx.createLinearGradient(0, cy - R, 0, by);
    grad.addColorStop(0, shade(meta.accent, -0.08));
    grad.addColorStop(1, shade(meta.primary, -0.08));
    ctx.fillStyle = grad;
    ctx.strokeStyle = shade(meta.dark, -0.18);
    ctx.lineWidth = 1.3;

    roundRect(ctx, cx - R * 0.68, by - R * 0.76, R * 1.36, R * 0.76, R * 0.12);
    ctx.fill();
    ctx.stroke();
    merlons(ctx, cx - R * 0.62, R * 1.24, by - R * 0.76, 5, R * 0.15);

    for (const side of [-1, 1]) {
      roundRect(ctx, cx + side * R * 0.48 - R * 0.18, by - R * 1.02, R * 0.36, R * 1.02, R * 0.18);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = shade(meta.dark, 0.04);
    roundRect(ctx, cx - R * 0.22, by - R * 0.42, R * 0.44, R * 0.42, R * 0.18);
    ctx.fill();
    drawFlag(cx + R * 0.12, cy - R * 0.78, R, meta, 0.9);
  }

  function drawRuin(cx, cy, R, meta) {
    const by = cy + R * 0.5;
    ctx.fillStyle = shade(meta.primary, 0.05);
    ctx.strokeStyle = shade(meta.dark, -0.15);
    ctx.lineWidth = 1.2;
    ctx.fillRect(cx - R * 0.58, by - R * 0.54, R * 1.16, R * 0.54);
    ctx.strokeRect(cx - R * 0.58, by - R * 0.54, R * 1.16, R * 0.54);
    ctx.fillStyle = "rgba(48,38,28,0.28)";
    ctx.fillRect(cx + R * 0.16, by - R * 0.62, R * 0.18, R * 0.16);
    ctx.fillStyle = shade(meta.dark, 0.02);
    roundRect(ctx, cx - R * 0.16, by - R * 0.31, R * 0.32, R * 0.31, R * 0.13);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.48, by - R * 0.54);
    ctx.lineTo(cx - R * 0.3, by - R * 0.78);
    ctx.lineTo(cx - R * 0.12, by - R * 0.54);
    ctx.fillStyle = shade(meta.primary, -0.04);
    ctx.fill();
    ctx.stroke();
  }

  function drawFlag(x, y, R, meta, scale) {
    const h = R * 0.55 * scale;
    ctx.strokeStyle = shade(meta.dark, -0.3);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.65);
    ctx.lineTo(x, y - h);
    ctx.stroke();
    ctx.fillStyle = meta.primary;
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    ctx.lineTo(x + R * 0.52 * scale, y - h * 0.78);
    ctx.lineTo(x, y - h * 0.48);
    ctx.closePath();
    ctx.fill();
  }

  function drawTroopBadge(cx, cy, text, col, scale) {
    const s = scale || 1;
    ctx.font = `bold ${13 * s}px "Noto Sans SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
    const w = Math.max(18 * s, ctx.measureText(text).width + 12 * s);
    const h = 18 * s;
    roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
    ctx.fillStyle = "rgba(8,11,16,0.92)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = col;
    ctx.stroke();
    label(ctx, text, cx, cy + 0.5 * s, 13 * s, "#fff");
  }

  function drawSpecialBadge(c, R) {
    if (!c.special) return;
    const site = CONFIG.specialSites[c.special];
    if (!site) return;
    const y = c.y - R - 13;
    ctx.save();

    ctx.beginPath();
    ctx.arc(c.x, y, 8.5, 0, TAU);
    ctx.fillStyle = "rgba(12,16,22,0.78)";
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = hexA(site.color, 0.92);
    ctx.stroke();
    ctx.translate(c.x, y);
    ctx.strokeStyle = site.color;
    ctx.fillStyle = site.color;
    ctx.lineWidth = 1.35;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (c.special === "farm") {
      ctx.beginPath();
      ctx.ellipse(-1.8, -0.5, 3.2, 5.2, -0.6, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(1.5, 4.8);
      ctx.quadraticCurveTo(-1.2, 1.4, -0.2, -4.2);
      ctx.strokeStyle = "rgba(245,255,232,0.72)";
      ctx.stroke();
    } else if (c.special === "fort") {
      ctx.fillRect(-4.3, -2.3, 8.6, 6.4);
      ctx.fillRect(-4.9, -5.0, 2.0, 2.7);
      ctx.fillRect(-1.0, -5.0, 2.0, 2.7);
      ctx.fillRect(2.9, -5.0, 2.0, 2.7);
      ctx.fillStyle = "rgba(10,12,16,0.72)";
      ctx.fillRect(-1.5, 0.6, 3.0, 3.5);
    } else if (c.special === "watch") {
      ctx.beginPath();
      ctx.ellipse(0, 0, 5.7, 3.5, 0, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.1, 0, TAU);
      ctx.fill();
    } else if (c.special === "barracks") {
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.rotate(s * 0.72);
        ctx.beginPath();
        ctx.moveTo(0, -5.3);
        ctx.lineTo(0, 4.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-2.2, 1.6);
        ctx.lineTo(2.2, 1.6);
        ctx.stroke();
        ctx.restore();
      }
    } else if (c.special === "shrine") {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 2.4 : 5.4;
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const x = Math.cos(a) * r;
        const yy = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.closePath();
      ctx.fill();
    } else if (c.special === "market") {
      ctx.beginPath();
      ctx.arc(0, 0, 4.8, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(80,55,12,0.78)";
      ctx.beginPath();
      ctx.moveTo(-2.1, -1.6);
      ctx.lineTo(2.1, -1.6);
      ctx.moveTo(-2.1, 1.6);
      ctx.lineTo(2.1, 1.6);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawCastle(c) {
    const meta = NW.factionMeta(c.owner);
    const R = c.radius;
    const known = c._vis;
    const now = game.now;
    const dense = mapDensity();
    const cam = game.camera || { zoom: 1 };
    ctx.globalAlpha = known ? 1 : 0.42;

    ctx.beginPath();
    ctx.ellipse(c.x, c.y + R * 0.75, R * 1.05, R * 0.45, 0, 0, TAU);
    ctx.fillStyle = "rgba(26,17,0,0.26)";
    ctx.fill();

    const grouped = game.selectedGroup && game.selectedGroup.includes(c);
    const inspected = game.inspectCastle === c;
    const highlighted = game.selected === c || grouped || inspected || game.mouse.over === c;
    if (game.selected === c || grouped || inspected) {
      const pulse = 1 + 0.12 * Math.sin(now / 180);
      ctx.beginPath();
      ctx.arc(c.x, c.y, (R + (grouped ? 12 : inspected ? 9 : 8)) * pulse, 0, TAU);
      ctx.strokeStyle = inspected && game.selected !== c ? "rgba(255,255,255,0.50)" : "rgba(255,255,255,0.92)";
      ctx.lineWidth = inspected && game.selected !== c ? 2.5 : 4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x, c.y, (R + 8) * pulse, 0, TAU);
      ctx.strokeStyle = meta.primary;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (game.mouse.over === c) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, R + 6, 0, TAU);
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    const useLodMarker = dense > 0.58 && cam.zoom < 2.15 && !highlighted;
    if (useLodMarker) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, R * 0.78, 0, TAU);
      ctx.fillStyle = meta.dark;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = meta.primary;
      ctx.stroke();
      if (c.level >= (CONFIG.maxCastleLevel || 4)) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, R * 0.33, 0, TAU);
        ctx.fillStyle = shade(meta.primary, 0.35);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    const dg = ctx.createRadialGradient(c.x - R * 0.3, c.y - R * 0.35, R * 0.2, c.x, c.y, R);
    dg.addColorStop(0, shade(meta.dark, 0.44));
    dg.addColorStop(1, meta.dark);
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, 0, TAU);
    ctx.fillStyle = dg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = meta.primary;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c.x, c.y, R - 4, Math.PI * 1.08, Math.PI * 1.92);
    ctx.strokeStyle = shade(meta.primary, 0.42);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (c.level < (CONFIG.maxCastleLevel || 4)) {
      const cost = NW.upgradeCost(c);
      const stats = game.stats[c.owner] || {};
      const pct = Math.max(0, Math.min(1, (stats.merit || 0) / cost));
      ctx.beginPath();
      ctx.arc(c.x, c.y, R + 4, -Math.PI / 2, -Math.PI / 2 + pct * TAU);
      ctx.strokeStyle = hexA(meta.accent, 0.86);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (meta.castle === "spiked") drawSpikedFort(c.x, c.y, R, meta);
    else if (meta.castle === "crystal") drawCrystalCastle(c.x, c.y, R, meta);
    else if (meta.castle === "desert") drawDesertCastle(c.x, c.y, R, meta);
    else if (meta.castle === "ruin") drawRuin(c.x, c.y, R, meta);
    else drawStoneCastle(c.x, c.y, R, meta);

    if (dense < 0.78 || cam.zoom >= 1.45 || highlighted) drawSpecialBadge(c, R);
    if (dense < 0.5 || cam.zoom >= 1.35 || highlighted) {
      drawTroopBadge(c.x, c.y + R + 1, known ? String(Math.floor(c.troops)) : "?", meta.primary, 1 - dense * 0.18);
    }
    ctx.globalAlpha = 1;
  }

  function drawCastles() {
    const bounds = viewBounds(54);
    for (const c of game.castles) {
      if (!pointInBounds(c, bounds)) continue;
      drawCastle(c);
    }
  }

  function buildMinimapCanvas(x, y, W, H, pad, sx, sy, cam) {
    if (!minimapCanvas) minimapCanvas = document.createElement("canvas");
    minimapCanvas.width = Math.round((W + pad * 2) * DPR);
    minimapCanvas.height = Math.round((H + pad * 2) * DPR);
    const g = minimapCanvas.getContext("2d");
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, W + pad * 2, H + pad * 2);
    g.save();
    g.translate(pad, pad);
    g.globalAlpha = 0.94;
    roundRect(g, -pad, -pad, W + pad * 2, H + pad * 2, 8);
    g.fillStyle = "rgba(10,14,20,0.78)";
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.16)";
    g.lineWidth = 1;
    g.stroke();

    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    g.fillStyle = "rgba(221,198,139,0.18)";
    g.fillRect(0, 0, W, H);

    g.strokeStyle = "rgba(185,154,97,0.34)";
    g.lineWidth = 1;
    for (const edge of game.edges) {
      const pts = edge.points;
      if (!pts.length) continue;
      g.beginPath();
      g.moveTo(pts[0].x * sx, pts[0].y * sy);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x * sx, pts[i].y * sy);
      g.stroke();
    }

    for (const c of game.castles) {
      const meta = NW.factionMeta(c.owner);
      g.beginPath();
      g.arc(c.x * sx, c.y * sy, c.owner === "neutral" ? 1.45 : 2.35, 0, TAU);
      g.fillStyle = c._vis ? meta.primary : "rgba(142,151,162,0.42)";
      g.fill();
    }

    g.beginPath();
    g.rect(cam.x * sx, cam.y * sy, (CONFIG.W / cam.zoom) * sx, (CONFIG.H / cam.zoom) * sy);
    g.strokeStyle = "rgba(255,255,255,0.92)";
    g.lineWidth = 1.6;
    g.stroke();

    g.fillStyle = "rgba(232,237,243,0.86)";
    g.font = `600 10px "Noto Sans SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = "left";
    g.textBaseline = "top";
    g.fillText(`${Math.round(cam.zoom * 100)}%`, 7, 6);
    g.restore();
  }

  function drawMinimap() {
    if (!game.castles.length || game.status === "menu") return;
    const W = 156;
    const H = 104;
    const pad = 10;
    const x = CONFIG.W - W - 14;
    const y = CONFIG.H - H - 14;
    const sx = W / CONFIG.W;
    const sy = H / CONFIG.H;
    const cam = game.camera || { x: 0, y: 0, zoom: 1 };
    game.minimap = { x, y, w: W, h: H };
    const ownerStamp = game.castles.map((c) => c.owner[0] + (c._vis ? "1" : "0")).join("");
    const stamp = `${game._seedInt}:${ownerStamp}:${Math.round(cam.x)}:${Math.round(cam.y)}:${Math.round(cam.zoom * 100)}`;
    if (!minimapCanvas || minimapStamp !== stamp || game.now - minimapLastBuild > 220) {
      minimapStamp = stamp;
      minimapLastBuild = game.now;
      buildMinimapCanvas(x, y, W, H, pad, sx, sy, cam);
    }
    ctx.drawImage(minimapCanvas, x - pad, y - pad, W + pad * 2, H + pad * 2);
  }

  function render() {
    ctx.clearRect(0, 0, CONFIG.W, CONFIG.H);
    applyCamera();
    drawBackground();
    drawDispatches();
    drawBattleOverlays();
    drawArmies();
    drawFlashes();
    drawTargetingPreview();
    drawCastles();
    restoreCamera();
    drawMinimap();
  }

  NW.canvas = canvas;
  NW.setupCanvas = setupCanvas;
  NW.clampCamera = clampCamera;
  NW.worldToScreen = worldToScreen;
  NW.renderBackgroundLayer = renderBackgroundLayer;
  NW.render = render;
})();
