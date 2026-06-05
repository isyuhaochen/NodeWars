(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;
  const canvas = NW.canvas;
  let lastClickCastle = null;
  let lastClickTime = 0;

  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (CONFIG.W / r.width),
      y: (e.clientY - r.top) * (CONFIG.H / r.height),
    };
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
  }

  function setSingleSelection(c) {
    game.selected = c;
    game.selectedGroup = c ? [c] : [];
    game.inspectCastle = c || null;
  }

  function toggleGroupCastle(c) {
    if (!c || !NW.isHumanFaction(c.owner)) return;
    if (!sameGroupOwner(c)) game.selectedGroup = [];
    const idx = game.selectedGroup.indexOf(c);
    if (idx >= 0) game.selectedGroup.splice(idx, 1);
    else game.selectedGroup.push(c);
    game.selected = game.selectedGroup[0] || null;
    game.inspectCastle = c;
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
      if (target === source || target.owner === source.owner || !NW.canAttack(source, target)) continue;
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
      else if (game.selected === c && game.selectedGroup.length <= 1) clearSelection();
      else setSingleSelection(c);
    } else if (game.selected || game.selectedGroup.length) {
      sendSelectedGroup(c);
    }
  }

  function onPointerDown(e) {
    if (game.status !== "playing") return;
    canvas.setPointerCapture(e.pointerId);
    const p = pointerPos(e);
    game.mouse.x = p.x;
    game.mouse.y = p.y;
    game.drag.sx = p.x;
    game.drag.sy = p.y;
    game.drag.potential = false;
    game.drag.active = false;

    const c = castleAt(p);
    if (c) game.inspectCastle = c;
    if (c && NW.isHumanFaction(c.owner)) {
      if (!e.shiftKey) setSingleSelection(c);
      game.drag.potential = true;
    }
    e.preventDefault();
  }

  function onPointerMove(e) {
    const p = pointerPos(e);
    game.mouse.x = p.x;
    game.mouse.y = p.y;
    game.mouse.over = castleAt(p);

    if (game.drag.potential && !game.drag.active &&
        Math.hypot(p.x - game.drag.sx, p.y - game.drag.sy) > 6) {
      game.drag.active = true;
    }
  }

  function onPointerUp(e) {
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
  }

  function initInput() {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", () => { game.mouse.over = null; });
    window.addEventListener("keydown", onKeyDown);
  }

  NW.castleAt = castleAt;
  NW.initInput = initInput;
})();
