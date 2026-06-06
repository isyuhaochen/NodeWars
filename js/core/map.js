(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const TAU = NW.TAU;

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function edgeKey(a, b) {
    const ai = typeof a === "number" ? a : a.id;
    const bi = typeof b === "number" ? b : b.id;
    return ai < bi ? ai + "-" + bi : bi + "-" + ai;
  }

  function qPoint(a, c, b, t) {
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      t,
    };
  }

  function sampleCurve(a, control, b, steps) {
    const pts = [];
    for (let i = 0; i <= steps; i++) pts.push(qPoint(a, control, b, i / steps));
    return pts;
  }

  function polylineLength(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += dist(points[i - 1], points[i]);
    return len;
  }

  function pointSegmentDistance(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    return Math.hypot(p.x - x, p.y - y);
  }

  function segmentIntersection(a, b, c, d) {
    const r = { x: b.x - a.x, y: b.y - a.y };
    const s = { x: d.x - c.x, y: d.y - c.y };
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 0.0001) return null;
    const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
    const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { x: a.x + t * r.x, y: a.y + t * r.y };
  }

  function distanceToPolyline(p, line) {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) best = Math.min(best, pointSegmentDistance(p, line[i - 1], line[i]));
    return best;
  }

  function createTerrain(seedInt, playerCount) {
    const rng = NW.rngFrom(seedInt, "terrain");
    const W = CONFIG.W;
    const H = CONFIG.H;
    const rivers = [];
    const lakes = [];
    const riverCount = Math.max(1, Math.min(4, Math.floor(finiteOr(playerCount, 2)) - 1));

    const makeRiver = (orientation, salt, index, count) => {
      const points = [];
      const local = NW.rngFrom(seedInt, "river:" + salt);
      const lane = (index + 1) / (count + 1);
      const base = orientation === "vertical"
        ? W * (0.18 + lane * 0.64 + (local() - 0.5) * 0.08)
        : H * (0.18 + lane * 0.64 + (local() - 0.5) * 0.08);
      const amp = 38 + local() * 46;
      const phase = local() * TAU;
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        if (orientation === "vertical") {
          const y = -70 + t * (H + 140);
          const wave = Math.sin(i * 0.9 + phase) * amp;
          points.push({ x: base + wave + (local() - 0.5) * 38, y });
        } else {
          const x = -70 + t * (W + 140);
          const wave = Math.sin(i * 0.9 + phase) * amp;
          points.push({ x, y: base + wave + (local() - 0.5) * 38 });
        }
      }
      return { points, width: 28 + local() * 18 };
    };

    const primary = rng() < 0.5 ? "vertical" : "horizontal";
    for (let i = 0; i < riverCount; i++) {
      const orientation = i === 1 && riverCount >= 3 ? (primary === "vertical" ? "horizontal" : "vertical") : primary;
      rivers.push(makeRiver(orientation, "main:" + i, i, riverCount));
    }

    if (rng() < 0.28) {
      for (let i = 0; i < 2 + Math.floor(rng() * 2); i++) {
        lakes.push({
          x: 130 + rng() * (W - 260),
          y: 110 + rng() * (H - 220),
          rx: 38 + rng() * 58,
          ry: 24 + rng() * 42,
          a: rng() * TAU,
        });
      }
    } else if (rng() < 0.18) {
      lakes.push({
        x: W * (0.35 + rng() * 0.3),
        y: H * (0.35 + rng() * 0.3),
        rx: 52 + rng() * 72,
        ry: 30 + rng() * 52,
        a: rng() * TAU,
      });
    }

    const mountains = [];
    for (let i = 0; i < 11; i++) {
      mountains.push({
        x: 70 + rng() * (W - 140),
        y: 55 + rng() * (H * 0.34),
        r: 18 + rng() * 28,
        n: 2 + Math.floor(rng() * 3),
      });
    }

    const groves = [];
    for (let i = 0; i < 28; i++) {
      groves.push({
        x: 42 + rng() * (W - 84),
        y: 70 + rng() * (H - 140),
        r: 5 + rng() * 10,
        count: 4 + Math.floor(rng() * 8),
      });
    }

    const flowers = [];
    for (let i = 0; i < 90; i++) {
      flowers.push({
        x: 30 + rng() * (W - 60),
        y: 38 + rng() * (H - 76),
        s: 1.1 + rng() * 2.2,
        kind: rng() < 0.5 ? "a" : "b",
      });
    }

    return {
      river: rivers[0] || { points: [], width: 0 },
      rivers,
      bridgeKeys: new Set(),
      lakes,
      mountains,
      groves,
      flowers,
    };
  }

  function riverCrossing(a, b, terrain) {
    let best = null;
    let bestRiver = null;
    let bestDistance = Infinity;
    for (const river of terrain.rivers || []) {
      for (let i = 1; i < river.points.length; i++) {
        const p = segmentIntersection(a, b, river.points[i - 1], river.points[i]);
        if (!p) continue;
        const d = dist(a, p);
        if (d < bestDistance) {
          bestDistance = d;
          best = p;
          bestRiver = river;
        }
      }
    }
    return best ? { point: best, river: bestRiver } : null;
  }

  function createEdge(a, b, seedInt, terrain) {
    const key = edgeKey(a, b);
    const rng = NW.rngFrom(seedInt, "edge:" + key);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const curve = (rng() - 0.5) * 2 * Math.min(78, Math.max(20, len * 0.2));
    const control = {
      x: (a.x + b.x) / 2 + nx * curve + (rng() - 0.5) * 16,
      y: (a.y + b.y) / 2 + ny * curve + (rng() - 0.5) * 16,
    };
    const points = sampleCurve(a, control, b, Math.max(14, Math.ceil(len / 22)));
    let bridge = null;
    let best = Infinity;

    if (terrain.bridgeKeys && terrain.bridgeKeys.has(key)) {
      for (const river of terrain.rivers || []) {
        for (const p of points) {
          const d = distanceToPolyline(p, river.points);
          if (d < best) {
            best = d;
            bridge = p;
          }
        }
      }
    }

    return {
      key,
      a,
      b,
      control,
      points,
      length: polylineLength(points),
      bridge: bridge && best < 24 ? bridge : null,
    };
  }

  function buildAdjacency(castles, minDist, terrain, seedInt) {
    for (const c of castles) c.adj = new Set();
    const maxDegree = CONFIG.maxCastleDegree || 4;
    const maxBridges = Math.max(1, (terrain.rivers || []).length * (CONFIG.maxRiverBridgesPerRiver || 1));
    let bridgeCount = 0;
    const link = (item, forceBridge) => {
      const a = item.a;
      const b = item.b;
      if (a.adj.has(b.id)) return true;
      if (a.adj.size >= maxDegree || b.adj.size >= maxDegree) return false;
      if (item.crossing) {
        if (!forceBridge && bridgeCount >= maxBridges) return false;
        if (!terrain.bridgeKeys) terrain.bridgeKeys = new Set();
        terrain.bridgeKeys.add(edgeKey(a.id, b.id));
        bridgeCount++;
      }
      a.adj.add(b.id);
      b.adj.add(a.id);
      return true;
    };
    const threshold = minDist * 1.95;
    const candidates = [];

    for (let i = 0; i < castles.length; i++) {
      for (let j = i + 1; j < castles.length; j++) {
        const d = dist(castles[i], castles[j]);
        const crossing = riverCrossing(castles[i], castles[j], terrain);
        candidates.push({
          d,
          score: d * (crossing ? 2.7 : 1),
          a: castles[i],
          b: castles[j],
          crossing,
        });
      }
    }
    candidates.sort((a, b) => a.score - b.score);

    const parent = castles.map((_, i) => i);
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a, b) => { parent[find(a)] = find(b); };
    const componentCount = () => new Set(castles.map((c) => find(c.id))).size;

    for (const item of candidates) {
      if (item.crossing) continue;
      if (find(item.a.id) !== find(item.b.id) && link(item, false)) union(item.a.id, item.b.id);
    }

    for (const item of candidates) {
      if (!item.crossing) continue;
      if (bridgeCount >= maxBridges) break;
      if (find(item.a.id) !== find(item.b.id) && link(item, false)) union(item.a.id, item.b.id);
    }

    let safety = 0;
    while (componentCount() > 1 && safety++ < castles.length) {
      let best = null;
      let bd = Infinity;
      for (const item of candidates) {
        if (item.score >= bd) break;
        if (find(item.a.id) === find(item.b.id)) continue;
        if (item.a.adj.size >= maxDegree || item.b.adj.size >= maxDegree) continue;
        if (item.crossing && bridgeCount >= maxBridges) continue;
        best = item;
        bd = item.score;
      }
      if (!best) {
        for (const item of candidates) {
          if (find(item.a.id) === find(item.b.id)) continue;
          if (item.a.adj.size >= maxDegree || item.b.adj.size >= maxDegree) continue;
          best = item;
          break;
        }
      }
      if (!best) break;
      link(best, true);
      union(best.a.id, best.b.id);
    }

    for (const item of candidates.slice().sort((a, b) => a.d - b.d)) {
      if (item.d > threshold) break;
      if (item.crossing) continue;
      link(item, false);
    }

    for (const c of castles) {
      for (const item of candidates.slice().sort((a, b) => a.d - b.d)) {
        if (c.adj.size >= Math.min(2, castles.length - 1)) break;
        const a = item.a;
        const b = item.b;
        if (a !== c && b !== c) continue;
        if (item.crossing) continue;
        link(item, false);
      }
    }

    const edges = [];
    const edgeMap = new Map();
    const seen = new Set();
    for (const c of castles) {
      for (const id of c.adj) {
        const key = edgeKey(c.id, id);
        if (seen.has(key)) continue;
        seen.add(key);
        const edge = createEdge(c, castles[id], seedInt, terrain);
        edges.push(edge);
        edgeMap.set(key, edge);
      }
    }

    NW.game.edges = edges;
    NW.game.edgeMap = edgeMap;
  }

  function shuffle(items, rng) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = result[i];
      result[i] = result[j];
      result[j] = tmp;
    }
    return result;
  }

  function assignEdgeStarts(castles, enemyCount) {
    let pi = 0;
    let pbest = Infinity;
    castles.forEach((c, i) => {
      const s = c.x + (CONFIG.H - c.y);
      if (s < pbest) { pbest = s; pi = i; }
    });
    castles[pi].owner = "player";
    const bases = [castles[pi]];

    for (const ef of NW.enemyList(enemyCount)) {
      let bi = -1;
      let bbest = -1;
      castles.forEach((c, i) => {
        if (c.owner !== "neutral") return;
        let mind = Infinity;
        for (const b of bases) mind = Math.min(mind, dist(c, b));
        if (mind > bbest) { bbest = mind; bi = i; }
      });
      if (bi >= 0) {
        castles[bi].owner = ef;
        bases.push(castles[bi]);
      }
    }
  }

  function assignRandomStarts(castles, enemyCount, rng) {
    const factions = ["player", ...NW.enemyList(enemyCount)];

    for (const faction of factions) {
      const chosen = shuffle(castles, rng).find((c) => c.owner === "neutral");
      if (!chosen) break;
      chosen.owner = faction;
    }
  }

  function assignStartingCastles(castles, enemyCount, rng, spawnMode) {
    if (spawnMode === "random") assignRandomStarts(castles, enemyCount, rng);
    else assignEdgeStarts(castles, enemyCount);
  }

  function generateMap(n, enemyCount, seed) {
    const game = NW.game;
    game._seedInt = NW.hashSeed(String(seed || "nodewars"));
    const rng = NW.makeRng(game._seedInt);
    const margin = 70;
    const area = (CONFIG.W - 2 * margin) * (CONFIG.H - 2 * margin);
    let minDist = Math.min(190, Math.max(24, Math.sqrt(area / n) * 0.88));
    const pts = [];
    let guard = 0;

    while (pts.length < n && guard < 90000) {
      guard++;
      const x = NW.rnd(rng, margin, CONFIG.W - margin);
      const y = NW.rnd(rng, margin, CONFIG.H - margin);
      let ok = true;
      for (const p of pts) {
        if (Math.hypot(p.x - x, p.y - y) < minDist) {
          ok = false;
          break;
        }
      }
      if (ok) pts.push({ x, y });
      if (guard % 1200 === 0) minDist *= 0.92;
    }

    const castles = pts.map((p, i) => new NW.Castle({
      id: i,
      owner: "neutral",
      troops: 0,
      level: 1,
      x: p.x,
      y: p.y,
    }));

    assignStartingCastles(castles, enemyCount, rng, game.settings.spawnMode);

    for (const c of castles) {
      if (c.owner !== "neutral") {
        c.level = 2;
        c.troops = NW.rndInt(rng, 28, 34);
      } else {
        const r = rng();
        c.level = r < 0.55 ? 1 : r < 0.85 ? 2 : 3;
        c.troops = c.level === 1 ? NW.rndInt(rng, 8, 14)
                 : c.level === 2 ? NW.rndInt(rng, 14, 20)
                 : NW.rndInt(rng, 20, 28);
      }
    }

    game.terrain = createTerrain(game._seedInt, enemyCount + 1);
    buildAdjacency(castles, minDist, game.terrain, game._seedInt);
    assignSpecialSites(castles, rng);
    game.castles = castles;
    game.pathCache = new Map();
    game.pathPointCache = new Map();
    game.pathDistanceCache = new Map();
  }

  function assignSpecialSites(castles, rng) {
    const types = Object.keys(CONFIG.specialSites);
    const count = Math.min(28, Math.max(2, Math.floor(castles.length / 8)));
    const candidates = castles
      .filter((c) => c.owner === "neutral")
      .map((c) => ({
        castle: c,
        score: c.level * 40 + c.adj.size * 18 + rng() * 30,
      }))
      .sort((a, b) => b.score - a.score);

    for (let i = 0; i < count && i < candidates.length; i++) {
      candidates[i].castle.special = types[i % types.length];
    }
  }

  function findRoadPath(source, target) {
    const game = NW.game;
    if (!source || !target) return null;
    if (source === target) return [source.id];
    const cacheKey = source.id + ">" + target.id;
    if (game.pathCache.has(cacheKey)) {
      const cached = game.pathCache.get(cacheKey);
      return cached ? cached.slice() : null;
    }

    const n = game.castles.length;
    const distTo = Array(n).fill(Infinity);
    const prev = Array(n).fill(-1);
    const used = Array(n).fill(false);
    distTo[source.id] = 0;

    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!used[i] && distTo[i] < best) { best = distTo[i]; u = i; }
      }
      if (u < 0 || u === target.id) break;
      used[u] = true;
      const c = game.castles[u];
      for (const vid of c.adj) {
        const edge = game.edgeMap.get(edgeKey(u, vid));
        const nd = distTo[u] + (edge ? edge.length : dist(c, game.castles[vid]));
        if (nd < distTo[vid]) {
          distTo[vid] = nd;
          prev[vid] = u;
        }
      }
    }

    if (!Number.isFinite(distTo[target.id])) return null;
    const path = [];
    for (let at = target.id; at >= 0; at = prev[at]) {
      path.push(at);
      if (at === source.id) break;
    }
    path.reverse();
    const result = path[0] === source.id ? path : null;
    game.pathCache.set(cacheKey, result ? result.slice() : null);
    return result ? result.slice() : null;
  }

  function buildPathPoints(pathIds) {
    const game = NW.game;
    const key = pathIds.join(">");
    if (game.pathPointCache.has(key)) return game.pathPointCache.get(key);
    const pts = [];
    for (let i = 1; i < pathIds.length; i++) {
      const a = pathIds[i - 1];
      const b = pathIds[i];
      const edge = game.edgeMap.get(edgeKey(a, b));
      if (!edge) continue;
      const forward = edge.a.id === a;
      const seg = forward ? edge.points : edge.points.slice().reverse();
      for (let idx = 0; idx < seg.length; idx++) {
        const p = seg[idx];
        const point = { x: p.x, y: p.y };
        if (idx === 0) point.nodeId = a;
        if (idx === seg.length - 1) point.nodeId = b;
        if (pts.length && dist(pts[pts.length - 1], point) < 0.01) {
          if (point.nodeId !== undefined) pts[pts.length - 1].nodeId = point.nodeId;
          continue;
        }
        pts.push(point);
      }
    }
    game.pathPointCache.set(key, pts);
    return pts;
  }

  function roadDistance(source, target) {
    const game = NW.game;
    const key = source.id + ">" + target.id;
    if (game.pathDistanceCache.has(key)) return game.pathDistanceCache.get(key);
    const path = findRoadPath(source, target);
    if (!path) {
      game.pathDistanceCache.set(key, Infinity);
      return Infinity;
    }
    const pts = buildPathPoints(path);
    const d = polylineLength(pts);
    game.pathDistanceCache.set(key, d);
    return d;
  }

  NW.dist = dist;
  NW.edgeKey = edgeKey;
  NW.distanceToPolyline = distanceToPolyline;
  NW.generateMap = generateMap;
  NW.findRoadPath = findRoadPath;
  NW.buildPathPoints = buildPathPoints;
  NW.roadDistance = roadDistance;
})();
