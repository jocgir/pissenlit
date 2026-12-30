// Under « Why this dream? », who can read it: said of a new dream and of one already there, to a screen reader too, in every
// language on a phone; and true, for someone the list is shared with.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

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
    since: UNKNOWN,
    audience: 'list',
    why: 'Pour le vent',
  });
  await call('jules', 'PUT', '/dreams/' + dream.id, { steps: [{ text: 'Le billet', done: false }] });
  await call('jules', 'POST', `/dreams/${dream.id}/notes`, { text: 'Pour moi seul' });
  await call('jules', 'PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  app?.stop();
});

test('it is true: who sees the dream has the text and the steps, never the journal', { skip }, async () => {
  const [{ id }] = await call('fanny', 'GET', '/shared');
  const d = (await call('fanny', 'GET', '/shared/' + id)).dreams[0];
  assert.deepEqual([d.why, d.steps[0].text], ['Pour le vent', 'Le billet']);
  assert.doesNotMatch(JSON.stringify(d), /moi seul/);
});

test('said under the field, in every language, on a phone', { skip }, async () => {
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', '')),
    said = new Set();
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    for (const hash of ['new', 'edit=' + dream.id]) {
      await visit(`${site}/?${lang}#${hash}`, '#why');
      const r =
        await page(`const e = q('#why'), p = document.getElementById(e.getAttribute('aria-describedby')); p.scrollIntoView({ block: 'center' });
        return [p.textContent, e.nextElementSibling === p, p.scrollWidth <= p.clientWidth, document.documentElement.scrollWidth]`);
      assert.deepEqual(r.slice(1), [true, true, 375], `${lang} ${hash}`);
      said.add(r[0]);
      if (process.env.SHOTS && lang === 'fr')
        writeFileSync(`${process.env.SHOTS}/why-${hash.slice(0, 3)}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
    }
  }
  assert.equal(said.size, 2 * langs.length);
});
