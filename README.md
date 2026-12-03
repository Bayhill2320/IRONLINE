# IRONLINE

A realistic, top-down tactical extraction shooter for the browser, by Bayhill Game Productions.
Oregon, seven years after the Iron Line held.

## Play the first slice

```bash
npm install
npm run dev        # then open the address it prints
```

**Controls:** WASD move · Shift run · C crouch · Mouse aim · Click fire · B fire mode · R reload ·
T check mag · H hide HUD · Esc pause (hold Esc to skip the opening crawl)

## What's in 0.1 (first playable slice)

- Boot flow: Bayhill "ink on paper" intro → headphones note → opening crawl on *Cathedral Sub-Zero*
  (first launch only; Settings → Watch again) → IRONLINE title → main menu with *Mind's Eye* music.
- Marlow, Main Street around Ray's Diner at **true scale (96 px = 1 m)**, full-detail operator sprite.
- Roof fades when you're inside, awning fades when you're under it, location callouts ("Ray's Diner").
- Minimal HUD: compass, raid clock, Heat, HX-4 silhouette with estimated mag fills, body status.
- One Coalition rifleman behind the burned car (line of sight, reaction time, bursts, wounds and bleeding).
- Extract on the east road, raid summary (extracted / KIA / MIA).
- Exploration music (*Post Supreme — Low Fog*) fades out when combat starts; toggle in Settings.

## Project layout

```
src/main.ts              boot → crawl → title → menu → raid → summary
src/ui/                  front-end screens (HTML/CSS), HUD
src/game/RaidScene.ts    the playable raid (Phaser 4)
public/assets/           art exported from the concept generators, music (MP3), marlow.json (colliders, zones)
```

## Stack

TypeScript · Phaser 4 · Vite · HTML/CSS UI. `npm run build` outputs a static site in `dist/`
(works on itch.io, Cloudflare Pages or GitHub Pages; see `.github/workflows/pages.yml`).

Music © Bayhill. All rights reserved.
