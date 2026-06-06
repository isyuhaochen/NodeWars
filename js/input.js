(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;
  const canvas = NW.canvas;
  let lastClickCastle = null;
  let lastClickTime = 0;

  function screenPos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (CONFIG.W / r.width),
      y: (e.clientY - r.top) * (CONFIG.H / r.height),
    };
  }

  function screenToWorld(p) {
    const cam = game.camera || { x: 0, y: 0, zoom: 1 };
    return {
      x: cam.x + p.x / cam.zoom,
      y: cam.y + p.y / cam.zoom,
    };
  }

  function pointerPos(e) {
    return screenToWorld(screenPos(e));
  }

  function inMinimap(p) {
    const m = game.minimap;
    return m && p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h;
  }

  function centerCameraAt(worldX, worldY) {
    const cam = game.camera;
    cam.x = worldX - CONFIG.W / cam.zoom / 2;
    cam.y = worldY - CONFIG.H / cam.zoom / 2;
    if (NW.clampCamera) NW.clampCamera();
  }

  function moveCameraFromMinimap(p) {
    const m = game.minimap;
    if (!m) return;
    const x = ((p.x - m.x) / m.w) * CONFIG.W;
    const y = ((p.y - m.y) / m.h) * CONFIG.H;
    centerCameraAt(x, y);
  }

  function zoomAt(screen, factor) {
    const cam = game.camera;
    const before = screenToWorld(screen);
    cam.zoom = Math.max(cam.minZoom, Math.min(cam.maxZoom, cam.zoom * factor));
    cam.x = before.x - screen.x / cam.zoom;
    cam.y = before.y - screen.y / cam.zoom;
    if (NW.clampCamera) NW.clampCamera();
  }

  function resetCameraView() {
    const cam = game.camera;
    const count = game.settings.castleCount || game.castles.length;
    const t = Math.max(0, Math.min(1, (count - 70) / 130));
    cam.zoom = 1 + t * 0.72;
    cam.x = CONFIG.W / 2 - CONFIG.W / cam.zoom / 2;
    cam.y = CONFIG.H / 2 - CONFIG.H / cam.zoom / 2;
    if (NW.clampCamera) NW.clampCamera();
  }

  function castleAt(p) {
    for (const c of game.castles) {
      if (Math.hypot(c.x - p.x, c.y - p.y) <= c.radius + 5) return c;
    }
    return null;
  }

  function sameGroupOwner(c) {
    return game.selectedGroup.length && c && game.selectedGroup[0].owner === c.owner;
  }

  function clearSelection() {
    game.selected = null;
    game.selectedGroup = [];
    game.inspectCastle = null;
    if (NW.syncDOM) NW.syncDOM();
  }

  function setSingleSelection(c) {
    game.selected = c;
    game.selectedGroup = c ? [c] : [];
    game.inspectCastle = c || null;
    if (NW.syncDOM) NW.syncDOM();
  }

  function toggleGroupCastle(c) {
    if (!c || !NW.isHumanFaction(c.owner)) return;
    if (!sameGroupOwner(c)) game.selectedGroup = [];
    const idx = game.selectedGroup.indexOf(c);
    if (idx >= 0) game.selectedGroup.splice(idx, 1);
    else game.selectedGroup.push(c);
    game.selected = game.selectedGroup[0] || null;
    game.inspectCastle = c;
    if (NW.syncDOM) NW.syncDOM();
  }

  function sendSelectedGroup(target) {
    const group = game.selectedGroup.length ? game.selectedGroup.slice() : (game.selected ? [game.selected] : []);
    let sent = false;
    for (const source of group) {
      if (source !== target && NW.isHumanFaction(source.owner) && NW.attemptSend(source, target)) sent = true;
    }
    if (sent) clearSelection();
    return sent;
  }

  function quickSendNearest(source) {
    if (!source || !NW.isHumanFaction(source.owner)) return false;
    let best = null;
    let bestScore = Infinity;
    for (const target of game.castles) {
      if (target === source || NW.sameTeam(target.owner, source.owner) || !NW.canAttack(source, target)) continue;
      const d = NW.roadDistance(source, target);
      const score = d + target.troops * 5 - target.level * 18;
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }
    return best ? NW.attemptSend(source, best) : false;
  }

  function handleClick(c, e) {
    if (!c) {
      clearSelection();
      return;
    }
    const now = performance.now();
    const doubleClick = c === lastClickCastle && now - lastClickTime < 320;
    lastClickCastle = c;
    lastClickTime = now;
    game.inspectCastle = c;

    if (NW.isHumanFaction(c.owner)) {
      if (doubleClick && quickSendNearest(c)) {
        clearSelection();
        return;
      }
      if (e && e.shiftKey) toggleGroupCastle(c);
      else setSingleSelection(c);
    } else if (game.selected || game.selectedGroup.length) {
      sendSelectedGroup(c);
    }
  }

  function onPointerDown(e) {
    if (game.status !== "playing") return;
    canvas.setPointerCapture(e.pointerId);
    const screen = screenPos(e);
    const p = screenToWorld(screen);
    game.mouse.x = p.x;
    game.mouse.y = p.y;
    game.drag.sx = p.x;
    game.drag.sy = p.y;
    game.drag.potential = false;
    game.drag.active = false;
    game.cameraDrag.active = false;

    if (inMinimap(screen)) {
      game.cameraDrag = { active: true, mode: "minimap", sx: screen.x, sy: screen.y, x: game.camera.x, y: game.camera.y, moved: true };
      moveCameraFromMinimap(screen);
      e.preventDefault();
      return;
    }

    const c = castleAt(p);
    const wantsPan = e.button === 1 || e.button === 2 || e.altKey;
    if (!c || wantsPan) {
      game.cameraDrag = { active: true, mode: "pan", sx: screen.x, sy: screen.y, x: game.camera.x, y: game.camera.y, moved: false };
      e.preventDefault();
      return;
    }

    if (c) game.inspectCastle = c;
    if (c && NW.isHumanFaction(c.owner)) {
      if (!e.shiftKey) setSingleSelection(c);
      game.drag.potential = true;
    }
    e.preventDefault();
  }

  function onPointerMove(e) {
    const screen = screenPos(e);
    const p = screenToWorld(screen);
    game.mouse.x = p.x;
    game.mouse.y = p.y;
    game.mouse.over = castleAt(p);

    if (game.cameraDrag.active) {
      if (game.cameraDrag.mode === "minimap") {
        moveCameraFromMinimap(screen);
      } else {
        const dx = (screen.x - game.cameraDrag.sx) / game.camera.zoom;
        const dy = (screen.y - game.cameraDrag.sy) / game.camera.zoom;
        if (Math.hypot(screen.x - game.cameraDrag.sx, screen.y - game.cameraDrag.sy) > 3) {
          game.cameraDrag.moved = true;
        }
        game.camera.x = game.cameraDrag.x - dx;
        game.camera.y = game.cameraDrag.y - dy;
        if (NW.clampCamera) NW.clampCamera();
      }
      e.preventDefault();
      return;
    }

    if (game.drag.potential && !game.drag.active &&
        Math.hypot(p.x - game.drag.sx, p.y - game.drag.sy) > 6) {
      game.drag.active = true;
    }
  }

  function onPointerUp(e) {
    if (game.cameraDrag.active) {
      const wasMoved = !!game.cameraDrag.moved;
      game.cameraDrag.active = false;
      if (!wasMoved && game.status === "playing") handleClick(null, e);
      e.preventDefault();
      return;
    }

    const wasDrag = game.drag.active;
    game.drag.active = false;
    game.drag.potential = false;
    if (game.status !== "playing") return;

    if (wasDrag) {
      const c = castleAt(pointerPos(e));
      if (c) sendSelectedGroup(c);
      e.preventDefault();
      return;
    }

    if (e.target === canvas) handleClick(castleAt(pointerPos(e)), e);
    e.preventDefault();
  }

  function onPointerCancel() {
    game.drag.active = false;
    game.drag.potential = false;
    game.cameraDrag.active = false;
  }

  function onWheel(e) {
    if (game.status === "menu") return;
    const screen = screenPos(e);
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    zoomAt(screen, factor);
    e.preventDefault();
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  function onKeyDown(e) {
    if (isTypingTarget(e.target)) return;
    if (e.key === "1") NW.setRatio(0.25);
    else if (e.key === "2") NW.setRatio(0.5);
    else if (e.key === "3") NW.setRatio(1);
    else if (e.key === "Escape") {
      if (game.status === "menu" && NW.closeSettings && NW.closeSettings()) return;
      clearSelection();
    }
    else if (e.key === " " && game.status === "playing") {
      NW.togglePause();
      e.preventDefault();
    }
    else if (e.key === "u" || e.key === "U") {
      if (game.selected && NW.isHumanFaction(game.selected.owner)) NW.upgradeCastle(game.selected, game.selected.owner);
    }
    else if (e.key === "r" || e.key === "R") {
      if (game.status !== "menu") NW.resetGame();
    }
    else if ((e.key === "+" || e.key === "=") && game.status !== "menu") {
      zoomAt({ x: CONFIG.W / 2, y: CONFIG.H / 2 }, 1.14);
    }
    else if ((e.key === "-" || e.key === "_") && game.status !== "menu") {
      zoomAt({ x: CONFIG.W / 2, y: CONFIG.H / 2 }, 1 / 1.14);
    }
    else if (e.key === "0" && game.status !== "menu") {
      resetCameraView();
    }
  }

  function initInput() {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", () => { game.mouse.over = null; });
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", onKeyDown);
  }

  NW.castleAt = castleAt;
  NW.screenToWorld = screenToWorld;
  NW.zoomAt = zoomAt;
  NW.resetCameraView = resetCameraView;
  NW.initInput = initInput;
})();
