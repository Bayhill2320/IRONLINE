# IRONLINE

A realistic, top-down tactical extraction shooter for the browser, by Bayhill Game Productions.
Oregon, seven years after the Iron Line held.

## Play the first slice

```bash
npm install
npm run dev        # then open the address it prints
```

**Controls:** WASD move · Shift run · C crouch · Z prone · Q/E lean · Mouse aim · Right-click aim down
sights (hold, or toggle in Settings) · Click fire · X fire mode · R reload · T check mag · F doors / gun rack ·
L flashlight · 1 primary / 2 pistol · 4 bandage · 7 painkillers · Tab health (tourniquet, splint, surgery: drag onto the body, then hold) ·
G grenade (tap = short toss, hold = aim, release = throw) · B grenade type · H hide HUD · ~ debug overlay · Esc pause (hold Esc to skip the opening crawl)

Add `#day`, `#dusk` or `#night`, and/or `#clear`, `#overcast`, `#rain` or `#fog`, to the address to force the conditions (e.g. `#night-rain`); otherwise they're random each raid.

## What's in 0.3.5 ("It feels real")

- Animated characters in two layers: legs walk/run/crouch toward where you move, the upper body aims independently and plays reload, throw, meds, door-push and hit frames (pistol has its own grip). Enemies too, with a death pose.
- Handling: casings and shotgun shells fly out and stay, mags drop on reloads, a seating jolt at the end of a reload, recoil twist per gun, enemies flinch and get knocked off aim when hit, sprinting into a door bangs it open (loud).
- Injuries are milder (fewer bleeds and fractures, smaller penalties). Serious treatment happens in the Health screen (Tab): drag a tourniquet, splint or surgical kit onto a body part and hold to work; surgery is clean → stitch → dress. Time keeps running and getting hit interrupts the step.

## What's in 0.3 ("Something to fight")

- Marlow, Main Street grown to 120 × 80 m: Ray's Diner, Marlow Hardware and Marlow Drug (all enterable), the back alley, fenced yards, Oak Street and Marlow Park; post office, Feed & Seed, bank, laundromat and Grange Hall (closed for now). Two exits: east end of Main Street and the south end of Oak Street.
- Two Coalition squads of three: they patrol, hear gunfire, sprints, glass and doors, radio each other, take cover, peek and fire in bursts, push, flank, search and throw grenades. Punishing but fair: spotting takes time, darkness/rain slow them, and they lose you behind cover or in smoke.
- Full medical: 7 zones with real HP, light and heavy bleeds, fractures and pain; meds on 4–8, timed and interrupted by sprinting, firing or getting hit.
- Grenades: frag (cover stops the blast), smoke (blocks sight for everyone), flashbang (blinds whoever's looking).

## What's in 0.2 ("it feels like a shooter")

- Weighty movement: you speed up and slow down, turn at a limited rate (heavier guns turn slower), running thumps and shakes the camera.
- Aim down sights: tighter spread, slower walk, the camera pushes out toward where you're aiming, narrower view.
- Recoil: spread grows with each shot and recovers, gun kick and a small screen shake; the crosshair shows the real spread.
- Six guns with different jobs (HX-4, SV-47, MX9-S, Model 12 pump, Warden DMR, P19 pistol); X switches semi/auto only where the gun has both. Swap rifles at the rack in the vacant lot.
- Bullets go through wood, doors, glass and cars (less so for weak rounds), break windows and leave holes.
- Vision cone in the look of the Willamette concept boards: soft light inside your view, and outside it as dark as the time of day and weather make it. Day/dusk/night × clear/overcast/rain/fog, each graded like the concepts. Flashlight (L) at night stops at walls and spills through doors; enemies in the beam spot you faster, but you see them first.
- Crosshair: a dot; when aiming down sights two lines close in as you steady and meet (orange) at best accuracy, and jump apart with recoil.
- Settings: aim down sights and lean can each be hold or toggle.
- Injuries: blood creeps in at the screen edges, colour drains, heartbeat when badly hurt; the HUD stays clear.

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
