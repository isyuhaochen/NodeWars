(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;

  class Castle {
    constructor(opts) {
      this.id = opts.id;
      this.owner = opts.owner;
      this.troops = opts.troops;
      this.level = opts.level;
      this.special = opts.special || null;
      this.x = opts.x;
      this.y = opts.y;
      this.adj = new Set();
      this._vis = true;
    }

    get radius() {
      return 16 + this.level * 4;
    }

    get production() {
      const base = CONFIG.production[this.level] || 1;
      const site = this.special ? CONFIG.specialSites[this.special] : null;
      return site ? base * (1 + site.production) : base;
    }

    get maxTroops() {
      const base = CONFIG.maxTroops[this.level] || 40;
      const site = this.special ? CONFIG.specialSites[this.special] : null;
      return base + (site ? site.capacity : 0);
    }

    produce(dt) {
      if (this.owner === "neutral") return;
      if (this.troops < this.maxTroops) {
        this.troops = Math.min(this.maxTroops, this.troops + this.production * dt);
      }
    }
  }

  class Army {
    constructor(opts) {
      this.init(opts);
    }

    init(opts) {
      const rng = opts.rng || Math.random;
      this.owner = opts.owner;
      this.count = opts.count;
      this.target = opts.target;
      this.pathIds = opts.pathIds || [];
      this.pathKey = this.pathIds.join(">");
      this.points = opts.points.map((p) => ({ x: p.x, y: p.y, nodeId: p.nodeId }));
      this.segment = 0;
      this.x = this.points[0].x;
      this.y = this.points[0].y;
      this.arrived = false;
      this.dead = false;
      this.nodeReached = null;
      this.siegeCastleId = null;
      this.hold = 0;
      this.speed = CONFIG.armySpeed;
      this.lane = (rng() - 0.5) * 10;
      this.updateSegmentCache();
      return this;
    }

    updateSegmentCache() {
      const a = this.points[Math.min(this.segment, this.points.length - 1)];
      const b = this.points[Math.min(this.segment + 1, this.points.length - 1)] || a;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      this.dirx = dx / d;
      this.diry = dy / d;
      this.normx = -dy / d;
      this.normy = dx / d;
      this._angle = Math.atan2(dy, dx);
      return { a, b };
    }

    get currentSegment() {
      const a = this.points[Math.min(this.segment, this.points.length - 1)];
      const b = this.points[Math.min(this.segment + 1, this.points.length - 1)] || a;
      return { a, b };
    }

    get angle() {
      return this._angle;
    }

    get rx() {
      return this.x + this.normx * this.lane;
    }

    get ry() {
      return this.y + this.normy * this.lane;
    }

    normal() {
      return { x: this.normx, y: this.normy };
    }

    update(dt) {
      this.nodeReached = null;
      if (this.dead || this.arrived || this.siegeCastleId !== null) return;
      if (this.hold > 0) {
        this.hold = Math.max(0, this.hold - dt);
        return;
      }

      let remaining = this.speed * dt;

      while (remaining > 0 && this.segment < this.points.length - 1) {
        const next = this.points[this.segment + 1];
        const dx = next.x - this.x;
        const dy = next.y - this.y;
        const d = Math.hypot(dx, dy);

        if (d < 0.001) {
          this.segment++;
          this.updateSegmentCache();
          continue;
        }

        if (remaining >= d) {
          this.x = next.x;
          this.y = next.y;
          this.segment++;
          this.updateSegmentCache();
          if (next.nodeId !== undefined && next.nodeId !== this.pathIds[0]) {
            this.nodeReached = next.nodeId;
            return;
          }
          remaining -= d;
        } else {
          const k = remaining / d;
          this.x += dx * k;
          this.y += dy * k;
          remaining = 0;
        }
      }

      if (this.segment >= this.points.length - 1) {
        this.arrived = true;
        this.x = this.target.x;
        this.y = this.target.y;
      }
    }
  }

  class Dispatch {
    constructor(opts) {
      this.owner = opts.owner;
      this.source = opts.source;
      this.target = opts.target;
      this.pathIds = opts.pathIds;
      this.points = opts.points;
      this.remaining = opts.count;
      this.pulseSize = Math.max(1, Math.ceil(opts.count / CONFIG.dispatchSquads));
      this.interval = opts.interval || CONFIG.dispatchInterval;
      this.timer = 0;
    }

    update(dt) {
      const game = NW.game;
      if (this.remaining <= 0) return true;
      this.timer -= dt;

      while (this.timer <= 0 && this.remaining > 0) {
        const size = Math.min(this.pulseSize, this.remaining);
        this.remaining -= size;
        game.armies.push(NW.acquireArmy({
          owner: this.owner,
          count: size,
          target: this.target,
          points: this.points,
          pathIds: this.pathIds,
          rng: game.simRng,
        }));
        this.timer += this.interval;
      }

      return this.remaining <= 0;
    }
  }

  function acquireArmy(opts) {
    const game = NW.game;
    const army = game.armyPool.pop();
    return army ? army.init(opts) : new Army(opts);
  }

  function releaseArmy(army) {
    const game = NW.game;
    if (game.armyPool.length >= 600) return;
    army.dead = true;
    army.points = [];
    army.pathIds = [];
    army.target = null;
    game.armyPool.push(army);
  }

  NW.Castle = Castle;
  NW.Army = Army;
  NW.Dispatch = Dispatch;
  NW.acquireArmy = acquireArmy;
  NW.releaseArmy = releaseArmy;
})();
