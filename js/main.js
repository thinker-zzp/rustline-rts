'use strict';

(() => {
  const cfg = window.RTS_CONFIG;
  const canvas = document.getElementById('game-canvas');
  const minimap = document.getElementById('minimap-canvas');

  const audio = new window.RTSAudio();
  const engine = new window.RTSEngine('bridges', 'normal', audio);
  const renderer = new window.RTSRenderer(canvas, minimap);

  let lang = 'zh';
  const t = (key, vars = {}) => {
    let s = (cfg.I18N[lang] && cfg.I18N[lang][key]) || key;
    for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
    return s;
  };
  const defName = type => (lang === 'zh' ? cfg.DEFS[type].nameZh : cfg.DEFS[type].nameEn);
  const defDesc = type => (lang === 'zh' ? cfg.DEFS[type].descZh : cfg.DEFS[type].descEn);

  const cam = {
    x: engine.map.playerStart.x + 140,
    y: engine.map.playerStart.y - 100,
    zoom: 1.0,
  };

  const ui = {
    placeType: null,
    attackMoveMode: false,
    hoverWorld: null,
    dragStart: null,
    dragBox: null,
    panning: false,
    panLast: null,
    minimapDragging: false,
    lastClickTime: 0,
    lastClickId: null,
  };

  const keys = new Set();
  let toastTimer = null;

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  function updateModeBanner() {
    const banner = document.getElementById('mode-banner');
    if (ui.placeType) {
      banner.textContent = t('placeMode', { name: defName(ui.placeType) });
      banner.classList.remove('hidden');
    } else if (ui.attackMoveMode) {
      banner.textContent = t('attackMoveMode');
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function cancelModes() {
    ui.placeType = null;
    ui.attackMoveMode = false;
    updateModeBanner();
  }

  function screenToWorld(sx, sy) {
    const rect = canvas.getBoundingClientRect();
    const cx = sx - rect.left - rect.width / 2;
    const cy = sy - rect.top - rect.height / 2;
    return {
      x: cam.x + cx / cam.zoom,
      y: cam.y + cy / cam.zoom,
    };
  }

  function clampCam() {
    cam.zoom = Math.max(0.62, Math.min(1.55, cam.zoom));
    const halfW = (canvas.clientWidth || 1280) / (2 * cam.zoom);
    const halfH = (canvas.clientHeight || 720) / (2 * cam.zoom);
    if (halfW * 2 >= cfg.WORLD_W) cam.x = cfg.WORLD_W / 2;
    else cam.x = Math.max(halfW, Math.min(cfg.WORLD_W - halfW, cam.x));
    if (halfH * 2 >= cfg.WORLD_H) cam.y = cfg.WORLD_H / 2;
    else cam.y = Math.max(halfH, Math.min(cfg.WORLD_H - halfH, cam.y));
  }

  function getSelected() {
    return engine.entities.filter(e => e.team === 'player' && engine.selectedIds.has(e.id));
  }

  function entityAt(wx, wy, teamFilter = null) {
    let best = null, bestD = Infinity;
    for (const e of engine.entities) {
      if (teamFilter && e.team !== teamFilter) continue;
      const d = Math.hypot(e.x - wx, e.y - wy);
      if (d <= e.radius + 8 && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // Canvas pointer events
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('mousedown', e => {
    const world = screenToWorld(e.clientX, e.clientY);

    if (e.button === 1) {
      ui.panning = true;
      ui.panLast = { x: e.clientX, y: e.clientY };
      return;
    }

    if (e.button === 2) {
      if (ui.placeType || ui.attackMoveMode) {
        cancelModes();
        return;
      }
      handleRightClick(world);
      return;
    }

    if (e.button === 0) {
      if (ui.placeType) {
        const builders = getSelected().filter(u => u.type === 'builder');
        if (builders.length === 0) { cancelModes(); return; }
        const res = engine.placeBuilding('player', ui.placeType, world.x, world.y, builders);
        if (!res.ok) {
          showToast(t(res.reason || 'blockedSpot'));
          audio.play('error');
        } else if (!e.shiftKey) {
          cancelModes();
        }
        refreshSelectionPanel();
        return;
      }
      if (ui.attackMoveMode) {
        const units = getSelected().filter(u => u.kind === 'unit');
        engine.issueMove(units, world.x, world.y, true);
        cancelModes();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      ui.dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top, wx: world.x, wy: world.y, shift: e.shiftKey };
      ui.dragBox = null;
    }
  });

  window.addEventListener('mousemove', e => {
    ui.hoverWorld = screenToWorld(e.clientX, e.clientY);

    if (ui.panning && ui.panLast) {
      cam.x -= (e.clientX - ui.panLast.x) / cam.zoom;
      cam.y -= (e.clientY - ui.panLast.y) / cam.zoom;
      ui.panLast = { x: e.clientX, y: e.clientY };
      clampCam();
      return;
    }

    if (ui.dragStart) {
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const dx = cx - ui.dragStart.x;
      const dy = cy - ui.dragStart.y;
      if (Math.hypot(dx, dy) > 6) {
        ui.dragBox = {
          x: Math.min(ui.dragStart.x, cx),
          y: Math.min(ui.dragStart.y, cy),
          w: Math.abs(dx),
          h: Math.abs(dy),
        };
      }
    }
  });

  window.addEventListener('mouseup', e => {
    if (e.button === 1) { ui.panning = false; return; }
    if (ui.minimapDragging) { ui.minimapDragging = false; return; }
    if (!ui.dragStart || e.button !== 0) return;

    const start = ui.dragStart;
    const box = ui.dragBox;
    ui.dragStart = null;
    ui.dragBox = null;

    if (box) {
      const rect = canvas.getBoundingClientRect();
      const tl = screenToWorld(rect.left + box.x, rect.top + box.y);
      const br = screenToWorld(rect.left + box.x + box.w, rect.top + box.y + box.h);
      if (!start.shift) engine.selectedIds.clear();
      const picked = engine.entities.filter(ent =>
        ent.team === 'player' && ent.kind === 'unit' &&
        ent.x >= tl.x && ent.x <= br.x && ent.y >= tl.y && ent.y <= br.y
      );
      for (const u of picked) engine.selectedIds.add(u.id);
    } else {
      const clicked = entityAt(start.wx, start.wy, 'player');
      const now = performance.now();
      if (clicked && clicked.kind === 'unit' && ui.lastClickId === clicked.id && now - ui.lastClickTime < 340) {
        // Double click: select all same-type units
        engine.selectedIds.clear();
        for (const ent of engine.entities) {
          if (ent.team === 'player' && ent.type === clicked.type) engine.selectedIds.add(ent.id);
        }
      } else {
        if (!start.shift) engine.selectedIds.clear();
        if (clicked) engine.selectedIds.add(clicked.id);
      }
      ui.lastClickId = clicked ? clicked.id : null;
      ui.lastClickTime = now;
    }
    refreshSelectionPanel();
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    cam.zoom *= factor;
    clampCam();
  }, { passive: false });

  function handleRightClick(world) {
    const sel = getSelected();
    if (sel.length === 0) return;

    // If only production buildings selected, set rally point
    const units = sel.filter(e => e.kind === 'unit');
    if (units.length === 0) {
      let setAny = false;
      for (const b of sel) {
        if (b.rally) { b.rally = { x: world.x, y: world.y }; setAny = true; }
      }
      if (setAny) {
        engine.addMarker(world.x, world.y, '#4f9cf9');
        audio.play('order');
      }
      return;
    }

    const builders = units.filter(u => u.type === 'builder');
    const enemyTarget = entityAt(world.x, world.y, 'enemy');
    if (enemyTarget) {
      engine.issueAttack(units, enemyTarget);
      return;
    }

    // Right-click friendly damaged/unfinished structure with builder -> build/repair
    const friendlyTarget = entityAt(world.x, world.y, 'player');
    if (friendlyTarget && builders.length > 0 && (!friendlyTarget.built || friendlyTarget.hp < friendlyTarget.maxHp)) {
      engine.issueBuildOrRepair(builders, friendlyTarget);
      return;
    }

    // Right-click empty resource pool with builder -> auto-build Extractor!
    if (builders.length > 0) {
      const check = engine.canPlace('extractor', world.x, world.y);
      if (check.ok) {
        const res = engine.placeBuilding('player', 'extractor', check.x, check.y, builders);
        if (!res.ok) { showToast(t(res.reason)); audio.play('error'); }
        return;
      }
    }

    engine.issueMove(units, world.x, world.y, false);
  }

  // Minimap click & drag
  function panFromMinimap(e) {
    const rect = minimap.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    cam.x = rx * cfg.WORLD_W;
    cam.y = ry * cfg.WORLD_H;
    clampCam();
  }
  minimap.addEventListener('mousedown', e => { ui.minimapDragging = true; panFromMinimap(e); });
  window.addEventListener('mousemove', e => { if (ui.minimapDragging) panFromMinimap(e); });

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === 'escape') { cancelModes(); return; }
    if (k === ' ') { e.preventDefault(); togglePause(); return; }
    if (k === 'q') {
      if (getSelected().some(u => u.kind === 'unit')) {
        ui.placeType = null;
        ui.attackMoveMode = true;
        updateModeBanner();
      }
      return;
    }
    if (k === 'e') {
      const units = getSelected().filter(u => u.kind === 'unit');
      if (units.length) { engine.issueStop(units); cancelModes(); }
      return;
    }
    if (['1', '2', '3', '4'].includes(k)) {
      const idx = Number(k) - 1;
      const btns = document.querySelectorAll('#command-grid .cmd-btn');
      if (btns[idx] && !btns[idx].disabled) btns[idx].click();
    }
  });
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

  // Top HUD controls
  document.getElementById('map-select').addEventListener('change', e => restartGame(e.target.value, engine.difficulty));
  document.getElementById('diff-select').addEventListener('change', e => restartGame(engine.mapKey, e.target.value));
  document.getElementById('btn-restart').addEventListener('click', () => restartGame(engine.mapKey, engine.difficulty));
  document.getElementById('overlay-restart').addEventListener('click', () => restartGame(engine.mapKey, engine.difficulty));

  document.getElementById('btn-speed').addEventListener('click', () => {
    engine.speed = engine.speed === 1 ? 2 : 1;
    document.getElementById('btn-speed').textContent = `${engine.speed}×`;
    document.getElementById('btn-speed').classList.toggle('active', engine.speed > 1);
  });

  function togglePause() {
    engine.paused = !engine.paused;
    const btn = document.getElementById('btn-pause');
    btn.textContent = t(engine.paused ? 'resume' : 'pause');
    btn.classList.toggle('active', engine.paused);
  }
  document.getElementById('btn-pause').addEventListener('click', togglePause);

  document.getElementById('btn-sound').addEventListener('click', () => {
    audio.enabled = !audio.enabled;
    document.getElementById('btn-sound').textContent = t(audio.enabled ? 'soundOn' : 'soundOff');
  });

  document.getElementById('btn-lang').addEventListener('click', () => {
    lang = lang === 'zh' ? 'en' : 'zh';
    applyLanguage();
  });

  function applyLanguage() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.getElementById('btn-lang').textContent = lang === 'zh' ? 'EN' : '中文';
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.dataset.i18n);
    });
    document.getElementById('btn-pause').textContent = t(engine.paused ? 'resume' : 'pause');
    document.getElementById('btn-sound').textContent = t(audio.enabled ? 'soundOn' : 'soundOff');
    updateModeBanner();
    refreshSelectionPanel();
  }

  function restartGame(mapKey, diff) {
    cancelModes();
    engine.reset(mapKey, diff);
    cam.x = engine.map.playerStart.x + 140;
    cam.y = engine.map.playerStart.y - 100;
    cam.zoom = 1.0;
    clampCam();
    document.getElementById('overlay').classList.add('hidden');
    refreshSelectionPanel();
  }

  let lastSelSignature = '';

  function refreshSelectionPanel() {
    const sel = getSelected();
    const header = document.getElementById('selection-header');
    const body = document.getElementById('selection-body');
    const cmdGrid = document.getElementById('command-grid');
    const cmdSub = document.getElementById('command-sub');

    if (sel.length === 0) {
      header.textContent = t('noSelection');
      body.innerHTML = `<p class="hint-text">${t('controlsHint')}</p>`;
      cmdGrid.innerHTML = '';
      cmdSub.textContent = '';
      return;
    }

    if (sel.length === 1) {
      const e = sel[0];
      const def = cfg.DEFS[e.type];
      const ratio = Math.max(0, e.hp / e.maxHp);
      const hpCls = ratio > 0.55 ? '' : (ratio > 0.28 ? 'mid' : 'low');
      header.textContent = defName(e.type) + (e.type === 'extractor' && e.level >= 2 ? ' Mk.II' : '');
      const stats = [
        `<span>${t('hp')}: <strong>${Math.ceil(e.hp)}/${e.maxHp}</strong></span>`,
      ];
      if (def.damage) stats.push(`<span>${t('dmg')}: <strong>${def.damage}</strong></span>`);
      if (def.range) stats.push(`<span>${t('rng')}: <strong>${def.range}</strong></span>`);
      if (e.type === 'extractor' && e.built) {
        stats.push(`<span>${t('inc')}: <strong>+$${e.level >= 2 ? def.upgradeIncome : def.income}/s</strong></span>`);
      } else if (def.income) {
        stats.push(`<span>${t('inc')}: <strong>+$${def.income}/s</strong></span>`);
      }
      if (!e.built) {
        stats.push(`<span>${t('buildingProg')}: <strong>${Math.round(e.progress * 100)}%</strong></span>`);
      }
      body.innerHTML = `
        <div class="sel-single">
          <div class="hp-bar"><div class="hp-fill ${hpCls}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>
          <div class="sel-stats">${stats.join('')}</div>
          <p class="hint-text">${defDesc(e.type)}</p>
        </div>`;
    } else {
      header.textContent = t('selectedCount', { n: sel.length });
      const counts = {};
      for (const e of sel) counts[e.type] = (counts[e.type] || 0) + 1;
      body.innerHTML = `<div class="sel-multi">${Object.entries(counts).map(([type, count]) =>
        `<div class="sel-chip" data-filter-type="${type}"><span>${defName(type)}</span><span class="count">×${count}</span></div>`
      ).join('')}</div>`;
      body.querySelectorAll('.sel-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const keep = chip.dataset.filterType;
          engine.selectedIds = new Set(sel.filter(e => e.type === keep).map(e => e.id));
          refreshSelectionPanel();
        });
      });
    }

    // Build command buttons
    cmdGrid.innerHTML = '';
    cmdSub.textContent = '';

    const hasBuilders = sel.some(e => e.type === 'builder');
    const single = sel.length === 1 ? sel[0] : null;
    const buttons = [];

    if (single && single.kind === 'building' && single.built) {
      const def = cfg.DEFS[single.type];
      if (def.produces) {
        cmdSub.textContent = t('rallyHint');
        def.produces.forEach((uType, idx) => {
          const uDef = cfg.DEFS[uType];
          const qCount = single.queue.filter(q => q === uType).length;
          buttons.push({
            key: String(idx + 1),
            name: defName(uType),
            cost: `$${uDef.cost}`,
            desc: defDesc(uType),
            queue: qCount,
            disabled: engine.credits.player < uDef.cost || single.queue.length >= 6,
            onClick: () => {
              const res = engine.queueProduction(single, uType);
              if (!res.ok) { showToast(t('noCredits')); audio.play('error'); }
              refreshSelectionPanel();
            },
          });
        });
      } else if (single.type === 'extractor') {
        const maxed = single.level >= 2;
        buttons.push({
          key: '1',
          name: maxed ? t('upgraded') : t('upgrade'),
          cost: maxed ? '' : `$${def.upgradeCost}`,
          desc: t('upgradeDesc'),
          disabled: maxed || engine.credits.player < def.upgradeCost,
          onClick: () => {
            const res = engine.upgradeExtractor(single);
            if (!res.ok) { showToast(t('noCredits')); audio.play('error'); }
            refreshSelectionPanel();
          },
        });
      }
    } else if (hasBuilders) {
      cfg.DEFS.builder.builds.forEach((bType, idx) => {
        const bDef = cfg.DEFS[bType];
        buttons.push({
          key: String(idx + 1),
          name: defName(bType),
          cost: `$${bDef.cost}`,
          desc: defDesc(bType),
          active: ui.placeType === bType,
          disabled: engine.credits.player < bDef.cost,
          onClick: () => {
            ui.attackMoveMode = false;
            ui.placeType = ui.placeType === bType ? null : bType;
            updateModeBanner();
            refreshSelectionPanel();
          },
        });
      });
    } else if (sel.some(e => e.kind === 'unit')) {
      buttons.push({
        key: 'Q',
        name: t('attackMove'),
        cost: '',
        desc: t('attackMoveDesc'),
        active: ui.attackMoveMode,
        onClick: () => {
          ui.attackMoveMode = !ui.attackMoveMode;
          updateModeBanner();
          refreshSelectionPanel();
        },
      });
      buttons.push({
        key: 'E',
        name: t('stop'),
        cost: '',
        desc: t('stopDesc'),
        onClick: () => {
          engine.issueStop(sel.filter(e => e.kind === 'unit'));
          cancelModes();
        },
      });
    }

    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-btn' + (b.active ? ' active' : '');
      btn.disabled = !!b.disabled;
      btn.innerHTML = `
        <span class="cmd-key">${b.key}</span>
        <span class="cmd-name">${b.name}</span>
        <span class="cmd-desc">${b.desc || ''}</span>
        <span class="cmd-meta">
          <span class="cmd-cost">${b.cost || ''}</span>
          ${b.queue ? `<span class="cmd-queue">${b.queue}</span>` : ''}
        </span>`;
      btn.addEventListener('click', b.onClick);
      cmdGrid.appendChild(btn);
    }
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function showGameOver() {
    const overlay = document.getElementById('overlay');
    if (!overlay.classList.contains('hidden')) return;
    const win = engine.winner === 'player';
    document.getElementById('overlay-kicker').textContent = t(win ? 'victoryKicker' : 'defeatKicker');
    document.getElementById('overlay-title').textContent = t(win ? 'victoryTitle' : 'defeatTitle');
    document.getElementById('overlay-desc').textContent = t(win ? 'victoryDesc' : 'defeatDesc');
    document.getElementById('overlay-stats').innerHTML = `
      <div><span>${t('statTime')}</span><strong>${formatTime(engine.time)}</strong></div>
      <div><span>${t('statBuilt')}</span><strong>${engine.stats.playerBuilt}</strong></div>
      <div><span>${t('statDestroyed')}</span><strong>${engine.stats.playerDestroyed}</strong></div>`;
    overlay.classList.remove('hidden');
  }

  let lastFrame = performance.now();
  let hudAccum = 0;

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    // Camera keyboard pan
    const panSpeed = 520 / cam.zoom;
    if (keys.has('w') || keys.has('arrowup')) cam.y -= panSpeed * dt;
    if (keys.has('s') || keys.has('arrowdown')) cam.y += panSpeed * dt;
    if (keys.has('a') || keys.has('arrowleft')) cam.x -= panSpeed * dt;
    if (keys.has('d') || keys.has('arrowright')) cam.x += panSpeed * dt;
    clampCam();

    engine.step(dt);
    renderer.render(engine, cam, ui);

    hudAccum += dt;
    if (hudAccum >= 0.14) {
      hudAccum = 0;
      document.getElementById('res-credits').textContent = `$${Math.floor(engine.credits.player)}`;
      document.getElementById('res-income').textContent = `+$${Math.round(engine.getIncome('player'))}/s`;
      document.getElementById('res-units').textContent = String(engine.getUnitCount('player'));
      document.getElementById('res-time').textContent = formatTime(engine.time);

      const sel = getSelected();
      const sig = sel.map(e => `${e.id}:${Math.round(e.hp)}:${e.built}:${e.level}:${e.queue.length}`).join('|')
        + `|${Math.floor(engine.credits.player / 20)}|${ui.placeType}|${ui.attackMoveMode}`;
      if (sig !== lastSelSignature) {
        lastSelSignature = sig;
        refreshSelectionPanel();
      }

      if (engine.winner) showGameOver();
    }

    requestAnimationFrame(loop);
  }

  function syncTopHud() {
    document.getElementById('res-credits').textContent = `$${Math.floor(engine.credits.player)}`;
    document.getElementById('res-income').textContent = `+$${Math.round(engine.getIncome('player'))}/s`;
    document.getElementById('res-units').textContent = String(engine.getUnitCount('player'));
    document.getElementById('res-time').textContent = formatTime(engine.time);
  }

  applyLanguage();
  clampCam();
  syncTopHud();
  requestAnimationFrame(loop);
})();
