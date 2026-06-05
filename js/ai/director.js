(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;

  function runAI(faction, params) {
    const strategies = game.settings.aiStrategies || {};
    const strategy = strategies[faction] || "strategic";
    const table = NW.ai || {};
    const runner = table[strategy] && table[strategy].run ? table[strategy] : table.strategic || table.greedy;
    return runner && runner.run ? runner.run(faction, params) : 0;
  }

  NW.runAI = runAI;
})();
