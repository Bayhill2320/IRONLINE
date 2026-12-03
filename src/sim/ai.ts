// Enemy squad AI. Pure rules: it reads what each soldier senses and returns what they want to do (move, look,
// crouch, fire, throw). The raid scene carries that out. "Punishing but fair": deadly once they've seen you,
// but they need to actually see or hear you, they react slower in the dark or rain, and they lose you behind cover.
import { Nav } from './nav';
import { Pt, rayRect, wrapAngle } from './geom';
import { Solid } from './ballistics';

export type AIState = 'patrol' | 'investigate' | 'combat' | 'search' | 'dead';
export type Fac = 'coalition' | 'militia' | 'drifter';
/** What a quiet group is doing when nobody's shooting: a smoke break, digging, carrying supplies, a lazy stroll. */
export type Busy = 'smoke' | 'dig' | 'supply' | 'stroll';
export type Role = 'point' | 'flank' | 'cover';
export interface Known { x: number; y: number; t: number }

export interface Agent {
  id: string; squad: string; role: Role;
  x: number; y: number; facing: number; hp: number; alive: boolean;
  state: AIState; aware: number;            // 0 → 1 = has seen you (spotting builds up over time)
  stance: 'stand' | 'crouch';
  path: Pt[]; goal: Pt | null; repathT: number;
  lastKnown: Known | null; investigate: Pt | null; investigateT: number;
  cover: Pt | null; coverT: number; peek: boolean; peekT: number;
  cool: number; burst: number; mag: number; reloadT: number;
  searchUntil: number; grenades: number; lastSeen: number; thinkT: number; lookT: number; lookA: number;
  lv: number;                               // floor: 0 ground, 1 upstairs, -1 basement
  rooms: Pt[];                              // rooms still to clear while searching a building
}
export interface Squad {
  id: string; patrol: Pt[]; patrolIdx: number; alert: number; known: Known | null; radio: { k: Known; at: number; hot: boolean } | null; flankSide: number; nadeT: number;
  fac: Fac; busy?: Busy; post?: Pt;
  dwell?: number; waitUntil?: number; oneWay?: boolean;     // drifters: stop at each stop (to loot), the last stop is their way out
  sentry?: boolean;                                        // holds its post instead of walking the route (night)
}

/** What one soldier perceives this frame (worked out by the scene: line of sight, light, your stance and movement). */
export interface Sense { sees: boolean; px: number; py: number; gain: number }
export interface Intent { move: Pt | null; speed: number; face: number | null; stance: 'stand' | 'crouch'; fire: boolean; throwAt: Pt | null }
export type NavLike = Pick<Nav, 'walkable' | 'nearest' | 'path'>;
export interface AIWorld { nav: NavLike; solids: Solid[]; time: number; rand: () => number }

export const AI = {
  walk: 1.3, alertWalk: 1.9, run: 3.6, burstGap: 0.11, mag: 30, reload: 2.6,
};

export function makeAgent(id: string, squad: string, role: Role, x: number, y: number, facingDeg: number): Agent {
  return { id, squad, role, x, y, facing: facingDeg * Math.PI / 180, hp: 100, alive: true, state: 'patrol', aware: 0, stance: 'stand',
    path: [], goal: null, repathT: 0, lastKnown: null, investigate: null, investigateT: 0, cover: null, coverT: 0, peek: true, peekT: 0,
    cool: 0, burst: 0, mag: AI.mag, reloadT: 0, searchUntil: 0, grenades: 1, lastSeen: -99, thinkT: 0, lookT: 0, lookA: 0, lv: 0, rooms: [] };
}
/** Only some soldiers carry a frag. */
export function armAgent(a: Agent, i: number) { a.grenades = i % 2 === 0 ? 1 : 0; return a;
}
export function makeSquad(id: string, patrol: Pt[], fac: Fac = 'coalition'): Squad { return { id, patrol, patrolIdx: 0, alert: 0, known: null, radio: null, flankSide: 1, nadeT: -99, fac }; }

/** Is a soldier at p protected from a shot coming from `from` (crouched)? Brick, cars and low furniture count. */
export function covered(solids: Solid[], from: Pt, p: Pt, near = 1.8): boolean {
  const dx = p[0] - from[0], dy = p[1] - from[1], d = Math.hypot(dx, dy); if (d < 1.5) return false;
  const ux = dx / d, uy = dy / d;
  for (const s of solids) {
    if (s.m === 'glass' || s.m === 'door') continue;
    const hit = rayRect(from[0], from[1], ux, uy, s.r);
    if (!hit) continue;
    const t = Math.max(0, hit[0]);
    if (t < d - 0.05 && (s.m === 'brick' || s.m === 'car' || d - t < near)) return true;
  }
  return false;
}
/** Can a soldier at p see `to` (standing, ignoring low furniture)? */
export function canSee(solids: Solid[], p: Pt, to: Pt): boolean {
  const dx = to[0] - p[0], dy = to[1] - p[1], d = Math.hypot(dx, dy); if (d < 0.01) return true;
  for (const s of solids) {
    if (s.m === 'glass' || s.m === 'low' || s.id === 'tree') continue;
    const hit = rayRect(p[0], p[1], dx / d, dy / d, s.r);
    if (hit && hit[0] < d - 0.05 && hit[1] > 0) return false;
  }
  return true;
}

/**
 * Pick a cover spot near the soldier: protected when crouched from `threat`, but with a firing position (stand up,
 * or step 0.8 m aside) that sees it. Prefers close spots that don't walk toward the threat.
 */
export function findCover(w: AIWorld, a: Agent, threat: Pt, maxR = 9): Pt | null {
  let best: Pt | null = null, bs = Infinity;
  const near = w.solids.filter((s) => s.m !== 'glass' && s.r[2] > a.x - maxR - 2 && s.r[0] < a.x + maxR + 2 && s.r[3] > a.y - maxR - 2 && s.r[1] < a.y + maxR + 2);
  for (let r = 1; r <= maxR; r += 1) {
    const n = Math.max(8, Math.round(r * 5));
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + r, p: Pt = [a.x + Math.cos(ang) * r, a.y + Math.sin(ang) * r];
      if (!w.nav.walkable(p[0], p[1])) continue;
      if (!covered(near, threat, p)) continue;
      const toT = Math.atan2(threat[1] - p[1], threat[0] - p[0]);
      const peekOk = canSee(near, p, threat) || canSee(near, [p[0] + Math.cos(toT + Math.PI / 2) * 0.8, p[1] + Math.sin(toT + Math.PI / 2) * 0.8], threat)
        || canSee(near, [p[0] + Math.cos(toT - Math.PI / 2) * 0.8, p[1] + Math.sin(toT - Math.PI / 2) * 0.8], threat);
      const closer = Math.hypot(threat[0] - p[0], threat[1] - p[1]) - Math.hypot(threat[0] - a.x, threat[1] - a.y);
      const score = r + (peekOk ? 0 : 6) + Math.max(0, -closer) * 0.6;
      if (score < bs) { bs = score; best = p; }
    }
    if (best && bs < r + 1) break;
  }
  return best;
}

function setGoal(w: AIWorld, a: Agent, g: Pt | null) {
  if (!g) { a.goal = null; a.path = []; return; }
  if (a.goal && Math.hypot(a.goal[0] - g[0], a.goal[1] - g[1]) < 0.6 && a.path.length) return;
  // no route found (too far for the search, or blocked): head straight for it and slide along whatever's in the way
  a.goal = g; a.path = w.nav.path(a.x, a.y, g[0], g[1]) ?? (Math.hypot(g[0] - a.x, g[1] - a.y) > 0.5 ? [g] : []);
}
function nextStep(a: Agent): Pt | null {
  while (a.path.length && Math.hypot(a.path[0][0] - a.x, a.path[0][1] - a.y) < 0.35) a.path.shift();
  return a.path[0] ?? null;
}
const dist = (a: { x: number; y: number }, p: Pt | Known) => Math.hypot((Array.isArray(p) ? p[0] : p.x) - a.x, (Array.isArray(p) ? p[1] : p.y) - a.y);

/** A sound reached this soldier: gunfire, a sprint, glass, a grenade. */
export function hear(a: Agent, sq: Squad, x: number, y: number, kind: 'shot' | 'step' | 'glass' | 'boom' | 'animal', w: AIWorld) {
  if (!a.alive) return;
  if (kind === 'animal') {
    // birds lifting off or a dog barking: a glance that way; sometimes someone wanders over to check
    if (a.state === 'combat' || a.state === 'search') return;
    a.lookA = Math.atan2(y - a.y, x - a.x); a.lookT = 2.5; a.aware = Math.max(a.aware, 0.2);
    if (a.state === 'patrol' && w.rand() < 0.45) { a.state = 'investigate'; a.investigate = w.nav.nearest(x + (w.rand() - 0.5) * 8, y + (w.rand() - 0.5) * 8, 6) ?? [x, y]; a.investigateT = 0; }
    return;
  }
  const err = kind === 'shot' ? 3 : 5, p: Pt = [x + (w.rand() - 0.5) * err, y + (w.rand() - 0.5) * err];
  if (a.state === 'combat') { if (!a.lastKnown || w.time - a.lastKnown.t > 1.5) a.lastKnown = { x: p[0], y: p[1], t: w.time }; return; }
  if (kind === 'shot' && dist(a, p) < 30) { a.state = 'combat'; a.lastKnown = { x: p[0], y: p[1], t: w.time }; a.aware = Math.max(a.aware, 0.6); sq.alert = Math.max(sq.alert, 1); }
  else { a.state = 'investigate'; a.investigate = p; a.investigateT = 0; a.aware = Math.max(a.aware, 0.35); }
  radio(sq, { x: p[0], y: p[1], t: w.time }, w.time + 1.0, kind === 'shot' || kind === 'boom');
}
/** Call it in: newer info replaces older, but a pending call is never pushed back. */
function radio(sq: Squad, k: Known, at: number, hot = true) { sq.radio = { k: { ...k }, at: sq.radio ? Math.min(sq.radio.at, at) : at, hot: hot || !!sq.radio?.hot }; }

/** One soldier's thinking for this frame. */
export function think(a: Agent, sq: Squad, mates: Agent[], s: Sense, w: AIWorld, dt: number): Intent {
  const it: Intent = { move: null, speed: AI.walk, face: null, stance: 'stand', fire: false, throwAt: null };
  if (!a.alive) { a.state = 'dead'; return it; }
  a.cool -= dt; a.thinkT -= dt; a.repathT -= dt;
  if (a.reloadT > 0) { a.reloadT -= dt; if (a.reloadT <= 0) a.mag = AI.mag; }

  // --- perception: spotting builds while they can see you, fades when they can't
  if (s.sees) {
    a.aware = Math.min(2, a.aware + s.gain * dt * (sq.alert ? 1.2 : 1));
    if (a.aware >= 1) {
      if (a.state !== 'combat' || w.time - a.lastSeen > 2) a.cool = Math.max(a.cool, 0.6 + w.rand() * 0.5);   // reaction time
      a.state = 'combat'; a.lastSeen = w.time; a.lastKnown = { x: s.px, y: s.py, t: w.time };
      sq.alert = 1; radio(sq, a.lastKnown, w.time + 0.8, true);
    } else if (a.aware > 0.35 && a.state === 'patrol') { a.state = 'investigate'; a.investigate = [s.px, s.py]; a.investigateT = 0; }
  } else a.aware = Math.max(a.state === 'combat' ? 0.9 : 0, a.aware - dt * 0.15);
  // squad radio: a call-out reaches the others after a short delay
  if (sq.radio && w.time >= sq.radio.at) {
    const hot = sq.radio.hot; sq.known = sq.radio.k; sq.radio = null;
    for (const m of mates) if (m.alive && m.state !== 'combat') {
      if (hot) { m.state = 'combat'; m.lastKnown = { ...sq.known! }; m.aware = Math.max(m.aware, 0.6); }
      else if (m.state === 'patrol') { m.state = 'investigate'; m.investigate = [sq.known!.x, sq.known!.y]; m.investigateT = 0; m.aware = Math.max(m.aware, 0.3); }
    }
  }

  if (a.state === 'combat') return combat(a, sq, mates, s, w, dt, it);
  if (a.state === 'investigate') {
    it.speed = AI.alertWalk;
    if (a.investigate) {
      if (dist(a, a.investigate) > 1.2) { setGoal(w, a, a.investigate); it.move = nextStep(a); it.face = Math.atan2(a.investigate[1] - a.y, a.investigate[0] - a.x); }
      else { a.investigateT += dt; look(a, w, dt, it); if (a.investigateT > 7) { a.state = 'patrol'; a.investigate = null; a.aware = 0; } }
    } else a.state = 'patrol';
    return it;
  }
  if (a.state === 'search') {
    it.speed = AI.alertWalk;
    if (w.time > a.searchUntil) { a.state = 'patrol'; a.lastKnown = null; a.aware = 0; return it; }
    if (!a.goal || dist(a, a.goal) < 1 || !a.path.length) {
      if (a.rooms.length) {
        // clearing a building: room by room, pausing in each doorway to look
        if (a.goal && dist(a, a.goal) < 1) { a.investigateT += dt; look(a, w, dt, it); it.stance = 'crouch'; if (a.investigateT < 1.6) return it; }
        a.investigateT = 0; const r = a.rooms.shift()!; setGoal(w, a, w.nav.nearest(r[0], r[1], 2) ?? r);
        a.searchUntil = Math.max(a.searchUntil, w.time + 12);
      } else {
        const c = a.lastKnown ?? { x: a.x, y: a.y }, g = w.nav.nearest(c.x + (w.rand() - 0.5) * 18, c.y + (w.rand() - 0.5) * 18);
        setGoal(w, a, g);
      }
    }
    it.move = nextStep(a); if (!it.move) look(a, w, dt, it);
    return it;
  }
  // patrol: the first living member leads the route, the rest follow in a loose file
  const living = mates.filter((m) => m.alive), lead = living[0];
  it.speed = sq.alert ? AI.alertWalk * 0.85 : AI.walk;
  if (!sq.alert && (sq.busy === 'smoke' || sq.busy === 'dig' || sq.sentry) && sq.post) return idleAtPost(a, sq, living, w, dt, it);
  if (!sq.alert && sq.waitUntil && w.time < sq.waitUntil) {
    // drifters going through a container (the lead digs in, the others watch the approaches)
    if (a === lead) { it.stance = 'crouch'; look(a, w, dt, it); } else { const k = living.indexOf(a); it.face = lead.facing + Math.PI + (k % 2 ? 0.9 : -0.9); }
    return it;
  }
  if (sq.busy === 'stroll' || sq.busy === 'supply') it.speed = AI.walk * (sq.busy === 'stroll' ? 0.7 : 0.9);
  if (a === lead) {
    const wp = sq.patrol[sq.patrolIdx % sq.patrol.length];
    if (dist(a, wp) < 1.2) {
      if (sq.oneWay && sq.patrolIdx >= sq.patrol.length - 1) return it;      // at the exit: the scene takes them out
      sq.patrolIdx++; if (sq.dwell) sq.waitUntil = w.time + sq.dwell * (0.6 + w.rand() * 0.8);
      else if (sq.busy === 'stroll' || sq.busy === 'supply') sq.waitUntil = w.time + 4 + w.rand() * 8;
    }
    setGoal(w, a, wp); it.move = nextStep(a);
  } else {
    const k = living.indexOf(a), back = 2.2 * k, side = (k % 2 ? 1 : -1) * 1.2;
    const g = w.nav.nearest(lead.x - Math.cos(lead.facing) * back + Math.cos(lead.facing + Math.PI / 2) * side, lead.y - Math.sin(lead.facing) * back + Math.sin(lead.facing + Math.PI / 2) * side, 3);
    if (g && dist(a, g) > 1.2) { if (a.repathT <= 0) { a.repathT = 0.8; a.goal = null; setGoal(w, a, g); } it.move = nextStep(a); it.speed = dist(a, g) > 4 ? AI.alertWalk : it.speed; }
    else { it.face = lead.facing + (k % 2 ? 0.7 : -0.7); }
  }
  return it;
}

/** Standing around a post: smoking in a loose circle, digging in turns, or a sentry watching the approaches. */
function idleAtPost(a: Agent, sq: Squad, living: Agent[], w: AIWorld, dt: number, it: Intent): Intent {
  const k = living.indexOf(a), n = Math.max(1, living.length), p = sq.post!;
  const ring = sq.busy === 'smoke' ? 0.9 : sq.busy === 'dig' ? 1.6 : 2.5, ang = (k / n) * Math.PI * 2 + 0.4;
  const spot: Pt = [p[0] + Math.cos(ang) * ring, p[1] + Math.sin(ang) * ring];
  if (dist(a, spot) > 0.6) { setGoal(w, a, w.nav.nearest(spot[0], spot[1], 3) ?? spot); it.move = nextStep(a); it.speed = AI.walk; return it; }
  if (sq.busy === 'smoke') { it.face = Math.atan2(p[1] - a.y, p[0] - a.x) + Math.sin(w.time * 0.3 + k) * 0.5; return it; }
  if (sq.busy === 'dig') { it.stance = Math.sin(w.time * 1.7 + k * 2) > -0.2 ? 'crouch' : 'stand'; it.face = Math.atan2(p[1] - a.y, p[0] - a.x); return it; }
  it.face = ang + Math.sin(w.time * 0.25 + k * 1.3) * 0.9;          // sentry: faces out, slowly scanning
  return it;
}

function look(a: Agent, w: AIWorld, dt: number, it: Intent) {
  a.lookT -= dt; if (a.lookT <= 0) { a.lookT = 2.5 + w.rand() * 2.5; a.lookA = a.facing + (w.rand() - 0.5) * 1.6; }
  it.face = a.lookA;
}

function combat(a: Agent, sq: Squad, mates: Agent[], s: Sense, w: AIWorld, dt: number, it: Intent): Intent {
  const k = a.lastKnown ?? sq.known; if (!k) { a.state = 'search'; a.searchUntil = w.time + 20; return it; }
  const sees = s.sees && a.aware >= 1, threat: Pt = [k.x, k.y], since = w.time - (a.lastKnown?.t ?? -99);
  it.face = Math.atan2(k.y - a.y, k.x - a.x);
  // keep a cover spot relative to where the threat is
  // 0.6.5 calm-down: commit to a cover spot; only give it up when it's really been flanked (and not every second)
  a.coverT += dt;
  if (a.thinkT <= 0) {
    a.thinkT = 2.5 + w.rand() * 1.5;
    const lost = !a.cover || (!covered(w.solids, threat, a.cover) && a.coverT > 5) || dist(a, threat) < 3;
    if (lost) { const c = findCover(w, a, threat); if (!a.cover || !c || Math.hypot(c[0] - a.cover[0], c[1] - a.cover[1]) > 1.5) { a.cover = c; a.coverT = 0; } }
  }
  if (sees) {
    if (a.cover && dist(a, a.cover) > 0.5) {
      // move to cover; shoot on the move only when close
      setGoal(w, a, a.cover); it.move = nextStep(a); it.speed = AI.run;
      it.fire = dist(a, threat) < 6 && w.rand() < 0.3; it.stance = 'stand';
    } else {
      // in cover (or none found): peek and fire in bursts, then duck
      a.peekT -= dt;
      if (a.peekT <= 0) { a.peek = !a.peek; a.peekT = a.peek ? 2.2 + w.rand() * 1.8 : 1.4 + w.rand() * 1.4; }
      if (!a.cover) a.peek = true;
      it.stance = a.peek ? (a.cover && covered(w.solids, threat, [a.x, a.y], 1.2) ? 'crouch' : 'stand') : 'crouch';
      if (a.cover && a.peek && !canSee(w.solids, [a.x, a.y], threat)) {
        // brick corner: step out sideways to shoot
        const toT = Math.atan2(threat[1] - a.y, threat[0] - a.x);
        for (const sd of [1, -1]) { const p: Pt = [a.cover[0] + Math.cos(toT + sd * Math.PI / 2) * 0.8, a.cover[1] + Math.sin(toT + sd * Math.PI / 2) * 0.8]; if (w.nav.walkable(p[0], p[1]) && canSee(w.solids, p, threat)) { it.move = p; it.speed = 1.6; break; } }
      } else if (a.cover && !a.peek && dist(a, a.cover) > 0.3) { it.move = a.cover; it.speed = 1.6; }
      it.fire = a.peek;
    }
  } else {
    // lost sight: hold for a moment, then push / flank / cover by role
    if (since < 2.5) { if (a.cover && dist(a, a.cover) > 0.5) { setGoal(w, a, a.cover); it.move = nextStep(a); it.speed = AI.run; } it.stance = 'crouch'; }
    else {
      const role = a.role === 'cover' && mates.filter((m) => m.alive).length === 1 ? 'point' : a.role;
      if (role === 'cover') { it.stance = 'crouch'; if (since > 25) toSearch(a, w); }
      else {
        let g: Pt | null = threat;
        if (role === 'flank') {
          const ang = Math.atan2(k.y - a.y, k.x - a.x) + sq.flankSide * Math.PI / 2;
          g = w.nav.nearest(k.x + Math.cos(ang) * 9, k.y + Math.sin(ang) * 9, 5) ?? threat;
          if (dist(a, g) < 1.5) g = threat;
        }
        setGoal(w, a, g); it.move = nextStep(a); it.speed = since < 8 ? AI.run * 0.75 : AI.alertWalk;
        if (dist(a, threat) < 2 || (!it.move && since > 6)) toSearch(a, w);
      }
      // a frag at where they last saw you, once, if you've gone to ground nearby
      // (rarely: one throw per squad every 40 s, only once you've stayed hidden a while)
      if (a.grenades > 0 && since > 6 && since < 18 && w.time - sq.nadeT > 40 && dist(a, threat) > 8 && dist(a, threat) < 22 && w.rand() < dt * 0.06) { a.grenades--; sq.nadeT = w.time; it.throwAt = threat; }
    }
  }
  // firing: short bursts, reload when empty
  if (it.fire) {
    if (a.reloadT > 0 || a.cool > 0 || Math.abs(wrapAngle(it.face! - a.facing)) > 0.18) it.fire = false;
    else if (a.mag <= 0) { a.reloadT = AI.reload; it.fire = false; }
    else {
      a.mag--; a.burst--;
      if (a.burst <= 0) { a.burst = 2 + Math.floor(w.rand() * 2); a.cool = 0.9 + w.rand() * 0.8; } else a.cool = AI.burstGap;
    }
  }
  return it;
}
function toSearch(a: Agent, w: AIWorld) { a.state = 'search'; a.searchUntil = w.time + 25; a.goal = null; a.path = []; }
