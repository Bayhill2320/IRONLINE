// IRONLINE: boot → (first time) crawl → title → main menu → Hub → raid select → raid → summary → Hub.
import Phaser from 'phaser';
import './style.css';
import { bayhill, headphones } from './ui/boot';
import { crawl } from './ui/crawl';
import { title } from './ui/title';
import { menu } from './ui/menu';
import { el } from './ui/fx';
import { RaidScene, RaidResult } from './game/RaidScene';
import { MENU_TRACKS, playMusic, stopMusic } from './audio';
import { settings, saveSettings } from './settings';
import { hub, raidSelect, raidSummary, DeployChoice } from './ui/hub';
import { clone } from './sim/inventory';
import { exportSave, fillMagsFromStash, importSave, load, Profile, rememberLoadout, save, settle } from './sim/profile';
import { AMMO_FOR, item } from './data/items';
import { WEAPONS } from './data/weapons';
import { installItemUi } from './ui/itemtip';
import { saveHooks } from './ui/settingsScreen';

const ui = document.getElementById('ui')!;
const gameEl = document.getElementById('game')!;
let game: Phaser.Game | null = null;

function clickToBegin(): Promise<void> {
  // Browsers only allow sound after a click or key press.
  return new Promise((res) => {
    const s = el('div', 'screen note', 'Click or press any key to begin');
    s.style.animation = 'none'; s.style.cursor = 'pointer'; ui.append(s);
    const go = () => { removeEventListener('keydown', go); s.removeEventListener('pointerdown', go); s.remove(); res(); };
    addEventListener('keydown', go); s.addEventListener('pointerdown', go);
  });
}

async function intro() {
  await headphones(ui);
  await crawl(ui);
  settings.seenIntro = true; saveSettings();
  await title(ui);
}

function raid(p: Profile, d: DeployChoice): Promise<RaidResult> {
  return new Promise((resolve) => {
    // The game stays laid out between raids (only made invisible), so it never shrinks to 0×0 and wakes up black.
    gameEl.style.display = 'block'; gameEl.style.visibility = 'visible';
    const data = { hudParent: ui, kit: p.kit, risk: d.risk, light: d.light, weather: d.weather, resume: p.resume?.at, tips: !p.tips, onEnd: (r: RaidResult) => { setTimeout(() => { game!.scene.stop('raid'); gameEl.style.visibility = 'hidden'; resolve(r); }, 900); } };
    if (!game) {
      game = new Phaser.Game({
        type: Phaser.AUTO, parent: gameEl, backgroundColor: '#000', pixelArt: true,
        scale: { mode: Phaser.Scale.RESIZE, width: innerWidth, height: innerHeight },
        scene: [],
      });
      game.scene.add('raid', RaidScene, true, data);
    } else { game.scale.refresh(); game.scene.start('raid', data); }
  });
}

/** Old simple summary (kept for reference; the Hub's raid summary replaces it). */
export function summary(r: RaidResult): Promise<void> {
  return new Promise((res) => {
    const head = { extracted: ['EXTRACTED', 'var(--ok)'], kia: ['KILLED IN ACTION', 'var(--dng)'], mia: ['MISSING IN ACTION', 'var(--dng)'], quit: ['LEFT THE RAID', 'var(--mut)'], saved: ['SAVED', 'var(--mut)'] }[r.outcome];
    const m = Math.floor(r.time / 60), s = String(Math.floor(r.time % 60)).padStart(2, '0');
    const sc = el('div', 'screen summary fade-in', `
      <small style="color:${head[1]}">${head[0]}</small><h1>${r.outcome === 'extracted' ? 'East road' : r.place}</h1>
      <p>Marlow · Main Street · Willamette Valley · ${m}:${s} into the raid${r.killedBy ? ` · killed by ${r.killedBy}` : ''}</p>
      <div class="stats"><div><b>${m}:${s}</b><span>TIME IN RAID</span></div><div><b>${r.shots} / ${r.hits}</b><span>SHOTS / HITS</span></div><div><b>${r.kills}</b><span>KILLS</span></div></div>
      <button type="button">BACK TO MENU</button>`);
    ui.append(sc);
    const b = sc.querySelector('button')!; b.focus();
    b.addEventListener('click', () => { sc.remove(); res(); });
  });
}

async function run() {
  gameEl.style.display = 'none';
  await clickToBegin();
  if (!settings.seenIntro) { await bayhill(ui, false); await intro(); }
  else { await bayhill(ui, true); playMusic(MENU_TRACKS, { volume: 0.8, fade: 2500 }); await title(ui); }
  let musicOn = settings.seenIntro;
  installItemUi();
  const p = load(); save(p);
  saveHooks.exportSave = () => { const blob = new Blob([exportSave(p)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ironline-save-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  saveHooks.importSave = () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = async () => { try { Object.assign(p, importSave(await f.files![0].text())); save(p); window.alert('Save imported.'); } catch { window.alert('That file is not an IRONLINE save.'); } }; f.click(); };
  let nextHub: 'operator' | 'traders' | 'gunsmith' | 'stash' | null = null;
  for (;;) {
    const choice = nextHub ? 'hub' : await menu(ui, { music: !musicOn }); musicOn = true;
    if (choice === 'intro') { stopMusic(800); await intro(); musicOn = false; continue; }
    const tab = nextHub ?? (choice === 'operator' || choice === 'gunsmith' || choice === 'traders' ? choice : 'operator'); nextHub = null;
    if (choice !== 'deploy') { const h = await hub(ui, p, tab); if (h === 'menu') continue; }
    // a saved raid picks up where you left it; otherwise choose a raid
    const d = p.resume ? { risk: p.resume.risk, light: p.resume.light, weather: p.resume.weather } as DeployChoice : await raidSelect(ui, p); if (!d) { nextHub = 'operator'; continue; }
    stopMusic(1500);
    if (!p.resume) {
      // mags fill themselves: loose ammo for your guns comes out of the stash; remember the loadout for "Repeat last loadout"
      fillMagsFromStash(p, (g) => { const w = WEAPONS[g]; return w ? [AMMO_FOR[w.caliber], w.mag * (w.mags + 1) + (w.perShell ? 18 : 0)] : null; });
      rememberLoadout(p); save(p);
    }
    const start = p.resume?.start ?? clone(p.kit), r = await raid(p, d);
    p.tips = true; p.resume = undefined;
    if (r.outcome === 'saved') { p.kit = r.kit; p.resume = { at: r.resume!, risk: d.risk, light: d.light, weather: d.weather, start }; save(p); playMusic(MENU_TRACKS, { volume: 0.8, fade: 2500 }); nextHub = null; continue; }
    const st = settle(p, start, r.kit, { outcome: r.outcome, extract: r.extract, kills: r.kills, place: r.place, time: r.time, killedBy: r.killedBy }, d.risk); save(p);
    playMusic(MENU_TRACKS, { volume: 0.8, fade: 2500 });
    await raidSummary(ui, r, st, d.risk, p);
    nextHub = 'stash';
  }
}
run();
