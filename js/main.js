(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;

  let last = 0;
  let lastRender = 0;
  let lastDomSync = 0;
  let lastVisibility = 0;
  let lastStatus = null;

  function visualLoad() {
    return game.castles.length +
      game.armies.length * 1.2 +
      game.dispatches.length * 0.7 +
      game.battleZones.length * 1.5 +
      game.flashes.length +
      game.skirmishes.length;
  }

  function renderIntervalMs() {
    if (game.status !== "playing") return 80;
    const load = visualLoad();
    if (game.drag.active || game.cameraDrag.active || game.mouse.over || game.selected) return load > 700 ? 33 : 16;
    if (load > 1000) return 50;
    if (load > 520) return 33;
    return 16;
  }

  function domIntervalMs() {
    if (game.status !== "playing") return 180;
    const load = visualLoad();
    if (load > 800) return 520;
    if (load > 420) return 320;
    return 160;
  }

  function visibilityIntervalMs() {
    if (game.status !== "playing") return 180;
    return visualLoad() > 520 ? 180 : 90;
  }

  function loop(ts) {
    if (!last) last = ts;
    let dt = (ts - last) / 1000;
    last = ts;
    if (dt > 0.05) dt = 0.05;
    game.now = ts;

    if (game.status === "playing" && !game.paused) NW.update(dt * game.speed);
    if (ts - lastVisibility > visibilityIntervalMs() || game.status !== lastStatus) {
      NW.updateVisibility();
      lastVisibility = ts;
    }
    if (ts - lastRender > renderIntervalMs() || game.status !== lastStatus) {
      NW.render();
      lastRender = ts;
    }
    if (ts - lastDomSync > domIntervalMs() || game.status !== lastStatus) {
      NW.syncDOM();
      lastDomSync = ts;
      lastStatus = game.status;
    }
    requestAnimationFrame(loop);
  }

  function init() {
    NW.setupCanvas();
    NW.initSettingsUI();
    NW.initInput();
    NW.newWorld();
    game.status = "menu";

    window.addEventListener("resize", () => {
      NW.setupCanvas();
    });

    requestAnimationFrame(loop);
  }

  init();
})();
