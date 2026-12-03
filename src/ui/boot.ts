// Boot: Bayhill "ink on paper", then the headphones note.
import { el, wait } from './fx';

export async function bayhill(root: HTMLElement, skippable: boolean) {
  const s = el('div', 'screen bay');
  const blobs = Array.from({ length: 9 }, () => {
    const sz = 30 + Math.random() * 40;
    return `<span class="blob" style="left:${30 + Math.random() * 40}%;top:${42 + Math.random() * 10}%;width:${sz}px;height:${sz}px;--x0:${(Math.random() - 0.5) * 600}px;--y0:${(Math.random() - 0.5) * 400}px"></span>`;
  }).join('');
  s.innerHTML = `<div class="goo">${blobs}<div class="word">BAYHILL</div></div><div class="sub">GAME PRODUCTIONS</div><div class="bvig"></div>`;
  root.append(s);
  await wait(8200, skippable);
  s.remove();
}

export async function headphones(root: HTMLElement) {
  const s = el('div', 'screen note', 'Headphones recommended. You will hear more than you see.');
  root.append(s);
  await wait(3000, true);
  s.remove();
}
