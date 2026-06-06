(function () {
  "use strict";

  const NW = window.NodeWars = window.NodeWars || {};
  const TAU = Math.PI * 2;

  const CONFIG = {
    W: 960,
    H: 640,
    armySpeed: 56,
    collisionRadius: 15,
    battleZoneRadius: 34,
    battleZoneTtl: 1.4,
    spatialCellSize: 42,
    mergeArmyThreshold: 220,
    mergeCellSize: 24,
    maxMergedArmyCount: 80,
    dispatchSquads: 10,
    dispatchInterval: 0.14,
    maxSkirmishEffects: 80,
    armySpriteDirections: 16,
    armyLabelThreshold: 90,
    aiMaxOrdersPerTick: 3,
    aiCommanderMaxOrders: 10,
    aiCommanderOverflowRatio: 0.84,
    aiCommanderOverflowInterval: 0.65,
    aiCommanderSyncWindow: 5.2,
    aiCommanderFronts: 3,
    aiCommanderOrdersPerFront: 3,
    aiCommanderExpansionNeutralRatio: 0.38,
    aiCommanderExpansionOrdersPerCastle: 2,
    aiOverlordMaxOrders: 32,
    aiOverlordFastOrders: 18,
    aiOverlordFastInterval: 0.7,
    aiOverlordFronts: 6,
    aiOverlordOrdersPerFront: 5,
    aiFocusRetain: 0.86,
    aiReinforceMargin: 7,
    aiThreatWeight: 0.78,
    maxCastleDegree: 4,
    maxRiverBridgesPerRiver: 1,
    maxEventLog: 24,
    maxCastleLevel: 4,
    castleUpgradeMeritCost: 3000,
    captureMeritByLevel: { 1: 200, 2: 400, 3: 600, 4: 800 },
    skirmishBaseDps: 5.5,
    skirmishScaleDps: 0.35,
    skirmishHold: 0.34,
    siegeBaseDps: 4.5,
    siegeScaleDps: 0.30,
    transitGarrisonRatio: 0.25,
    sendRatioDefault: 0.5,
    gameSpeedDefault: 1,
    gameSpeeds: [0.5, 1, 1.5, 2],
    unitTypes: {
      shield: { label: "盾兵" },
      cavalry: { label: "骑兵" },
      archer: { label: "弓箭兵" },
    },
    unitSpeed: {
      shield: 0.5,
      cavalry: 2,
      archer: 1,
    },
    production: { 1: 0.8, 2: 1.6, 3: 2.4, 4: 3.2 },
    maxTroops:  { 1: 40, 2: 60, 3: 80, 4: 100 },
    specialSites: {
      farm: { label: "农庄", production: 0.38, capacity: 6, defense: 0, sight: 0, color: "#5fae5f" },
      fort: { label: "要塞", production: 0, capacity: 18, defense: 0.28, sight: 0, color: "#c28b42" },
      watch: { label: "哨塔", production: 0, capacity: 10, defense: 0, sight: 1, color: "#4aa9b8" },
      barracks: { label: "兵营", production: 0, capacity: 8, defense: 0, sight: 0, deploy: 0.26, color: "#b94d4d" },
      shrine: { label: "圣坛", production: 0.12, capacity: 6, defense: 0, sight: 0, aura: 0.35, color: "#a979d6" },
      market: { label: "集市", production: 0.16, capacity: 8, defense: 0, sight: 0, color: "#d8b34c" },
    },
    difficulty: {
      easy:   { threshold: 27, minInterval: 4.0, maxInterval: 7.4, ratio: 0.46, aggression: 0.10 },
      normal: { threshold: 20, minInterval: 2.9, maxInterval: 5.6, ratio: 0.50, aggression: 0.28 },
      hard:   { threshold: 14, minInterval: 2.0, maxInterval: 3.9, ratio: 0.58, aggression: 0.46 },
    },
    enemyFactions: ["enemy", "enemy2", "enemy3"],
    aiStrategies: {
      overlord: "霸主",
      commander: "指挥官",
      strategic: "战略",
      greedy: "贪心",
    },
    factions: {
      player: {
        label: "蓝方",
        resultLabel: "蓝方",
        plural: "蓝方",
        primary: "#2f9fff",
        dark: "#12344d",
        accent: "#e8f6ff",
        trim: "#8fd4ff",
        castle: "stone",
        soldier: "shield",
      },
      enemy: {
        label: "红方",
        resultLabel: "红方",
        plural: "红方",
        primary: "#e64a3e",
        dark: "#461510",
        accent: "#ffd2c8",
        trim: "#7c2018",
        castle: "spiked",
        soldier: "spear",
      },
      enemy2: {
        label: "紫方",
        resultLabel: "紫方",
        plural: "紫方",
        primary: "#9b63ff",
        dark: "#2d174d",
        accent: "#f2dcff",
        trim: "#5d37a5",
        castle: "crystal",
        soldier: "diamond",
      },
      enemy3: {
        label: "琥珀方",
        resultLabel: "琥珀方",
        plural: "琥珀方",
        primary: "#e89a2f",
        dark: "#4b2c0d",
        accent: "#fff0c2",
        trim: "#8a5619",
        castle: "desert",
        soldier: "banner",
      },
      neutral: {
        label: "中立",
        resultLabel: "中立",
        plural: "中立",
        primary: "#8f9aa5",
        dark: "#303741",
        accent: "#d8dde2",
        trim: "#59626d",
        castle: "ruin",
        soldier: "none",
      },
    },
    map: {
      paper1: "#f0dfb7",
      paper2: "#d4bd82",
      paperCool: "#d8cfac",
      ink: "#5b4527",
      landLight: "#f5e9c8",
      landDark: "#c5ad72",
      grass: "#74885a",
      grassDark: "#4f6540",
      flowerA: "#d96f7c",
      flowerB: "#e6c447",
      mountain: "#8a7758",
      mountainDark: "#5f4d36",
      water: "#65a8b7",
      waterDark: "#3f7e90",
      bank: "rgba(98, 75, 39, 0.30)",
      grat: "rgba(86, 66, 36, 0.095)",
      vignette: "rgba(54,38,16,0.32)",
      speck: "#5c4a2c",
      roadEdge: "rgba(62, 43, 21, 0.74)",
      roadBody: "#d1ad6c",
      roadCenter: "rgba(62,43,21,0.62)",
      bridgeWood: "#8a6031",
      bridgeEdge: "#4f361c",
    },
  };

  CONFIG.colors = {};
  Object.keys(CONFIG.factions).forEach((id) => {
    CONFIG.colors[id] = CONFIG.factions[id].primary;
    CONFIG.colors[id + "Dark"] = CONFIG.factions[id].dark;
  });

  const DEFAULT_SETTINGS = {
    castleCount: 200,
    enemies: 3,
    attackRange: "adjacent",
    visibility: "fog",
    difficulty: "hard",
    spawnMode: "random",
    seed: "",
    controllers: {
      player: "human",
      enemy: "ai",
      enemy2: "ai",
      enemy3: "ai",
    },
    aiStrategies: {
      player: "overlord",
      enemy: "strategic",
      enemy2: "strategic",
      enemy3: "strategic",
    },
    teams: {
      player: "1",
      enemy: "2",
      enemy2: "2",
      enemy3: "2",
    },
  };

  function enemyList(n) {
    return CONFIG.enemyFactions.slice(0, Math.max(1, Math.min(3, n)));
  }

  function factionMeta(id) {
    return CONFIG.factions[id] || CONFIG.factions.neutral;
  }

  function factionResultLabel(id) {
    const meta = factionMeta(id);
    return meta.resultLabel || meta.label || id;
  }

  NW.TAU = TAU;
  NW.CONFIG = CONFIG;
  NW.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  NW.enemyList = enemyList;
  NW.factionMeta = factionMeta;
  NW.factionResultLabel = factionResultLabel;
})();
