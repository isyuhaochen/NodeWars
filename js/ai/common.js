(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;

  function memoryFor(faction) {
    if (!game.aiMemory[faction]) game.aiMemory[faction] = {};
    return game.aiMemory[faction];
  }

  function ownedCastles(faction) {
    return game.castles.filter((c) => c.owner === faction);
  }

  function hostileCastles(faction) {
    return game.castles.filter((c) => !NW.sameTeam(c.owner, faction));
  }

  function reachableTargets(source, faction) {
    if (game.settings.attackRange === "adjacent") {
      const targets = new Map();
      const seen = new Set([source.id]);
      const queue = [source.id];

      for (let qi = 0; qi < queue.length; qi++) {
        const current = game.castles[queue[qi]];
        for (const id of current.adj) {
          const target = game.castles[id];
          if (!target) continue;
          if (NW.sameTeam(target.owner, faction)) {
            if (!seen.has(id)) {
              seen.add(id);
              queue.push(id);
            }
          } else {
            targets.set(id, target);
          }
        }
      }

      return Array.from(targets.values());
    }
    return game.castles.filter((target) => !NW.sameTeam(target.owner, faction) && NW.canAttack(source, target));
  }

  function friendlyIncoming(castle, faction) {
    return NW.incomingTroops(castle, faction);
  }

  function hostileIncoming(castle, faction) {
    let troops = 0;
    for (const f of NW.activeFactions()) {
      if (!NW.sameTeam(f, faction)) troops += NW.incomingTroops(castle, f);
    }
    return troops;
  }

  function effectiveDefense(target, attacker) {
    if (target.owner === attacker) {
      return Math.max(0, target.troops + friendlyIncoming(target, attacker) - hostileIncoming(target, attacker));
    }
    return Math.max(0, target.troops + friendlyIncoming(target, target.owner) * 0.65 - friendlyIncoming(target, attacker) * 0.8);
  }

  function adjacentHostileCount(castle, faction) {
    let count = 0;
    for (const id of castle.adj) if (!NW.sameTeam(game.castles[id].owner, faction)) count++;
    return count;
  }

  function adjacentFriendlyCount(castle, faction) {
    let count = 0;
    for (const id of castle.adj) if (NW.sameTeam(game.castles[id].owner, faction)) count++;
    return count;
  }

  function castleValue(castle) {
    return castle.level * 42 + castle.adj.size * 12;
  }

  function routeDistance(source, target) {
    const d = NW.roadDistance(source, target);
    return Number.isFinite(d) ? d : 9999;
  }

  NW.ai = NW.ai || {};
  NW.ai.common = {
    memoryFor,
    ownedCastles,
    hostileCastles,
    reachableTargets,
    friendlyIncoming,
    hostileIncoming,
    effectiveDefense,
    adjacentHostileCount,
    adjacentFriendlyCount,
    castleValue,
    routeDistance,
  };
})();
