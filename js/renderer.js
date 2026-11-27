'use strict';

window.RTSRenderer = class RTSRenderer {
  constructor(canvas, minimapCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mini = minimapCanvas;
    this.mctx = minimapCanvas.getContext('2d');
    this.terrainCanvas = document.createElement('canvas');
    this.cachedMapKey = null;
  }

  _bakeTerrain(map) {
    const { TILE_SIZE, GRID_W, GRID_H, WORLD_W, WORLD_H } = window.RTS_CONFIG;
    this.terrainCanvas.width = WORLD_W;
    this.terrainCanvas.height = WORLD_H;
    const ctx = this.terrainCanvas.getContext('2d');

    // Tactical olive-slate ground
    ctx.fillStyle = '#2c3d2f';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const tile = map.grid[y][x];
        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;

        if (tile === 0) {
          ctx.fillStyle = hash % 3 === 0 ? '#2f4132' : (hash % 3 === 1 ? '#2a3a2d' : '#2c3e30');
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(255,255,255,0.032)';
          ctx.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
          if (hash < 28) {
            ctx.fillStyle = 'rgba(18, 28, 20, 0.25)';
            ctx.beginPath();
            ctx.arc(px + (hash % 24) + 8, py + ((hash * 3) % 24) + 8, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile === 1) {
          ctx.fillStyle = hash % 2 === 0 ? '#18374d' : '#1b3d54';
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
          ctx.beginPath();
          ctx.moveTo(px + 6, py + 16);
          ctx.lineTo(px + 26, py + 16);
          ctx.stroke();
        } else if (tile === 2) {
          ctx.fillStyle = '#3d454d';
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#4e5862';
          ctx.fillRect(px + 3, py + 3, TILE_SIZE - 8, TILE_SIZE - 8);
          ctx.fillStyle = '#2b3138';
          ctx.fillRect(px + 4, py + TILE_SIZE - 5, TILE_SIZE - 4, 5);
          ctx.fillRect(px + TILE_SIZE - 5, py + 4, 5, TILE_SIZE - 4);
        } else if (tile === 3) {
          ctx.fillStyle = '#4c5560';
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = '#5c6672';
          ctx.fillRect(px + 2, py + 4, TILE_SIZE - 4, TILE_SIZE - 8);
          ctx.fillStyle = 'rgba(245, 196, 81, 0.35)';
          ctx.fillRect(px + 4, py + 2, TILE_SIZE - 8, 2);
          ctx.fillRect(px + 4, py + TILE_SIZE - 4, TILE_SIZE - 8, 2);
        }
      }
    }

    this.cachedMapKey = map.key;
  }

  render(engine, cam, uiState) {
    if (this.cachedMapKey !== engine.map.key) {
      this._bakeTerrain(engine.map);
    }

    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0f161e';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Baked terrain
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // 2. Scorch marks
    for (const s of engine.scorches) {
      ctx.fillStyle = 'rgba(12, 16, 18, 0.45)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Resource pools
    const pulse = 0.5 + 0.5 * Math.sin(engine.time * 3.2);
    for (const pool of engine.map.pools) {
      ctx.save();
      ctx.translate(pool.x, pool.y);
      ctx.fillStyle = '#1b2722';
      ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(245, 196, 81, ${0.45 + pulse * 0.35})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(0, 0, 16 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(245, 196, 81, ${0.62 + pulse * 0.2})`;
      ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.arc(-2, -2, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 4. Rally lines for selected factories/HQ
    for (const e of engine.entities) {
      if (engine.selectedIds.has(e.id) && e.rally) {
        ctx.save();
        ctx.strokeStyle = 'rgba(79, 156, 249, 0.72)';
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.rally.x, e.rally.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#4f9cf9';
        ctx.beginPath();
        ctx.arc(e.rally.x, e.rally.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Markers / splash rings
    for (const m of engine.markers) {
      const t = 1 - m.life / m.maxLife;
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = Math.max(0, m.life / m.maxLife);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius ? m.radius * (0.4 + 0.6 * t) : 8 + t * 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Buildings first, then units
    for (const e of engine.entities) {
      if (e.kind === 'building') this._drawEntity(ctx, e, engine.selectedIds.has(e.id), engine.time);
    }
    for (const e of engine.entities) {
      if (e.kind === 'unit') this._drawEntity(ctx, e, engine.selectedIds.has(e.id), engine.time);
    }

    // 7. Repair / build beams
    for (const e of engine.entities) {
      if (!e.beamTarget) continue;
      ctx.save();
      ctx.strokeStyle = e.beamTarget.color;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.beamTarget.x, e.beamTarget.y);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(e.beamTarget.x, e.beamTarget.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Projectiles
    for (const p of engine.projectiles) {
      ctx.save();
      if (p.type === 'artillery') {
        const arc = Math.sin(p.progress * Math.PI) * 34;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fb923c';
        ctx.beginPath(); ctx.arc(p.x, p.y - arc, 4.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.arc(p.x, p.y - arc, 2.2, 0, Math.PI * 2); ctx.fill();
      } else if (p.type === 'laser') {
        ctx.strokeStyle = p.team === 'player' ? '#60a5fa' : '#f87171';
        ctx.lineWidth = 2.6;
        const a = Math.atan2(p.ty - p.sy, p.tx - p.sx);
        ctx.beginPath();
        ctx.moveTo(p.x - Math.cos(a) * 12, p.y - Math.sin(a) * 12);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.type === 'heavy' ? '#fb923c' : '#fde047';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.type === 'heavy' ? 3.8 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 9. Particles
    for (const pt of engine.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 10. Placement ghost preview
    if (uiState.placeType && uiState.hoverWorld) {
      const def = window.RTS_CONFIG.DEFS[uiState.placeType];
      const check = engine.canPlace(uiState.placeType, uiState.hoverWorld.x, uiState.hoverWorld.y);
      const gx = check.ok ? check.x : uiState.hoverWorld.x;
      const gy = check.ok ? check.y : uiState.hoverWorld.y;
      ctx.save();
      if (def.range) {
        ctx.strokeStyle = check.ok ? 'rgba(71, 209, 140, 0.35)' : 'rgba(240, 101, 101, 0.3)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(gx, gy, def.range, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = check.ok ? 'rgba(71, 209, 140, 0.25)' : 'rgba(240, 101, 101, 0.28)';
      ctx.strokeStyle = check.ok ? '#47d18c' : '#f06565';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(gx, gy, def.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end world transform

    // 11. Screen-space drag selection box
    if (uiState.dragBox) {
      const b = uiState.dragBox;
      ctx.save();
      ctx.fillStyle = 'rgba(79, 156, 249, 0.14)';
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.4;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.restore();
    }

    ctx.restore();

    this._renderMinimap(engine, cam, w, h);
  }

  _drawEntity(ctx, e, selected, time) {
    const team = window.RTS_CONFIG.TEAMS[e.team];
    const def = window.RTS_CONFIG.DEFS[e.type];

    ctx.save();
    ctx.translate(e.x, e.y);

    // Selection ring + range preview for selected turrets/artillery
    if (selected) {
      if (def.range && (e.kind === 'building' || e.type === 'artillery')) {
        ctx.strokeStyle = 'rgba(79, 156, 249, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, def.range, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(2.5, 4, e.radius * 0.98, e.radius * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();

    if (!e.built) ctx.globalAlpha = 0.45 + e.progress * 0.5;

    if (e.type === 'command') {
      // Octagonal command fortress
      ctx.fillStyle = '#25313e';
      ctx.strokeStyle = team.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const r = e.radius;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();

      ctx.fillStyle = team.dark;
      ctx.fillRect(-16, -16, 32, 32);
      ctx.fillStyle = team.color;
      ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();

      // Rotating HQ cannon
      ctx.save();
      ctx.rotate(e.turretAngle);
      ctx.fillStyle = team.light;
      ctx.fillRect(0, -2.5, 22, 5);
      ctx.restore();
    } else if (e.type === 'extractor') {
      ctx.fillStyle = '#24303c';
      ctx.strokeStyle = e.level >= 2 ? '#f5c451' : team.color;
      ctx.lineWidth = e.level >= 2 ? 2.6 : 2;
      ctx.beginPath(); ctx.arc(0, 0, e.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const spin = e.built ? time * (e.level >= 2 ? 3.2 : 1.8) : 0;
      ctx.save();
      ctx.rotate(spin);
      ctx.strokeStyle = '#f5c451';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-11, 0); ctx.lineTo(11, 0);
      ctx.moveTo(0, -11); ctx.lineTo(0, 11);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = team.color;
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    } else if (e.type === 'factory') {
      ctx.fillStyle = '#273442';
      ctx.strokeStyle = team.color;
      ctx.lineWidth = 2.2;
      ctx.fillRect(-26, -22, 52, 44);
      ctx.strokeRect(-26, -22, 52, 44);
      // Production bay doors
      ctx.fillStyle = '#141c24';
      ctx.fillRect(-16, -12, 32, 24);
      ctx.fillStyle = team.dark;
      ctx.fillRect(-24, -20, 48, 7);
      ctx.fillStyle = team.light;
      ctx.fillRect(-12, -18, 24, 3);
    } else if (e.type === 'turret') {
      ctx.fillStyle = '#263340';
      ctx.strokeStyle = team.color;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, e.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.save();
      ctx.rotate(e.turretAngle);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(4, -5.5, 19, 3.2);
      ctx.fillRect(4, 2.3, 19, 3.2);
      ctx.fillStyle = team.color;
      ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (e.type === 'builder') {
      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-11, -11, 22, 4);
      ctx.fillRect(-11, 7, 22, 4);
      ctx.fillStyle = team.color;
      ctx.fillRect(-10, -8, 19, 16);
      ctx.fillStyle = '#f5c451';
      ctx.fillRect(5, -6, 6, 12);
      ctx.restore();
    } else if (e.type === 'lightTank') {
      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-12, -11, 24, 4);
      ctx.fillRect(-12, 7, 24, 4);
      ctx.fillStyle = team.dark;
      ctx.fillRect(-11, -8, 22, 16);
      ctx.fillStyle = team.color;
      ctx.fillRect(-8, -6, 16, 12);
      ctx.restore();

      ctx.save();
      ctx.rotate(e.turretAngle);
      ctx.fillStyle = team.light;
      ctx.fillRect(0, -2, 16, 4);
      ctx.fillStyle = team.color;
      ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (e.type === 'heavyTank') {
      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = '#17202b';
      ctx.fillRect(-16, -15, 32, 5);
      ctx.fillRect(-16, 10, 32, 5);
      ctx.fillStyle = team.dark;
      ctx.fillRect(-15, -11, 30, 22);
      ctx.fillStyle = team.color;
      ctx.fillRect(-11, -8, 22, 16);
      ctx.restore();

      ctx.save();
      ctx.rotate(e.turretAngle);
      ctx.fillStyle = team.light;
      ctx.fillRect(2, -5, 19, 3.2);
      ctx.fillRect(2, 1.8, 19, 3.2);
      ctx.fillStyle = team.color;
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    } else if (e.type === 'artillery') {
      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = '#17202b';
      ctx.fillRect(-14, -13, 28, 4.5);
      ctx.fillRect(-14, 8.5, 28, 4.5);
      ctx.fillStyle = team.dark;
      ctx.fillRect(-13, -9, 26, 18);
      ctx.restore();

      ctx.save();
      ctx.rotate(e.turretAngle);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-2, -3, 24, 6);
      ctx.fillStyle = team.color;
      ctx.fillRect(-9, -6.5, 12, 13);
      ctx.restore();
    }

    ctx.globalAlpha = 1;

    // Construction progress ring
    if (!e.built) {
      ctx.strokeStyle = '#f5c451';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e.progress);
      ctx.stroke();
    }

    // Production progress bar under factory/HQ
    if (e.built && e.queue.length > 0) {
      const bw = e.radius * 1.5;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(-bw / 2, e.radius + 6, bw, 4);
      ctx.fillStyle = '#60a5fa';
      ctx.fillRect(-bw / 2, e.radius + 6, bw * e.prodProgress, 4);
    }

    // Health bar (shown when damaged or selected)
    if (selected || e.hp < e.maxHp || !e.built) {
      const bw = Math.max(24, e.radius * 1.6);
      const ratio = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(-bw / 2, -e.radius - 11, bw, 4.5);
      ctx.fillStyle = ratio > 0.55 ? '#47d18c' : (ratio > 0.28 ? '#f5c451' : '#f06565');
      ctx.fillRect(-bw / 2, -e.radius - 11, bw * ratio, 4.5);
    }

    ctx.restore();
  }

  _renderMinimap(engine, cam, viewW, viewH) {
    const mctx = this.mctx;
    const mw = this.mini.width;
    const mh = this.mini.height;
    const { WORLD_W, WORLD_H } = window.RTS_CONFIG;
    const sx = mw / WORLD_W;
    const sy = mh / WORLD_H;

    mctx.clearRect(0, 0, mw, mh);
    mctx.drawImage(this.terrainCanvas, 0, 0, mw, mh);

    for (const pool of engine.map.pools) {
      mctx.fillStyle = '#f5c451';
      mctx.fillRect(pool.x * sx - 2, pool.y * sy - 2, 4, 4);
    }

    for (const e of engine.entities) {
      mctx.fillStyle = e.team === 'player' ? '#60a5fa' : '#f87171';
      const sz = e.kind === 'building' ? 5 : 3;
      mctx.fillRect(e.x * sx - sz / 2, e.y * sy - sz / 2, sz, sz);
    }

    // Camera rectangle
    const vw = (viewW / cam.zoom) * sx;
    const vh = (viewH / cam.zoom) * sy;
    const vx = cam.x * sx - vw / 2;
    const vy = cam.y * sy - vh / 2;
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.2;
    mctx.strokeRect(vx, vy, vw, vh);
  }
};
