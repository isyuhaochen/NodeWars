(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;

  let last = 0;
  let lastDomSync = 0;
  let lastStatus = null;

  function loop(ts) {
    if (!last) last = ts;
    let dt = (ts - last) / 1000;
    last = ts;
    if (dt > 0.05) dt = 0.05;
    game.now = ts;

    if (game.status === "playing" && !game.paused) NW.update(dt * game.speed);
    NW.updateVisibility();
    NW.render();
    if (ts - lastDomSync > 120 || game.status !== lastStatus) {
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
