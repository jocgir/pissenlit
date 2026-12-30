// Sharing the journal, on the pages: off at first, the choice between the notes to come and all of them, who will read a note
// said before it is written, what the other person gets, and all of it in every language on a phone.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';

let app, site, dream;
const call = async (who, method, path, body) => {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}` },
    body: body && JSON.stringify(body),
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.json();
};
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/journal-${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const read = async () => {
  const [{ id }] = await call('fanny', 'GET', '/shared');
  return (await call('fanny', 'GET', '/shared/' + id)).dreams.flatMap(d => (d.journal ?? []).map(n => n.text));
};
const share = journal => call('jules', 'PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny', journal }] });
const BOX = 'q(\'[data-journal="m-fanny"]\')';

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('jules', 'GET', '/list');
  dream = await call('jules', 'POST', '/dreams', {
    title: 'Islande',
    category: 'travel',
    since: { kind: 'unknown', at: null },
    audience: 'list',
  });
  await call('jules', 'POST', `/dreams/${dream.id}/notes`, { text: 'Écrit <b>avant</b>' });
  await share();
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
  await speak('fr');
});
after(async () => {
  await stopChrome();
  app?.stop();
});

test('off at first; ticked, it asks, and gives the notes to come unless all is chosen', { skip }, async () => {
  await visit(site + '/#share', '#with [data-journal]');
  const r = await page(`const box = ${BOX}, off = box.checked; box.click(); const g = await until(() => q('dialog[open]'));
    return [off, q('dialog [name=which]:checked').value, q('dialog .note .text').textContent, g.querySelectorAll('.note b').length]`);
  assert.deepEqual(r, [false, 'new', 'Écrit <b>avant</b>', 0]);
  await page("q('dialog details').open = true");
  await shot('ask');
  // Closed without an answer, nothing is shared.
  assert.equal(await page(`q('dialog [value=""]').click(); await settled(); return ${BOX}.checked`), false);
  assert.deepEqual(await read(), []);
  await page(
    `${BOX}.click(); (await until(() => q('dialog[open] [value=yes]'))).click(); await until(() => !q('dialog') && ${BOX}.checked); await settled()`,
  );
  await page("await until(() => q('#toast').textContent)");
  assert.deepEqual(await read(), []);
  assert.ok((await call('jules', 'GET', '/list')).own.shares[0].journal.startsWith('20'));
  await shot('shared');
  // Off again: at once, without a question.
  await page(`q('#toast').textContent = ''; ${BOX}.click(); await until(() => q('#toast').textContent)`);
  assert.equal((await call('jules', 'GET', '/list')).own.shares[0].journal, null);
  await page(
    `${BOX}.click(); const g = await until(() => q('dialog[open]')); q('dialog [value=all]').click(); q('#toast').textContent = ''; q('dialog [value=yes]').click(); await until(() => q('#toast').textContent)`,
  );
  assert.deepEqual(await read(), ['Écrit <b>avant</b>']);
});

test('a note says who will read it before it is written, and may stay for oneself', { skip }, async () => {
  await share('all');
  await visit(`${site}/?a#d=${dream.id}`, '#noteTo');
  assert.match(await page("return q('#noteTo').textContent"), /Fanny/);
  const said = await page(`q('#noteAlone').click(); q('#addNote textarea').value = 'Rien que moi'; const said = q('#noteTo').textContent;
    q('#addNote button').click(); await until(() => [...document.querySelectorAll('.note')].some(n => n.textContent.includes('Rien que moi'))); return said`);
  assert.doesNotMatch(said, /Fanny/);
  assert.deepEqual(await read(), ['Écrit <b>avant</b>']);
  await page("q('#noteTo').scrollIntoView({ block: 'center' })");
  await shot('note');
  // Let be read, then kept again, with what was being typed still there.
  const open = `[...document.querySelectorAll('.note')].find(n => n.textContent.includes('Rien que moi')).querySelector('[data-alone]')`;
  const typed =
    await page(`q('#addNote textarea').value = 'en cours'; q('#noteAlone').click(); const b = ${open}; b.click(); await until(() => !b.isConnected);
    return [q('#addNote textarea').value, q('#noteAlone').checked]`);
  assert.deepEqual(typed, ['en cours', true]);
  assert.equal((await read()).length, 2);
  await page(`const b = ${open}; b.click(); await until(() => !b.isConnected)`);
  assert.equal((await read()).length, 1);
});

test('one dream for certain people: its own box, kept with the draft and saved with the form', { skip }, async () => {
  await share();
  await visit(`${site}/?b#edit=${dream.id}`, '#dreamForm');
  await page(`q('#a-some').click(); const m = q('#some [data-id=m-fanny]'); if (!m.closest('details').open) q('summary', m.closest('details')).click(); m.click();
    (await until(() => ${BOX})).click(); const g = await until(() => q('dialog[open]')); q('dialog [value=all]').click(); q('dialog [value=yes]').click(); await until(() => !q('dialog'))`);
  await visit(`${site}/?c#edit=${dream.id}`, '#dreamForm');
  assert.deepEqual(await page(`return [q('#a-some').checked, ${BOX}.checked]`), [true, true], 'the draft');
  await page(`q('.journals').scrollIntoView({ block: 'center' })`);
  await shot('form');
  await page("q('#dreamForm .btn:not([type=button])').click(); await until(() => location.hash.startsWith('#d='))");
  assert.deepEqual(await read(), ['Écrit <b>avant</b>']);
  // Saved again for something else, it stays.
  await visit(`${site}/?d#edit=${dream.id}`, '#dreamForm');
  await page(
    "type('#why', 'Le vent'); q('#dreamForm .btn:not([type=button])').click(); await until(() => location.hash.startsWith('#d='))",
  );
  assert.deepEqual(await read(), ['Écrit <b>avant</b>']);
  await call('jules', 'PUT', '/dreams/' + dream.id, { audience: 'list', shares: [] });
});

test('in every language it fits a phone, the reader’s page too', { skip }, async () => {
  await share('all');
  const wide = 'document.documentElement.scrollWidth',
    said = new Set();
  for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
    await speak(lang);
    await visit(`${site}/?${lang}#share`, '#with [data-journal]');
    const r = await page(`const a = [${wide}, q('.journals legend').textContent]; ${BOX}.click(); await settled(); ${BOX}.click();
      const g = await until(() => q('dialog[open]')); a.push(g.scrollWidth <= g.clientWidth); q('dialog [value=""]').click(); await until(() => !q('dialog')); return a`);
    assert.deepEqual([r[0], r[2]], [375, true], lang);
    said.add(r[1]);
    await share('all');
    await visit(`${site}/?2${lang}#d=${dream.id}`, '#noteTo');
    assert.equal(await page(`return ${wide}`), 375, lang);
    await visit(`${site}/?3${lang}#as=m-fanny&d=${dream.id}`, 'h1');
    assert.deepEqual(
      await page(`return [${wide}, document.querySelectorAll('.note .text').length, !!q('[data-alone], #addNote')]`),
      [375, 1, false],
      lang,
    );
    if (lang === 'fr') {
      await page("q('.note').scrollIntoView({ block: 'center' })");
      await shot('reader');
    }
  }
  assert.equal(said.size, 12);
});
