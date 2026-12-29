// The garden in the settings, the only place that leads to it: a few words, and a door.
import { esc } from '../dom.ts';
import { h } from '../lang.ts';
import { readGardens } from './vault.ts';
import { wire } from './wire.ts';

export async function gardenCard(host: HTMLElement): Promise<void> {
  const v = await readGardens(wire).catch(() => null);
  // Without an answer, the settings do without it.
  if (!v || !host.isConnected) return;
  const door = (href: string, label: string): string => `<a class="btn ghost sm" href="${href}">${label}</a>`;
  host.innerHTML = `<h2>${h('garden.title')}</h2>${
    v.mine
      ? `<p class="mt">${door('#garden', h('garden.open'))}</p>`
      : `<p class="soft">${h('garden.cardHint')}</p>${door('#garden', h('garden.discover'))}`
  }${v.others
    .map(
      o =>
        `<div class="row between mt"><span>${h('garden.of', { name: o.name })}</span>${door('#garden=' + esc(o.id), h(o.pass ? 'garden.open' : 'garden.invitation'))}</div>`,
    )
    .join('')}`;
  host.hidden = false;
}
