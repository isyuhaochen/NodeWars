(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function normalizeParams(params) {
    const fallback = NW.aiDifficultyParams ? NW.aiDifficultyParams() : {
      threshold: 20,
      minInterval: 2.9,
      maxInterval: 5.6,
      ratio: 0.5,
      aggression: 0.28,
    };
    const raw = params || fallback;
    const minInterval = Math.max(0.1, finiteOr(raw.minInterval, fallback.minInterval));
    const maxInterval = Math.max(minInterval, finiteOr(raw.maxInterval, fallback.maxInterval));
    return {
      threshold: Math.max(0, finiteOr(raw.threshold, fallback.threshold)),
      minInterval,
      maxInterval,
      ratio: clamp(finiteOr(raw.ratio, fallback.ratio), 0.01, 1),
      aggression: clamp(finiteOr(raw.aggression, fallback.aggression), 0, 1),
    };
  }

  function runAI(faction, params) {
    const strategies = game.settings.aiStrategies || {};
    const strategy = strategies[faction] || "strategic";
    const table = NW.ai || {};
    const runner = table[strategy] && table[strategy].run ? table[strategy] : table.strategic || table.greedy;
    return runner && runner.run ? runner.run(faction, normalizeParams(params)) : 0;
  }

  NW.runAI = runAI;
})();
