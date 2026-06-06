(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;

  const el = {
    chips: document.getElementById("chips"),
    timer: document.getElementById("timer"),
    settings: document.getElementById("settings"),
    overlay: document.getElementById("overlay"),
    result: document.getElementById("result"),
    resultSub: document.getElementById("resultSub"),
    resultStats: document.getElementById("resultStats"),
    pauseBtn: document.getElementById("pauseBtn"),
    mapActions: document.getElementById("mapActions"),
    upgradeBtn: document.getElementById("upgradeBtn"),
    gatherBtn: document.getElementById("gatherBtn"),
    shieldBtn: document.getElementById("shieldBtn"),
    cavalryBtn: document.getElementById("cavalryBtn"),
    archerBtn: document.getElementById("archerBtn"),
    closeSettings: document.getElementById("closeSettings"),
    spectatorPanel: document.getElementById("spectatorPanel"),
    inspectPanel: document.getElementById("inspectPanel"),
    legendPanel: document.getElementById("legendPanel"),
    eventsPanel: document.getElementById("eventsPanel"),
  };

  const chipEls = new Map();
  const htmlCache = new WeakMap();

  function setHTML(node, html) {
    if (!node || htmlCache.get(node) === html) return;
    node.innerHTML = html;
    htmlCache.set(node, html);
  }

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function chipForFaction(faction) {
    let chip = chipEls.get(faction);
    if (chip) return chip;

    const meta = NW.factionMeta(faction);
    const root = document.createElement("div");
    root.className = "chip";
    root.style.setProperty("--chip-color", meta.primary);
    const label = document.createElement("b");
    const value = document.createElement("span");
    root.append(label, value);
    el.chips.append(root);
    chip = { root, label, value };
    chipEls.set(faction, chip);
    return chip;
  }

  function setRatio(r) {
    game.sendRatio = r;
    updateRatioButtons();
  }

  function updateRatioButtons() {
    document.querySelectorAll(".ratio-btn").forEach((b) => {
      b.classList.toggle("active", parseFloat(b.dataset.ratio) === game.sendRatio);
    });
  }

  function updateSpeedButtons() {
    document.querySelectorAll(".speed-btn").forEach((b) => {
      b.classList.toggle("active", parseFloat(b.dataset.speed) === game.speed);
    });
  }

  function selectedHumanCastles() {
    const group = (game.selectedGroup || []).filter((c) => c && NW.isHumanFaction(c.owner));
    if (group.length) return group;
    return game.selected && NW.isHumanFaction(game.selected.owner) ? [game.selected] : [];
  }

  function productionKey(castle) {
    const mix = NW.normalizeMix(castle && castle.productionMix);
    return NW.UNIT_KEYS.reduce((best, key) => mix[key] > mix[best] ? key : best, "shield");
  }

  function setProduction(type) {
    const castles = selectedHumanCastles();
    if (!castles.length) return;
    const mix = {};
    mix[type] = 1;
    for (const castle of castles) castle.productionMix = NW.normalizeMix(mix);
    if (NW.syncDOM) NW.syncDOM();
  }

  function positionMapActions(target) {
    if (!el.mapActions) return;
    if (!target || game.status !== "playing" || !NW.worldToScreen) {
      el.mapActions.classList.add("hidden");
      return;
    }
    const canvas = NW.canvas;
    const stage = canvas.parentElement;
    const canvasRect = canvas.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const p = NW.worldToScreen(target.x, target.y);
    const sx = canvasRect.width / CONFIG.W;
    const sy = canvasRect.height / CONFIG.H;
    const left = canvasRect.left - stageRect.left + p.x * sx;
    const top = canvasRect.top - stageRect.top + (p.y - target.radius - 18) * sy;
    el.mapActions.style.left = `${Math.round(left)}px`;
    el.mapActions.style.top = `${Math.max(8, Math.round(top))}px`;
    el.mapActions.classList.remove("hidden");
  }

  function segValue(id) {
    const active = document.querySelector(`#${id} .active`);
    return active ? active.dataset.v : null;
  }

  function setSegValue(id, value) {
    const seg = document.getElementById(id);
    seg.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.v === String(value));
    });
  }

  function randomSeed() {
    return String(Math.floor(Math.random() * 1e9));
  }

  function readSettingsFromUI() {
    game.settings.castleCount = parseInt(document.getElementById("setCastles").value, 10);
    game.settings.enemies = parseInt(segValue("setEnemies"), 10);
    game.settings.attackRange = segValue("setAttack");
    game.settings.visibility = segValue("setVisibility");
    game.settings.difficulty = segValue("setDifficulty");
    game.settings.spawnMode = segValue("setSpawnMode") || "edge";
    game.settings.controllers = {
      player: segValue("ctrl-player") || "human",
      enemy: segValue("ctrl-enemy") || "ai",
      enemy2: segValue("ctrl-enemy2") || "ai",
      enemy3: segValue("ctrl-enemy3") || "ai",
    };
    game.settings.aiStrategies = {
      player: document.getElementById("ai-player").value,
      enemy: document.getElementById("ai-enemy").value,
      enemy2: document.getElementById("ai-enemy2").value,
      enemy3: document.getElementById("ai-enemy3").value,
    };
    game.settings.teams = {
      player: document.getElementById("team-player").value,
      enemy: document.getElementById("team-enemy").value,
      enemy2: document.getElementById("team-enemy2").value,
      enemy3: document.getElementById("team-enemy3").value,
    };
    const field = document.getElementById("setSeed");
    let seed = field.value.trim();
    if (!seed) {
      seed = randomSeed();
      field.value = seed;
    }
    game.settings.seed = seed;
  }

  function initSettingsUI() {
    const slider = document.getElementById("setCastles");
    const valEl = document.getElementById("castleCountVal");
    const paintSlider = () => {
      const pct = ((slider.value - slider.min) / (slider.max - slider.min)) * 100;
      slider.style.background = `linear-gradient(90deg, var(--player) ${pct}%, var(--line) ${pct}%)`;
      valEl.textContent = slider.value;
    };

    slider.addEventListener("input", paintSlider);
    paintSlider();

    setSegValue("setEnemies", game.settings.enemies);
    setSegValue("setAttack", game.settings.attackRange);
    setSegValue("setVisibility", game.settings.visibility);
    setSegValue("setDifficulty", game.settings.difficulty);
    setSegValue("setSpawnMode", game.settings.spawnMode || "edge");
    setSegValue("ctrl-player", game.settings.controllers.player);
    setSegValue("ctrl-enemy", game.settings.controllers.enemy);
    setSegValue("ctrl-enemy2", game.settings.controllers.enemy2);
    setSegValue("ctrl-enemy3", game.settings.controllers.enemy3);
    document.getElementById("ai-player").value = game.settings.aiStrategies.player;
    document.getElementById("ai-enemy").value = game.settings.aiStrategies.enemy;
    document.getElementById("ai-enemy2").value = game.settings.aiStrategies.enemy2;
    document.getElementById("ai-enemy3").value = game.settings.aiStrategies.enemy3;
    document.getElementById("team-player").value = game.settings.teams.player;
    document.getElementById("team-enemy").value = game.settings.teams.enemy;
    document.getElementById("team-enemy2").value = game.settings.teams.enemy2;
    document.getElementById("team-enemy3").value = game.settings.teams.enemy3;

    const updateControllerRows = () => {
      const enemies = parseInt(segValue("setEnemies"), 10);
      document.querySelectorAll(".controller-row").forEach((row) => {
        const faction = row.dataset.faction;
        const visible = faction === "player" ||
          faction === "enemy" && enemies >= 1 ||
          faction === "enemy2" && enemies >= 2 ||
          faction === "enemy3" && enemies >= 3;
        row.classList.toggle("hidden", !visible);
        const aiSelect = document.getElementById("ai-" + faction);
        const isAi = segValue("ctrl-" + faction) === "ai";
        if (aiSelect) aiSelect.disabled = !isAi;
        row.classList.toggle("human-controller", !isAi);
      });
    };

    document.querySelectorAll(".seg").forEach((seg) => {
      seg.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          seg.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          if (seg.id === "setEnemies" || seg.id.startsWith("ctrl-")) updateControllerRows();
        });
      });
    });
    updateControllerRows();

    document.querySelectorAll(".ratio-btn").forEach((b) => {
      b.addEventListener("click", () => setRatio(parseFloat(b.dataset.ratio)));
    });
    document.querySelectorAll(".speed-btn").forEach((b) => {
      b.addEventListener("click", () => NW.setGameSpeed(parseFloat(b.dataset.speed)));
    });
    el.pauseBtn.addEventListener("click", NW.togglePause);
    el.upgradeBtn.addEventListener("click", () => {
      if (game.selected && NW.isHumanFaction(game.selected.owner)) {
        NW.upgradeCastle(game.selected, game.selected.owner);
        if (NW.syncDOM) NW.syncDOM();
      }
    });
    el.gatherBtn.addEventListener("click", () => {
      if (game.selected && NW.isHumanFaction(game.selected.owner) && NW.gatherToCastle) {
        NW.gatherToCastle(game.selected, game.selected.owner);
      }
    });
    el.shieldBtn.addEventListener("click", () => setProduction("shield"));
    el.cavalryBtn.addEventListener("click", () => setProduction("cavalry"));
    el.archerBtn.addEventListener("click", () => setProduction("archer"));
    document.getElementById("restart").addEventListener("click", () => {
      if (game.status !== "menu") NW.resetGame();
    });
    document.getElementById("settingsBtn").addEventListener("click", NW.openSettings);
    el.closeSettings.addEventListener("click", NW.closeSettings);
    document.getElementById("startGame").addEventListener("click", () => {
      readSettingsFromUI();
      NW.resetGame();
    });
    document.getElementById("rollSeed").addEventListener("click", () => {
      document.getElementById("setSeed").value = randomSeed();
    });
    document.getElementById("playAgain").addEventListener("click", NW.resetGame);
    document.getElementById("changeSettings").addEventListener("click", NW.openSettings);

    updateRatioButtons();
    updateSpeedButtons();
  }

  function renderResultStats() {
    const rows = NW.activeFactions().map((f) => {
      const meta = NW.factionMeta(f);
      const totals = NW.factionTotals(f);
      const s = game.stats[f] || {};
      return `<tr>
        <th style="color:${meta.primary}">${NW.factionResultLabel(f)}</th>
        <td>${totals.castles}</td>
        <td>${totals.troops}</td>
        <td>${Math.floor(s.produced || 0)}</td>
        <td>${Math.floor(s.sent || 0)}</td>
        <td>${Math.floor(s.killed || 0)}</td>
        <td>${Math.floor(s.merit || 0)}</td>
        <td>${Math.floor(s.lost || 0)}</td>
        <td>${Math.floor(s.captures || 0)}</td>
        <td>${Math.floor(s.upgrades || 0)}</td>
      </tr>`;
    }).join("");

    setHTML(el.resultStats, `<table>
      <thead><tr>
        <th>阵营</th><th>城池</th><th>兵力</th><th>产兵</th><th>派兵</th><th>击杀</th><th>战功</th><th>损失</th><th>占领</th><th>升级</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`);
  }

  function siteSummary(castle) {
    if (!castle || !castle.special) return "无";
    const site = CONFIG.specialSites[castle.special];
    const bits = [site.label];
    if (site.production) bits.push(`产兵 +${Math.round(site.production * 100)}%`);
    if (site.capacity) bits.push(`容量 +${site.capacity}`);
    if (site.defense) bits.push(`防守 +${Math.round(site.defense * 100)}%`);
    if (site.sight) bits.push("视野 +1");
    if (site.deploy) bits.push(`出兵 +${Math.round(site.deploy * 100)}%`);
    if (site.aura) bits.push(`补给 +${site.aura}/秒`);
    return bits.join(" · ");
  }

  function modeLabel(value) {
    return value === "adjacent" ? "仅相邻" : "视野内";
  }

  function difficultyLabel(value) {
    if (value === "easy") return "简单";
    if (value === "hard") return "困难";
    return "普通";
  }

  function spawnModeLabel(value) {
    return value === "random" ? "随机出生" : "边缘出生";
  }

  function teamSuffix(faction) {
    const team = NW.teamOf(faction);
    const members = NW.activeFactions().filter((f) => NW.teamOf(f) === team);
    return members.length > 1 ? ` · ${NW.teamLabel(team)}` : "";
  }

  function teamMembersLabel(team) {
    const members = NW.activeFactions().filter((f) => NW.teamOf(f) === team);
    return members.length ? members.map((f) => NW.factionResultLabel(f)).join("、") : "无人";
  }

  function renderSpectatorPanel() {
    if (!el.spectatorPanel) return;
    const rows = NW.activeFactions().map((f) => {
      const totals = NW.factionTotals(f);
      const stats = game.stats[f] || {};
      const score = totals.castles * 120 + totals.troops + (stats.captures || 0) * 35;
      return { f, team: NW.teamOf(f), totals, stats, score };
    }).sort((a, b) => b.score - a.score);
    const leader = rows[0];
    setHTML(el.spectatorPanel, `<h3>战局</h3>
      <div class="side-kv"><span>领先</span><b style="color:${NW.factionMeta(leader.f).primary}">${NW.factionResultLabel(leader.f)}${teamSuffix(leader.f)}</b></div>
      <div class="side-kv"><span>模式</span><b>${modeLabel(game.settings.attackRange)} · ${difficultyLabel(game.settings.difficulty)} · ${spawnModeLabel(game.settings.spawnMode)}</b></div>
      <div class="side-kv"><span>速度</span><b>${game.paused ? "已暂停" : game.speed + "x"}</b></div>
      <div class="mini-ranks">${rows.map((r, i) => `<div><span>${i + 1}. ${NW.factionResultLabel(r.f)}${teamSuffix(r.f)}</span><b>${r.totals.castles} 城 ${r.totals.troops} 兵</b></div>`).join("")}</div>`);
  }

  function renderInspectPanel() {
    if (!el.inspectPanel) return;
    const c = game.inspectCastle || game.selected || game.mouse.over;
    if (!c) {
      const group = game.selectedGroup && game.selectedGroup.length ? `已选择 ${game.selectedGroup.length} 座城池` : "选择或悬停一座城池";
      setHTML(el.inspectPanel, `<h3>城池</h3><p class="side-empty">${group}</p>`);
      return;
    }
    const meta = NW.factionMeta(c.owner);
    const incoming = NW.incomingTroops(c);
    const hostile = c.owner !== "neutral" ? NW.hostileIncomingTroops(c, c.owner) : 0;
    const maxLevel = CONFIG.maxCastleLevel || 4;
    const ownerStats = game.stats[c.owner] || {};
    const ownerMerit = Math.floor(ownerStats.merit || 0);
    const cost = c.level < maxLevel ? NW.upgradeCost(c) : null;
    const pct = cost ? Math.min(100, Math.floor((ownerMerit / cost) * 100)) : 100;
    const mix = NW.normalizeMix(c.productionMix);
    const mixText = NW.UNIT_KEYS
      .filter((key) => mix[key] > 0.01)
      .map((key) => `${CONFIG.unitTypes[key].label}${Math.round(mix[key] * 100)}%`)
      .join(" / ");
    setHTML(el.inspectPanel, `<h3>城池 ${c.id + 1}</h3>
      <div class="side-kv"><span>归属</span><b style="color:${meta.primary}">${NW.factionResultLabel(c.owner)}</b></div>
      <div class="side-kv"><span>队伍</span><b>${c.owner === "neutral" ? "中立" : NW.teamLabel(NW.teamOf(c.owner))}</b></div>
      <div class="side-kv"><span>等级</span><b>${c.level}/${maxLevel}</b></div>
      <div class="side-kv"><span>驻军</span><b>${Math.floor(c.troops)}</b></div>
      <div class="side-kv"><span>兵种</span><b>${NW.unitSummary(c.units) || "无"}</b></div>
      <div class="side-kv"><span>驻军上限</span><b>无上限</b></div>
      <div class="side-kv"><span>产兵停止线</span><b>${c.productionCap}</b></div>
      <div class="side-kv"><span>产兵</span><b>${c.owner === "neutral" ? "0" : c.production.toFixed(1) + "/秒"}</b></div>
      <div class="side-kv"><span>生产</span><b>${c.owner === "neutral" ? "无" : mixText}</b></div>
      ${c.owner !== "neutral" ? `<div class="side-kv"><span>战功</span><b>${ownerMerit}</b></div>` : ""}
      <div class="side-kv"><span>在途</span><b>${Math.floor(incoming)}${hostile ? " / 敌 -" + Math.floor(hostile) : ""}</b></div>
      <div class="side-kv"><span>据点</span><b>${siteSummary(c)}</b></div>
      ${cost ? `<div class="upgrade-meter"><span style="width:${pct}%"></span></div><p class="side-empty">升级消耗 ${cost} 战功</p>` : `<p class="side-empty">已满级</p>`}`);
  }

  function renderEventsPanel() {
    if (!el.eventsPanel) return;
    const events = game.events.slice(-6).reverse();
    setHTML(el.eventsPanel, `<h3>事件</h3>` + (events.length
      ? `<div class="event-list">${events.map((ev) => {
          const t = `${Math.floor(ev.time / 60)}:${String(Math.floor(ev.time % 60)).padStart(2, "0")}`;
          const col = ev.faction ? NW.factionMeta(ev.faction).primary : "var(--muted)";
          return `<div><b style="color:${col}">${t}</b><span>${ev.text}</span></div>`;
        }).join("")}</div>`
      : `<p class="side-empty">暂无事件</p>`));
  }

  function renderLegendPanel() {
    if (!el.legendPanel) return;
    const descriptions = {
      farm: "产兵更快",
      fort: "更能守城",
      watch: "扩大视野",
      barracks: "出兵更快",
      shrine: "相邻补给",
      market: "产兵容量",
    };
    setHTML(el.legendPanel, `<h3>据点标识</h3>
      <div class="legend-list">${Object.keys(CONFIG.specialSites).map((id) => {
        const site = CONFIG.specialSites[id];
        return `<div><b class="site-icon site-${id}" style="--site-color:${site.color}"></b><span>${site.label}</span><em>${descriptions[id]}</em></div>`;
      }).join("")}</div>`);
  }

  function syncDOM() {
    const fog = game.settings.visibility === "fog" && game.status !== "menu" && !NW.viewerSeesFullMap();
    const viewerFaction = fog ? NW.humanFactions()[0] : null;
    const hidden = "?";

    const shownFactions = NW.activeFactions().concat("neutral");
    chipEls.forEach((chip, faction) => {
      chip.root.classList.toggle("hidden", !shownFactions.includes(faction));
    });

    for (const faction of shownFactions) {
      const meta = NW.factionMeta(faction);
      const totals = NW.factionTotals(faction);
      const stats = game.stats[faction] || {};
      const chip = chipForFaction(faction);
      const hideTroops = fog && !NW.sameTeam(faction, viewerFaction);
      chip.root.classList.remove("hidden");
      setText(chip.label, NW.factionResultLabel(faction));
      const merit = faction === "neutral" || hideTroops ? hidden : Math.floor(stats.merit || 0);
      setText(chip.value, `城池 ${totals.castles}  兵力 ${hideTroops ? hidden : totals.troops}  战功 ${merit}`);
      chip.root.style.setProperty("--chip-color", meta.primary);
    }
    renderSpectatorPanel();
    renderInspectPanel();
    renderLegendPanel();
    renderEventsPanel();

    const t = Math.floor(game.elapsed);
    setText(el.timer, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`);
    setText(el.pauseBtn, game.paused ? "继续" : "暂停");
    el.pauseBtn.classList.toggle("active", game.paused);
    const productionTargets = selectedHumanCastles();
    const actionTarget = productionTargets[0] || null;
    positionMapActions(actionTarget);

    const canUpgrade = actionTarget && game.selected && NW.isHumanFaction(game.selected.owner) && NW.canUpgradeCastle(game.selected, game.selected.owner);
    el.upgradeBtn.disabled = !canUpgrade;
    const upgradeCost = game.selected ? NW.upgradeCost(game.selected) : 0;
    el.upgradeBtn.title = canUpgrade ? `升级城池：${upgradeCost}战功` : "战功不足或已满级";
    el.gatherBtn.disabled = !actionTarget;
    const currentProduction = actionTarget ? productionKey(actionTarget) : null;
    [
      ["shield", el.shieldBtn],
      ["cavalry", el.cavalryBtn],
      ["archer", el.archerBtn],
    ].forEach(([type, btn]) => {
      btn.disabled = !actionTarget;
      btn.classList.toggle("active", currentProduction === type);
    });

    el.settings.classList.toggle("hidden", game.status !== "menu");
    el.closeSettings.style.display = game.hasStarted ? "" : "none";
    const ended = game.status === "won" || game.status === "lost";
    el.overlay.classList.toggle("hidden", !ended);

    if (ended) {
      const winnerMeta = game.winner ? NW.factionMeta(game.winner) : null;
      const winner = game.winnerTeam ? NW.teamLabel(game.winnerTeam) : game.winner ? NW.factionResultLabel(game.winner) : "无人";
      const winnerDetail = game.winnerTeam ? teamMembersLabel(game.winnerTeam) : game.winner ? NW.factionResultLabel(game.winner) : winner;
      el.result.style.color = winnerMeta ? winnerMeta.primary : "";
      if (game.status === "won") {
        setText(el.result, `${winner}胜利！`);
        el.result.className = "win";
        setText(el.resultSub, `胜者：${winnerDetail}  ·  用时 ${el.timer.textContent}  ·  种子 ${game.settings.seed}`);
        renderResultStats();
      } else {
        setText(el.result, game.winner ? `${winner}获胜` : "无人获胜");
        el.result.className = "lose";
        setText(el.resultSub, `胜者：${winnerDetail}  ·  用时 ${el.timer.textContent}  ·  种子 ${game.settings.seed}`);
        renderResultStats();
      }
    } else {
      el.result.style.color = "";
    }
  }

  NW.setRatio = setRatio;
  NW.updateRatioButtons = updateRatioButtons;
  NW.updateSpeedButtons = updateSpeedButtons;
  NW.readSettingsFromUI = readSettingsFromUI;
  NW.initSettingsUI = initSettingsUI;
  NW.syncDOM = syncDOM;
})();
