'use strict';

// Tile codes: 0 = grass, 1 = water, 2 = rock, 3 = bridge
window.RTS_MAPS = {
  build(mapKey) {
    const { GRID_W, GRID_H, TILE_SIZE } = window.RTS_CONFIG;
    const grid = Array.from({ length: GRID_H }, () => new Uint8Array(GRID_W));
    const fillRect = (x0, y0, x1, y1, val) => {
      for (let y = Math.max(0, y0); y <= Math.min(GRID_H - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(GRID_W - 1, x1); x++) {
          grid[y][x] = val;
        }
      }
    };

    let pools = [];
    let playerStart = { tx: 5, ty: 24 };
    let enemyStart = { tx: 39, ty: 5 };

    if (mapKey === 'bridges') {
      // Diagonal-ish river splitting map with two wide bridges
      for (let y = 0; y < GRID_H; y++) {
        const cx = Math.round(22 + Math.sin(y * 0.22) * 2.2);
        fillRect(cx - 1, y, cx + 1, y, 1);
      }
      // North & South bridges
      fillRect(19, 7, 25, 10, 3);
      fillRect(19, 19, 25, 22, 3);
      // Flanking rocks
      fillRect(12, 13, 14, 16, 2);
      fillRect(30, 13, 32, 16, 2);
      fillRect(11, 2, 13, 4, 2);
      fillRect(31, 25, 33, 27, 2);

      pools = [
        // Player side
        { tx: 4, ty: 19 }, { tx: 10, ty: 25 }, { tx: 15, ty: 22 }, { tx: 15, ty: 8 },
        // Enemy side
        { tx: 40, ty: 10 }, { tx: 34, ty: 4 }, { tx: 29, ty: 7 }, { tx: 29, ty: 21 },
        // Contested flanks
        { tx: 16, ty: 15 }, { tx: 28, ty: 14 },
      ];
    } else if (mapKey === 'basin') {
      // Corner ridges framing a rich mineral basin
      fillRect(14, 7, 18, 9, 2);
      fillRect(26, 20, 30, 22, 2);
      fillRect(26, 7, 30, 9, 2);
      fillRect(14, 20, 18, 22, 2);
      // Small central lakes
      fillRect(21, 13, 23, 16, 1);

      playerStart = { tx: 5, ty: 15 };
      enemyStart = { tx: 39, ty: 14 };

      pools = [
        { tx: 4, ty: 9 }, { tx: 4, ty: 21 },
        { tx: 40, ty: 8 }, { tx: 40, ty: 20 },
        { tx: 13, ty: 14 }, { tx: 31, ty: 15 },
        { tx: 22, ty: 5 }, { tx: 22, ty: 24 },
        { tx: 18, ty: 12 }, { tx: 26, ty: 17 },
      ];
    } else {
      // Crossroads: symmetric rock quadrants with wide lanes
      fillRect(12, 6, 17, 10, 2);
      fillRect(27, 6, 32, 10, 2);
      fillRect(12, 19, 17, 23, 2);
      fillRect(27, 19, 32, 23, 2);
      fillRect(21, 0, 23, 3, 1);
      fillRect(21, 26, 23, 29, 1);

      playerStart = { tx: 5, ty: 24 };
      enemyStart = { tx: 39, ty: 5 };

      pools = [
        { tx: 4, ty: 18 }, { tx: 10, ty: 26 },
        { tx: 40, ty: 11 }, { tx: 34, ty: 3 },
        { tx: 7, ty: 6 }, { tx: 37, ty: 23 },
        { tx: 22, ty: 14 }, { tx: 19, ty: 15 }, { tx: 25, ty: 14 },
      ];
    }

    const worldPools = pools.map((p, idx) => ({
      id: idx + 1,
      tx: p.tx,
      ty: p.ty,
      x: (p.tx + 0.5) * TILE_SIZE,
      y: (p.ty + 0.5) * TILE_SIZE,
    }));

    return {
      key: mapKey,
      grid,
      pools: worldPools,
      playerStart: { x: (playerStart.tx + 0.5) * TILE_SIZE, y: (playerStart.ty + 0.5) * TILE_SIZE },
      enemyStart:  { x: (enemyStart.tx + 0.5) * TILE_SIZE,  y: (enemyStart.ty + 0.5) * TILE_SIZE },
      isPassable(tx, ty) {
        if (tx < 0 || ty < 0 || tx >= GRID_W || ty >= GRID_H) return false;
        const v = grid[ty][tx];
        return v === 0 || v === 3;
      },
      isBuildable(tx, ty) {
        if (tx < 1 || ty < 1 || tx >= GRID_W - 1 || ty >= GRID_H - 1) return false;
        return grid[ty][tx] === 0;
      },
    };
  },
};
