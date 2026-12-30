// The garden in the settings: a few words, and a door. The only one while its tile is hidden.
import { esc } from '../dom.ts';
import { GARDEN_ID } from '../../../shared/dream.ts';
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
      ? `<div class="row mt">${door('#c=' + GARDEN_ID, h('garden.open'))}${door('#garden', h('garden.manage'))}</div>`
      : `<p class="soft">${h('garden.cardHint')}</p>${door('#garden', h('garden.discover'))}`
  }${v.others
    .map(
      o =>
        `<div class="row between mt"><span>${h('garden.of', { name: o.name })}</span>${door('#g=' + esc(o.id), h(o.invite ? 'garden.invitation' : 'garden.open'))}</div>`,
    )
    .join('')}`;
  host.hidden = false;
}
