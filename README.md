# Rustline RTS

A lightweight, zero-dependency browser real-time strategy mini-game inspired by *Rusted Warfare*.

## Features
- **Classic RTS Core Loop**: Build Resource Extractors on mineral pools (upgradeable to Mk.II), construct Land Factories and Defense Turrets, train Light Tanks, Heavy Tanks, and Long-Range Artillery, and destroy the enemy Command Center.
- **Responsive Tactical Controls**: Left-drag box select, double-click type select, right-click context orders (move, attack, repair, or auto-build Extractor on a pool), Attack-Move (`A`), Stop (`S`), rally points, WASD / minimap camera pan, and mouse-wheel zoom.
- **Grid A\* Pathfinding & AI Commander**: Units navigate smoothly around rocks and across bridges; 3 AI difficulty levels that expand, fortify, defend, and launch attack waves.
- **3 Maps & Bilingual UI**: Twin Bridges, Crater Basin, and Crossroads, with Chinese / English toggle and synthesized Web Audio sound effects.

## Run Locally
Open `index.html` directly or serve via any static HTTP server:

```bash
python -m http.server 8080
```
