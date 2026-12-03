// Typed event bus: systems announce things ("a shot was fired here") without knowing who listens
// (sound, HUD, AI hearing, effects). Keeps systems from tangling and is how co-op will sync later.
export interface GameEvents {
  shot: { x: number; y: number; loud: number; by: 'player' | 'enemy'; gun: string };
  impact: { x: number; y: number; m: string; through: boolean };
  hit: { target: string; zone?: string; damage: number };
  step: { x: number; y: number; surface: string; run: boolean };
  glass: { id: number; x: number; y: number };
  door: { id: string; open: boolean };
  boom: { x: number; y: number; kind: string };
}
type Handler<T> = (e: T) => void;

export class EventBus {
  private h: Record<string, Handler<never>[]> = {};
  on<K extends keyof GameEvents>(k: K, f: Handler<GameEvents[K]>) { (this.h[k] ??= []).push(f as Handler<never>); return () => this.off(k, f); }
  off<K extends keyof GameEvents>(k: K, f: Handler<GameEvents[K]>) { this.h[k] = (this.h[k] ?? []).filter((x) => x !== (f as Handler<never>)); }
  emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]) { (this.h[k] as Handler<GameEvents[K]>[] | undefined)?.forEach((f) => f(e)); }
  clear() { this.h = {}; }
}
