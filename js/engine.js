'use strict';

window.RTSEngine = class RTSEngine {
  constructor(mapKey = 'bridges', difficulty = 'normal', audio = null) {
    this.audio = audio;
    this.nextId = 1;
    this.reset(mapKey, difficulty);
  }

  reset(mapKey = this.mapKey || 'bridges', difficulty = this.difficulty || 'normal') {
    const cfg = window.RTS_CONFIG;
    this.mapKey = mapKey;
    this.difficulty = difficulty;
    this.diff = cfg.DIFFICULTIES[difficulty] || cfg.DIFFICULTIES.normal;
    this.map = window.RTS_MAPS.build(mapKey);
    this.nextId = 1;
    this.time = 0;
    this.paused = false;
    this.speed = 1;
    this.winner = null;

    this.credits = { player: 620, enemy: 620 };
    this.stats = {
      playerBuilt: 0,
      playerDestroyed: 0,
      enemyBuilt: 0,
    };

    this.entities = [];
    this.projectiles = [];
    this.particles = [];
    this.scorches = [];
    this.markers = [];
    this.selectedIds = new Set();

    // Spawn starting bases + 1 builder + 1 light tank scout
    const pStart = this.map.playerStart;
    const eStart = this.map.enemyStart;

    const pCmd = this.spawn('command', 'player', pStart.x, pStart.y, true);
    pCmd.rally = { x: pStart.x + 85, y: pStart.y - 55 };
    const pBuilder = this.spawn('builder', 'player', pStart.x + 68, pStart.y - 18, true);
    this.spawn('lightTank', 'player', pStart.x + 76, pStart.y + 34, true);
    this.selectedIds.add(pBuilder.id);

    const eCmd = this.spawn('command', 'enemy', eStart.x, eStart.y, true);
    eCmd.rally = { x: eStart.x - 85, y: eStart.y + 55 };
    this.spawn('builder', 'enemy', eStart.x - 68, eStart.y + 18, true);
    this.spawn('lightTank', 'enemy', eStart.x - 76, eStart.y - 34, true);

    this.aiTimer = 0.8;
    this.aiWaveCount = 0;
  }

  spawn(type, team, x, y, built = true, poolId = null) {
    const def = window.RTS_CONFIG.DEFS[type];
    const entity = {
      id: this.nextId++,
      type,
      kind: def.kind,
      team,
      x,
      y,
      radius: def.radius,
      hp: built ? def.hp : Math.max(25, Math.round(def.hp * 0.12)),
      maxHp: def.hp,
      built,
      progress: built ? 1 : 0,
      level: 1,
      poolId,
      angle: team === 'player' ? -Math.PI / 4 : (3 * Math.PI) / 4,
      turretAngle: team === 'player' ? -Math.PI / 4 : (3 * Math.PI) / 4,
      cooldown: 0,
      path: [],
      attackMove: false,
      targetId: null,
      buildTargetId: null,
      repairTargetId: null,
      queue: [],
      prodProgress: 0,
      rally: def.produces ? { x: x + (team === 'player' ? 85 : -85), y: y + (team === 'player' ? -50 : 50) } : null,
      smokeTimer: 0,
      muzzleFlash: 0,
      beamTarget: null,
    };
    this.entities.push(entity);
    return entity;
  }

  getById(id) {
    return this.entities.find(e => e.id === id) || null;
  }

  getIncome(team) {
    let total = 0;
    const mult = team === 'enemy' ? this.diff.incomeMult : 1;
    for (const e of this.entities) {
      if (e.team !== team || !e.built) continue;
      const def = window.RTS_CONFIG.DEFS[e.type];
      if (e.type === 'extractor') {
        total += e.level >= 2 ? def.upgradeIncome : def.income;
      } else if (def.income) {
        total += def.income;
      }
    }
    return total * mult;
  }

  getUnitCount(team) {
    let n = 0;
    for (const e of this.entities) {
      if (e.team === team && e.kind === 'unit') n++;
    }
    return n;
  }

  canPlace(type, x, y) {
    const cfg = window.RTS_CONFIG;
    const def = cfg.DEFS[type];
    const tx = Math.floor(x / cfg.TILE_SIZE);
    const ty = Math.floor(y / cfg.TILE_SIZE);

    if (def.needsPool) {
      let closest = null;
      let bestDist = 56;
      for (const pool of this.map.pools) {
        const d = Math.hypot(pool.x - x, pool.y - y);
        if (d < bestDist) {
          bestDist = d;
          closest = pool;
        }
      }
      if (!closest) return { ok: false, reason: 'needPool' };
      const occupied = this.entities.some(e => e.kind === 'building' && e.poolId === closest.id);
      if (occupied) return { ok: false, reason: 'blockedSpot' };
      return { ok: true, x: closest.x, y: closest.y, poolId: closest.id };
    }

    // Check tiles around footprint
    const rTiles = def.radius > 24 ? 1 : 0;
    for (let dy = -rTiles; dy <= rTiles; dy++) {
      for (let dx = -rTiles; dx <= rTiles; dx++) {
        if (!this.map.isBuildable(tx + dx, ty + dy)) {
          return { ok: false, reason: 'blockedSpot' };
        }
      }
    }
    const snapX = (tx + 0.5) * cfg.TILE_SIZE;
    const snapY = (ty + 0.5) * cfg.TILE_SIZE;
    for (const pool of this.map.pools) {
      if (Math.hypot(pool.x - snapX, pool.y - snapY) < def.radius + 18) {
        return { ok: false, reason: 'blockedSpot' };
      }
    }
    for (const e of this.entities) {
      if (e.kind === 'building' && Math.hypot(e.x - snapX, e.y - snapY) < e.radius + def.radius + 10) {
        return { ok: false, reason: 'blockedSpot' };
      }
    }
    return { ok: true, x: snapX, y: snapY, poolId: null };
  }

  placeBuilding(team, type, x, y, builders) {
    const def = window.RTS_CONFIG.DEFS[type];
    const check = this.canPlace(type, x, y);
    if (!check.ok) return { ok: false, reason: check.reason };
    if (this.credits[team] < def.cost) return { ok: false, reason: 'noCredits' };

    this.credits[team] -= def.cost;
    const site = this.spawn(type, team, check.x, check.y, false, check.poolId);
    for (const b of builders) {
      b.buildTargetId = site.id;
      b.repairTargetId = null;
      b.targetId = null;
      b.attackMove = false;
      b.path = this.findPath(b.x, b.y, site.x, site.y);
    }
    if (team === 'player') {
      this.addMarker(check.x, check.y, '#f5c451');
      if (this.audio) this.audio.play('build');
    }
    return { ok: true, site };
  }

  queueProduction(building, unitType) {
    const def = window.RTS_CONFIG.DEFS[unitType];
    if (!building || !building.built || !def) return { ok: false, reason: 'invalid' };
    if (this.credits[building.team] < def.cost) return { ok: false, reason: 'noCredits' };
    if (building.queue.length >= 6) return { ok: false, reason: 'full' };
    this.credits[building.team] -= def.cost;
    building.queue.push(unitType);
    if (building.team === 'player' && this.audio) this.audio.play('order');
    return { ok: true };
  }

  upgradeExtractor(building) {
    const def = window.RTS_CONFIG.DEFS.extractor;
    if (!building || building.type !== 'extractor' || !building.built || building.level >= 2) return { ok: false };
    if (this.credits[building.team] < def.upgradeCost) return { ok: false, reason: 'noCredits' };
    this.credits[building.team] -= def.upgradeCost;
    building.level = 2;
    const delta = def.upgradeHp - building.maxHp;
    building.maxHp = def.upgradeHp;
    building.hp += delta;
    this.spawnBurst(building.x, building.y, '#f5c451', 12);
    if (building.team === 'player' && this.audio) this.audio.play('build');
    return { ok: true };
  }

  issueMove(units, wx, wy, attackMove = false) {
    const count = units.length;
    if (!count) return;
    const cols = Math.ceil(Math.sqrt(count));
    const spacing = 30;
    units.forEach((u, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const ox = (col - (cols - 1) / 2) * spacing;
      const oy = (row - (Math.ceil(count / cols) - 1) / 2) * spacing;
      const tx = Math.max(24, Math.min(window.RTS_CONFIG.WORLD_W - 24, wx + ox));
      const ty = Math.max(24, Math.min(window.RTS_CONFIG.WORLD_H - 24, wy + oy));
      u.targetId = null;
      u.buildTargetId = null;
      u.repairTargetId = null;
      u.attackMove = attackMove;
      u.path = this.findPath(u.x, u.y, tx, ty);
    });
    this.addMarker(wx, wy, attackMove ? '#f06565' : '#47d18c');
    if (this.audio) this.audio.play('order');
  }

  issueAttack(units, target) {
    for (const u of units) {
      if (u.type === 'builder') continue;
      u.targetId = target.id;
      u.buildTargetId = null;
      u.repairTargetId = null;
      u.attackMove = false;
      u.path = this.findPath(u.x, u.y, target.x, target.y);
    }
    this.addMarker(target.x, target.y, '#f06565');
    if (this.audio) this.audio.play('order');
  }

  issueBuildOrRepair(builders, target) {
    for (const b of builders) {
      if (!target.built) {
        b.buildTargetId = target.id;
        b.repairTargetId = null;
      } else {
        b.repairTargetId = target.id;
        b.buildTargetId = null;
      }
      b.targetId = null;
      b.attackMove = false;
      b.path = this.findPath(b.x, b.y, target.x, target.y);
    }
    this.addMarker(target.x, target.y, '#4f9cf9');
    if (this.audio) this.audio.play('order');
  }

  issueStop(units) {
    for (const u of units) {
      u.path = [];
      u.targetId = null;
      u.buildTargetId = null;
      u.repairTargetId = null;
      u.attackMove = false;
    }
  }

  addMarker(x, y, color) {
    this.markers.push({ x, y, color, life: 0.6, maxLife: 0.6 });
  }

  spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 28 + Math.random() * 110;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 2 + Math.random() * 3.5,
        color,
        life: 0.25 + Math.random() * 0.35,
        maxLife: 0.6,
      });
    }
  }

  findPath(sx, sy, gx, gy) {
    const { TILE_SIZE, GRID_W, GRID_H } = window.RTS_CONFIG;
    const clampX = v => Math.max(0, Math.min(GRID_W - 1, Math.floor(v / TILE_SIZE)));
    const clampY = v => Math.max(0, Math.min(GRID_H - 1, Math.floor(v / TILE_SIZE)));

    let startX = clampX(sx), startY = clampY(sy);
    let goalX = clampX(gx), goalY = clampY(gy);

    // If goal tile is impassable, pick nearest passable neighbor
    if (!this.map.isPassable(goalX, goalY)) {
      let best = null, bestD = 999;
      for (let r = 1; r <= 4 && !best; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = goalX + dx, ny = goalY + dy;
            if (this.map.isPassable(nx, ny)) {
              const d = dx * dx + dy * dy;
              if (d < bestD) { bestD = d; best = { x: nx, y: ny }; }
            }
          }
        }
      }
      if (!best) return [{ x: gx, y: gy }];
      goalX = best.x; goalY = best.y;
    }

    if (startX === goalX && startY === goalY) {
      return [{ x: gx, y: gy }];
    }

    const total = GRID_W * GRID_H;
    const gScore = new Float32Array(total);
    gScore.fill(1e9);
    const cameFrom = new Int32Array(total);
    cameFrom.fill(-1);
    const closed = new Uint8Array(total);

    const sIdx = startY * GRID_W + startX;
    const gIdx = goalY * GRID_W + goalX;
    gScore[sIdx] = 0;

    // Simple binary heap for fast A*
    const heapIdx = [sIdx];
    const heapF = [Math.hypot(goalX - startX, goalY - startY)];
    const push = (idx, f) => {
      heapIdx.push(idx); heapF.push(f);
      let i = heapIdx.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heapIdx[0];
      const lastI = heapIdx.pop();
      const lastF = heapF.pop();
      if (heapIdx.length > 0) {
        heapIdx[0] = lastI; heapF[0] = lastF;
        let i = 0;
        while (true) {
          let l = i * 2 + 1, r = l + 1, s = i;
          if (l < heapIdx.length && heapF[l] < heapF[s]) s = l;
          if (r < heapIdx.length && heapF[r] < heapF[s]) s = r;
          if (s === i) break;
          [heapIdx[i], heapIdx[s]] = [heapIdx[s], heapIdx[i]];
          [heapF[i], heapF[s]] = [heapF[s], heapF[i]];
          i = s;
        }
      }
      return top;
    };

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
    ];

    let found = false;
    while (heapIdx.length > 0) {
      const cur = pop();
      if (cur === gIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;

      const cx = cur % GRID_W;
      const cy = (cur / GRID_W) | 0;
      const cg = gScore[cur];

      for (let i = 0; i < 8; i++) {
        const dx = dirs[i][0], dy = dirs[i][1], cost = dirs[i][2];
        const nx = cx + dx, ny = cy + dy;
        if (!this.map.isPassable(nx, ny)) continue;
        if (dx !== 0 && dy !== 0) {
          if (!this.map.isPassable(cx + dx, cy) || !this.map.isPassable(cx, cy + dy)) continue;
        }
        const nIdx = ny * GRID_W + nx;
        if (closed[nIdx]) continue;
        const ng = cg + cost;
        if (ng < gScore[nIdx]) {
          gScore[nIdx] = ng;
          cameFrom[nIdx] = cur;
          push(nIdx, ng + Math.hypot(goalX - nx, goalY - ny));
        }
      }
    }

    if (!found) return [{ x: gx, y: gy }];
    const pts = [];
    let cur = gIdx;
    while (cur !== -1 && cur !== sIdx) {
      const cx = cur % GRID_W;
      const cy = (cur / GRID_W) | 0;
      pts.push({ x: (cx + 0.5) * TILE_SIZE, y: (cy + 0.5) * TILE_SIZE });
      cur = cameFrom[cur];
    }
    pts.reverse();
    if (pts.length > 0) {
      pts[pts.length - 1] = { x: gx, y: gy };
    }
    return pts;
  }

  step(rawDt) {
    if (this.paused || this.winner) return;
    const dt = Math.min(rawDt, 0.05) * this.speed;
    this.time += dt;

    // Economy tick
    this.credits.player += this.getIncome('player') * dt;
    this.credits.enemy += this.getIncome('enemy') * dt;

    // Update entities
    for (const e of this.entities) {
      e.beamTarget = null;
      if (e.cooldown > 0) e.cooldown = Math.max(0, e.cooldown - dt);
      if (e.muzzleFlash > 0) e.muzzleFlash = Math.max(0, e.muzzleFlash - dt);

      if (e.built && e.hp < e.maxHp * 0.45) {
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.22 + Math.random() * 0.16;
          this.particles.push({
            x: e.x + (Math.random() - 0.5) * 10,
            y: e.y + (Math.random() - 0.5) * 10,
            vx: (Math.random() - 0.5) * 12,
            vy: -14 - Math.random() * 14,
            size: 3 + Math.random() * 3,
            color: 'rgba(130, 140, 150, 0.65)',
            life: 0.7, maxLife: 0.7,
          });
        }
      }

      if (e.kind === 'building') {
        this._updateBuilding(e, dt);
      } else {
        this._updateUnit(e, dt);
      }
    }

    this._separateUnits(dt);
    this._updateProjectiles(dt);
    this._updateParticles(dt);
    this._updateAI(dt);
    this._cleanupAndCheckWin();
  }

  _updateBuilding(b, dt) {
    if (!b.built) return;
    const def = window.RTS_CONFIG.DEFS[b.type];

    // Production queue
    if (b.queue.length > 0) {
      const nextType = b.queue[0];
      const uDef = window.RTS_CONFIG.DEFS[nextType];
      const mult = b.team === 'enemy' ? this.diff.buildDelay : 1;
      b.prodProgress += dt / (uDef.buildTime * mult);
      if (b.prodProgress >= 1) {
        b.prodProgress = 0;
        b.queue.shift();
        const angle = b.rally ? Math.atan2(b.rally.y - b.y, b.rally.x - b.x) : 0;
        const sx = b.x + Math.cos(angle) * (b.radius + uDef.radius + 8);
        const sy = b.y + Math.sin(angle) * (b.radius + uDef.radius + 8);
        const unit = this.spawn(nextType, b.team, sx, sy, true);
        if (b.team === 'player') this.stats.playerBuilt++;
        else this.stats.enemyBuilt++;
        if (b.rally) {
          unit.path = this.findPath(unit.x, unit.y, b.rally.x + (Math.random() - 0.5) * 28, b.rally.y + (Math.random() - 0.5) * 28);
          unit.attackMove = true;
        }
      }
    }

    // Turret / HQ defense firing
    if (def.range) {
      const target = this._findNearestEnemy(b, def.range);
      if (target) {
        b.turretAngle = this._turnToward(b.turretAngle, Math.atan2(target.y - b.y, target.x - b.x), 5.5 * dt);
        if (b.cooldown <= 0) {
          this._fire(b, target, def);
        }
      }
    }
  }

  _updateUnit(u, dt) {
    const def = window.RTS_CONFIG.DEFS[u.type];

    // Builder behavior
    if (u.type === 'builder') {
      this._updateBuilder(u, def, dt);
      return;
    }

    // Resolve explicit target
    let target = u.targetId ? this.getById(u.targetId) : null;
    if (target && target.hp <= 0) { target = null; u.targetId = null; }

    // Auto-acquire enemy when idle or attack-moving
    if (!target) {
      const scanRange = (u.path.length === 0 || u.attackMove) ? Math.max(def.range + 90, 250) : def.range;
      const autoEnemy = this._findNearestEnemy(u, scanRange);
      if (autoEnemy) {
        if (u.path.length === 0 || u.attackMove) {
          target = autoEnemy;
        } else {
          // Moving normally: still shoot enemies inside weapon range while moving
          const dist = Math.hypot(autoEnemy.x - u.x, autoEnemy.y - u.y);
          if (dist <= def.range + autoEnemy.radius) {
            u.turretAngle = this._turnToward(u.turretAngle, Math.atan2(autoEnemy.y - u.y, autoEnemy.x - u.x), 7 * dt);
            if (u.cooldown <= 0) this._fire(u, autoEnemy, def);
          }
        }
      }
    }

    if (target) {
      const dist = Math.hypot(target.x - u.x, target.y - u.y);
      const effectiveRange = def.range + target.radius;
      const aimAngle = Math.atan2(target.y - u.y, target.x - u.x);
      u.turretAngle = this._turnToward(u.turretAngle, aimAngle, 6.5 * dt);

      if (dist <= effectiveRange) {
        if (u.cooldown <= 0 && Math.abs(this._angleDiff(u.turretAngle, aimAngle)) < 0.35) {
          this._fire(u, target, def);
        }
        // Hold position when firing at explicit target or attack-move enemy
        return;
      } else if (u.targetId || u.attackMove) {
        // Chase target
        if (u.path.length === 0) {
          u.path = this.findPath(u.x, u.y, target.x, target.y);
        }
      }
    }

    // Follow path
    if (u.path.length > 0) {
      const wp = u.path[0];
      const dx = wp.x - u.x;
      const dy = wp.y - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 10) {
        u.path.shift();
        if (u.path.length === 0) u.attackMove = false;
      } else {
        const moveAngle = Math.atan2(dy, dx);
        u.angle = this._turnToward(u.angle, moveAngle, 7.5 * dt);
        if (!target) u.turretAngle = this._turnToward(u.turretAngle, u.angle, 4.5 * dt);
        const step = Math.min(dist, def.speed * dt);
        const nx = u.x + (dx / dist) * step;
        const ny = u.y + (dy / dist) * step;
        const tx = Math.floor(nx / window.RTS_CONFIG.TILE_SIZE);
        const ty = Math.floor(ny / window.RTS_CONFIG.TILE_SIZE);
        if (this.map.isPassable(tx, ty)) {
          u.x = nx; u.y = ny;
        } else {
          u.path.shift();
        }
      }
    }
  }

  _updateBuilder(u, def, dt) {
    // 1. Active construction site
    let site = u.buildTargetId ? this.getById(u.buildTargetId) : null;
    if (site && (site.hp <= 0 || site.built)) {
      u.buildTargetId = null;
      site = null;
    }

    // 2. Auto-pick nearby unfinished site if idle
    if (!site && u.path.length === 0 && !u.repairTargetId) {
      site = this.entities.find(e => e.team === u.team && e.kind === 'building' && !e.built && Math.hypot(e.x - u.x, e.y - u.y) < 260) || null;
      if (site) u.buildTargetId = site.id;
    }

    if (site) {
      const dist = Math.hypot(site.x - u.x, site.y - u.y);
      const reach = def.repairRange + site.radius;
      if (dist <= reach) {
        u.path = [];
        u.angle = this._turnToward(u.angle, Math.atan2(site.y - u.y, site.x - u.x), 7 * dt);
        u.turretAngle = u.angle;
        const bDef = window.RTS_CONFIG.DEFS[site.type];
        const prev = site.progress;
        site.progress = Math.min(1, site.progress + dt / bDef.buildTime);
        site.hp = Math.min(site.maxHp, site.hp + (site.progress - prev) * site.maxHp);
        u.beamTarget = { x: site.x, y: site.y, color: '#f5c451' };
        if (site.progress >= 1) {
          site.built = true;
          site.hp = site.maxHp;
          u.buildTargetId = null;
          this.spawnBurst(site.x, site.y, '#47d18c', 12);
          if (u.team === 'player' && this.audio) this.audio.play('build');
        }
        return;
      } else if (u.path.length === 0) {
        u.path = this.findPath(u.x, u.y, site.x, site.y);
      }
    }

    // 3. Repair damaged friendly
    let rep = u.repairTargetId ? this.getById(u.repairTargetId) : null;
    if (rep && (rep.hp <= 0 || rep.hp >= rep.maxHp)) {
      u.repairTargetId = null;
      rep = null;
    }
    if (!rep && !site && u.path.length === 0) {
      rep = this.entities.find(e => e.id !== u.id && e.team === u.team && e.built && e.hp < e.maxHp && Math.hypot(e.x - u.x, e.y - u.y) < def.repairRange + e.radius + 35) || null;
    }
    if (rep) {
      const dist = Math.hypot(rep.x - u.x, rep.y - u.y);
      if (dist <= def.repairRange + rep.radius) {
        u.path = [];
        u.angle = this._turnToward(u.angle, Math.atan2(rep.y - u.y, rep.x - u.x), 7 * dt);
        u.turretAngle = u.angle;
        rep.hp = Math.min(rep.maxHp, rep.hp + def.repairRate * dt);
        u.beamTarget = { x: rep.x, y: rep.y, color: '#38bdf8' };
        return;
      } else if (u.path.length === 0 && u.repairTargetId) {
        u.path = this.findPath(u.x, u.y, rep.x, rep.y);
      }
    }

    // Follow path
    if (u.path.length > 0) {
      const wp = u.path[0];
      const dx = wp.x - u.x;
      const dy = wp.y - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 10) {
        u.path.shift();
      } else {
        const moveAngle = Math.atan2(dy, dx);
        u.angle = this._turnToward(u.angle, moveAngle, 7.5 * dt);
        u.turretAngle = u.angle;
        const step = Math.min(dist, def.speed * dt);
        const nx = u.x + (dx / dist) * step;
        const ny = u.y + (dy / dist) * step;
        if (this.map.isPassable(Math.floor(nx / window.RTS_CONFIG.TILE_SIZE), Math.floor(ny / window.RTS_CONFIG.TILE_SIZE))) {
          u.x = nx; u.y = ny;
        } else {
          u.path.shift();
        }
      }
    }
  }

  _separateUnits(dt) {
    const units = this.entities.filter(e => e.kind === 'unit');
    const { TILE_SIZE, WORLD_W, WORLD_H } = window.RTS_CONFIG;
    for (let i = 0; i < units.length; i++) {
      const a = units[i];
      for (let j = i + 1; j < units.length; j++) {
        const b = units[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const minDist = a.radius + b.radius + 3;
        if (d < minDist) {
          const push = (minDist - d) * 3.5 * dt;
          const px = (dx / d) * push;
          const py = (dy / d) * push;
          if (this.map.isPassable(Math.floor((a.x - px) / TILE_SIZE), Math.floor((a.y - py) / TILE_SIZE))) {
            a.x = Math.max(16, Math.min(WORLD_W - 16, a.x - px));
            a.y = Math.max(16, Math.min(WORLD_H - 16, a.y - py));
          }
          if (this.map.isPassable(Math.floor((b.x + px) / TILE_SIZE), Math.floor((b.y + py) / TILE_SIZE))) {
            b.x = Math.max(16, Math.min(WORLD_W - 16, b.x + px));
            b.y = Math.max(16, Math.min(WORLD_H - 16, b.y + py));
          }
        }
      }
      // Keep out of buildings
      for (const bld of this.entities) {
        if (bld.kind !== 'building') continue;
        const dx = a.x - bld.x;
        const dy = a.y - bld.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const minDist = a.radius + bld.radius + 2;
        if (d < minDist) {
          const push = minDist - d;
          a.x = Math.max(16, Math.min(WORLD_W - 16, a.x + (dx / d) * push));
          a.y = Math.max(16, Math.min(WORLD_H - 16, a.y + (dy / d) * push));
        }
      }
    }
  }

  _fire(shooter, target, def) {
    shooter.cooldown = def.fireRate;
    shooter.muzzleFlash = 0.09;
    const muzzleDist = shooter.radius + 7;
    const sx = shooter.x + Math.cos(shooter.turretAngle) * muzzleDist;
    const sy = shooter.y + Math.sin(shooter.turretAngle) * muzzleDist;
    const totalDist = Math.max(10, Math.hypot(target.x - sx, target.y - sy));

    this.projectiles.push({
      team: shooter.team,
      type: def.projType || 'shell',
      x: sx, y: sy,
      sx, sy,
      tx: target.x + (def.projType === 'artillery' ? (Math.random() - 0.5) * 20 : 0),
      ty: target.y + (def.projType === 'artillery' ? (Math.random() - 0.5) * 20 : 0),
      targetId: def.projType === 'artillery' ? null : target.id,
      speed: def.projSpeed || 450,
      damage: def.damage,
      splash: def.splash || 0,
      progress: 0,
      totalDist,
    });

    if (this.audio && (shooter.team === 'player' || totalDist < 360)) {
      this.audio.play(def.projType === 'artillery' || def.projType === 'heavy' ? 'heavy' : 'shoot');
    }
  }

  _updateProjectiles(dt) {
    const alive = [];
    for (const p of this.projectiles) {
      if (p.targetId) {
        const tgt = this.getById(p.targetId);
        if (tgt && tgt.hp > 0) { p.tx = tgt.x; p.ty = tgt.y; }
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;
      p.progress = Math.min(1, p.progress + step / Math.max(1, p.totalDist));

      if (dist <= step + 5) {
        this._impactProjectile(p);
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
        alive.push(p);
      }
    }
    this.projectiles = alive;
  }

  _impactProjectile(p) {
    if (p.splash > 0) {
      for (const e of this.entities) {
        if (e.team === p.team) continue;
        const d = Math.hypot(e.x - p.tx, e.y - p.ty);
        if (d <= p.splash + e.radius) {
          const falloff = Math.max(0.35, 1 - d / (p.splash + e.radius + 10));
          e.hp -= p.damage * falloff;
        }
      }
      this.spawnBurst(p.tx, p.ty, '#fb923c', 16);
      this.markers.push({ x: p.tx, y: p.ty, color: '#fb923c', life: 0.35, maxLife: 0.35, radius: p.splash });
      if (this.audio) this.audio.play('explode');
    } else {
      const hit = p.targetId ? this.getById(p.targetId) : null;
      if (hit && hit.hp > 0) {
        hit.hp -= p.damage;
      }
      this.spawnBurst(p.tx, p.ty, p.type === 'laser' ? '#60a5fa' : '#facc15', 5);
    }
  }

  _updateParticles(dt) {
    this.particles = this.particles.filter(pt => {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt;
      return pt.life > 0;
    });
    this.markers = this.markers.filter(m => {
      m.life -= dt;
      return m.life > 0;
    });
  }

  _cleanupAndCheckWin() {
    const survivors = [];
    for (const e of this.entities) {
      if (e.hp <= 0) {
        this.selectedIds.delete(e.id);
        this.spawnBurst(e.x, e.y, '#f97316', e.kind === 'building' ? 28 : 14);
        this.scorches.push({ x: e.x, y: e.y, r: e.radius * 0.95 });
        if (this.scorches.length > 48) this.scorches.shift();
        if (e.team === 'enemy') this.stats.playerDestroyed++;
        if (this.audio) this.audio.play('explode');
      } else {
        survivors.push(e);
      }
    }
    this.entities = survivors;

    const pCmd = this.entities.some(e => e.team === 'player' && e.type === 'command');
    const eCmd = this.entities.some(e => e.team === 'enemy' && e.type === 'command');
    if (!eCmd) this.winner = 'player';
    else if (!pCmd) this.winner = 'enemy';
  }

  _findNearestEnemy(from, range) {
    let best = null;
    let bestD = Infinity;
    for (const e of this.entities) {
      if (e.team === from.team || e.hp <= 0) continue;
      const d = Math.hypot(e.x - from.x, e.y - from.y);
      if (d <= range + e.radius && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  _updateAI(dt) {
    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;
    this.aiTimer = this.diff.thinkInterval;

    const cmd = this.entities.find(e => e.team === 'enemy' && e.type === 'command');
    if (!cmd) return;
    const pCmd = this.entities.find(e => e.team === 'player' && e.type === 'command');
    if (!pCmd) return;

    const builders = this.entities.filter(e => e.team === 'enemy' && e.type === 'builder');
    const extractors = this.entities.filter(e => e.team === 'enemy' && e.type === 'extractor');
    const factories = this.entities.filter(e => e.team === 'enemy' && e.type === 'factory');
    const turrets = this.entities.filter(e => e.team === 'enemy' && e.type === 'turret');
    const combat = this.entities.filter(e => e.team === 'enemy' && e.kind === 'unit' && e.type !== 'builder');

    // Keep at least 1-2 builders
    if (builders.length < 2 && cmd.queue.length === 0 && this.credits.enemy >= 150) {
      this.queueProduction(cmd, 'builder');
    }

    const idleBuilders = builders.filter(b => !b.buildTargetId && b.path.length === 0);

    // 1. Expand extractors to nearest free pools (up to 4)
    if (idleBuilders.length > 0 && extractors.length < 4 && this.credits.enemy >= 200) {
      const freePools = this.map.pools
        .filter(p => !this.entities.some(e => e.kind === 'building' && e.poolId === p.id))
        .sort((a, b) => Math.hypot(a.x - cmd.x, a.y - cmd.y) - Math.hypot(b.x - cmd.x, b.y - cmd.y));
      if (freePools.length > 0 && Math.hypot(freePools[0].x - cmd.x, freePools[0].y - cmd.y) < 780) {
        this.placeBuilding('enemy', 'extractor', freePools[0].x, freePools[0].y, [idleBuilders[0]]);
        return;
      }
    }

    // 2. Build 1-2 Land Factories near HQ
    const maxFac = this.difficulty === 'easy' ? 1 : 2;
    if (idleBuilders.length > 0 && factories.length < maxFac && extractors.length >= 1 && this.credits.enemy >= 340) {
      const spot = this._findBuildSpotNear(cmd.x, cmd.y, 'factory', pCmd.x, pCmd.y);
      if (spot) {
        const res = this.placeBuilding('enemy', 'factory', spot.x, spot.y, [idleBuilders[0]]);
        if (res.ok) res.site.rally = { x: cmd.x + (pCmd.x - cmd.x) * 0.16, y: cmd.y + (pCmd.y - cmd.y) * 0.16 };
        return;
      }
    }

    // 3. Build 1-2 Defense Turrets facing the player
    const maxTurrets = this.difficulty === 'hard' ? 3 : 2;
    if (idleBuilders.length > 0 && factories.length >= 1 && turrets.length < maxTurrets && this.credits.enemy >= 220) {
      const towardX = cmd.x + (pCmd.x - cmd.x) * 0.14;
      const towardY = cmd.y + (pCmd.y - cmd.y) * 0.14;
      const spot = this._findBuildSpotNear(towardX, towardY, 'turret', pCmd.x, pCmd.y);
      if (spot) {
        this.placeBuilding('enemy', 'turret', spot.x, spot.y, [idleBuilders[0]]);
        return;
      }
    }

    // 4. Upgrade extractors when economy allows
    const upgradable = extractors.find(ex => ex.built && ex.level < 2);
    if (upgradable && factories.length >= 1 && this.credits.enemy >= 420) {
      this.upgradeExtractor(upgradable);
    }

    // 5. Produce balanced army
    for (const fac of factories) {
      if (!fac.built || fac.queue.length >= 2) continue;
      const r = Math.random();
      let pick = 'lightTank';
      if (this.credits.enemy >= 360 && r > 0.72) pick = 'artillery';
      else if (this.credits.enemy >= 320 && r > 0.32) pick = 'heavyTank';
      if (this.credits.enemy >= window.RTS_CONFIG.DEFS[pick].cost) {
        this.queueProduction(fac, pick);
      }
    }

    // 6. Defend base if player units approach
    const threat = this.entities.find(e => e.team === 'player' && Math.hypot(e.x - cmd.x, e.y - cmd.y) < 380);
    if (threat && combat.length > 0) {
      for (const u of combat) {
        if (!u.targetId) {
          u.attackMove = true;
          u.path = this.findPath(u.x, u.y, threat.x, threat.y);
        }
      }
      return;
    }

    // 7. Launch attack waves
    const idleCombat = combat.filter(u => u.path.length === 0 && !u.targetId);
    const waveNeed = Math.min(12, this.diff.waveSize + Math.floor(this.aiWaveCount * 0.8));
    if (idleCombat.length >= waveNeed) {
      this.aiWaveCount++;
      const playerTargets = this.entities.filter(e => e.team === 'player' && e.kind === 'building');
      const goal = playerTargets.length > 0
        ? playerTargets[Math.floor(Math.random() * playerTargets.length)]
        : pCmd;
      for (const u of idleCombat) {
        u.attackMove = true;
        u.path = this.findPath(u.x, u.y, goal.x, goal.y);
      }
    }
  }

  _findBuildSpotNear(cx, cy, type, biasX, biasY) {
    const baseAngle = Math.atan2(biasY - cy, biasX - cx);
    for (let dist = 95; dist <= 240; dist += 38) {
      for (let k = 0; k < 10; k++) {
        const a = baseAngle + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.45;
        const x = cx + Math.cos(a) * dist;
        const y = cy + Math.sin(a) * dist;
        const res = this.canPlace(type, x, y);
        if (res.ok) return res;
      }
    }
    return null;
  }

  _angleDiff(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  _turnToward(cur, target, maxStep) {
    const diff = this._angleDiff(cur, target);
    if (Math.abs(diff) <= maxStep) return target;
    return cur + Math.sign(diff) * maxStep;
  }
};
