(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;

  const game = {
    castles: [],
    armies: [],
    armyPool: [],
    dispatches: [],
    edges: [],
    edgeMap: new Map(),
    pathCache: new Map(),
    pathPointCache: new Map(),
    pathDistanceCache: new Map(),
    terrain: null,
    selected: null,
    selectedGroup: [],
    inspectCastle: null,
    sendRatio: CONFIG.sendRatioDefault,
    speed: CONFIG.gameSpeedDefault,
    paused: false,
    status: "menu",
    previousStatus: "menu",
    aiTimer: 3,
    elapsed: 0,
    now: 0,
    settings: {
      ...NW.DEFAULT_SETTINGS,
      controllers: { ...NW.DEFAULT_SETTINGS.controllers },
      aiStrategies: { ...NW.DEFAULT_SETTINGS.aiStrategies },
      teams: { ...NW.DEFAULT_SETTINGS.teams },
    },
    mouse: { x: 0, y: 0, over: null },
    drag: { active: false, potential: false, sx: 0, sy: 0 },
    flashes: [],
    skirmishes: [],
    battleZones: [],
    aiMemory: {},
    stats: {},
    events: [],
    simRng: Math.random,
    _seedInt: 0,
    winner: null,
    winnerTeam: null,
    hasStarted: false,
  };

  NW.game = game;
})();
