# Map tools (Python)

The Willamette map is generated, not hand-painted. Run from this folder with Python 3, numpy and Pillow.

- `wworld.py tiles` bakes the ground, floor and roof tiles plus tree and plant sprites, then builds the map.
- `wworld.py` alone rebuilds the map data: `public/assets/willamette/splat.png` (ground material per 0.5 m) and `world.json` (buildings, walls, doors, windows, props, trees, plants, objects, loot, extracts, squads, spawns).
- `wmapimg.py` draws the in-raid map picture.
- `wplans.py` holds every building's floor plans (the same data as the concept-art boards).
- `wterrain.py` defines the ground materials; `town.py` and `biome.py` hold shared texture helpers.
- `wboards.py` and `wview.py` made the concept-art boards and 1:1 views.
