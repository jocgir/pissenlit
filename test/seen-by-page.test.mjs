// « See as… » and the locked categories opened to someone, in a Chrome without a window: what the preview shows is compared with
// what the guest reads, signed in as themselves; whose it is, told by ids alone; the garden closed, hidden, closing; and what is
// asked of the server meanwhile. Run: npm test (SHOTS=<folder> keeps pictures of the pages)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import './keys.mjs';
import { cdp, page, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { Ring } from '../src/ui/garden/ring.ts';
import { acceptInvite, createGarden, openInvite, guestKey, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  HERS = 'un sentier dans la brume du matin',
  none = { get: () => 0, set: () => {} },
  year = y => ({ kind: 'year', at: String(y), about: null });
let app, site, ring;
/** The gardens, by what they are for here; the entries, by title. */
const G = {},
  E = {};
const wire = who => {
  const send = async (method, path, body, token) => {
    const r = await fetch(app.base + '/api' + path, {
      method,
      headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
      body,
    });
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (r.ok) return bytes;
    throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()));
  };
  return {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  };
};
const J = wire('jules');
/** A picture of its own, from one colour to another. */
function picture([r, g, b], [r2, g2, b2]) {
  const w = 480,
    h = 360,
    raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      raw.set(
        [
          [r, r2],
          [g, g2],
          [b, b2],
        ].map(([a, z]) => a + ((z - a) * y) / h),
        y * (w * 3 + 1) + 1 + x * 3,
      );
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      part('IHDR', head),
      part('IDAT', deflateSync(raw)),
      part('IEND', Buffer.alloc(0)),
    ]),
  );
}
const made = '2026-01-02T03:04:05.000Z';
const plain = (title, y = 2010) => ({ title, text: '', since: year(y), status: 'someday', created: made });
/** One that has everything, with what its owner alone reads: a journal, a place among the priorities, where it comes from. */
const FULL = {
  title: 'Danser sous la pluie',
  text: 'Pieds nus, au milieu de la rue.',
  since: { kind: 'day', at: '2001-06-02', about: null },
  status: 'done',
  url: 'https://exemple.test/pluie',
  due: 'avant mes quarante ans',
  dueOn: { kind: 'year', at: '2024', about: null },
  doneOn: '2022-07-14',
  thanks: 'une averse',
  memory: 'Trempés, et on riait.',
  times: [{ id: 'fois-2', on: '2024-08', thanks: 'Camille', memory: 'Encore mieux.' }],
  again: true,
  steps: [
    { text: 'Attendre une averse', done: true },
    { text: 'Enlever ses souliers', done: false },
  ],
  notes: [{ id: 'n1', text: 'JOURNAL-SECRET', created: made }],
  odds: { theme: 'weather', level: 4 },
  oddsShown: true,
  rank: 'V',
  moved: 'PROVENANCE-SECRETE',
  created: made,
};

before(async () => {
  if (skip) return;
  await buildUi();
  // Fanny and Max each have a place in both groups; « Fanny » is also the name of someone else.
  app = await startApp(
    ['jules', 'fanny', 'max', 'autre', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('PH','Chorale',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW), ('m-autre','PG','Fanny','autre@exemple.test',NULL,0,1,0,$NOW),
      ('m-jules2','PH','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny2','PH','Fanny B.','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max2','PH','Max','max@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny'), ('m-jules2','m-max2');`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  for (const [title, y] of [
    ['Voir les baleines', 2003],
    ['Planter un chêne', 2012],
  ])
    await J.call('POST', '/dreams', { title, category: 'travel', since: year(y), audience: 'list' });
  await J.call('PUT', '/list', { shares: ['m-fanny', 'm-max', 'm-autre'].map(id => ({ kind: 'member', id })) });
  const root = await createGarden(J, none, PASS, newCode(), { name: 'Sous la pluie', drawing: 'summit' });
  const photos = [
    {
      is: picture([40, 90, 160], [150, 200, 220]),
      credit: { author: 'Camille Roy', license: 'CC BY 4.0', source: 'https://exemple.test/p1' },
    },
    { is: picture([20, 60, 90], [90, 160, 170]) },
    { is: picture([240, 150, 60], [250, 215, 140]), memory: true },
    { is: picture([170, 80, 120], [250, 190, 160]), memory: true, time: 'fois-2' },
  ];
  E.full = await root.save(null, 0, FULL, photos);
  E.next = await root.save(
    null,
    0,
    {
      ...plain('Apprendre à siffler', 2008),
      text: 'Comme un merle.',
      status: 'planned',
      dueOn: { kind: 'year', at: '2031', about: null },
      steps: FULL.steps,
      notes: FULL.notes,
      odds: { theme: 'weather', level: 2 },
      oddsShown: true,
    },
    [{ is: picture([60, 120, 70], [190, 215, 140]) }],
  );
  // How likely it is, not shown: not a word of it to anyone else.
  E.quiet = await root.save(
    null,
    0,
    { ...plain('Dormir dans un arbre', 2015), odds: { theme: 'weather', level: 1 }, notes: FULL.notes, rank: 'B' },
    [],
  );
  E.gone = await root.save(null, 0, plain('Rêve effacé'), []);
  await root.remove(E.gone, 1);
  ring = await Ring.open(root);
  G.hers = root;
  for (const [k, name] of [
    ['max', 'Carnet de Max'],
    ['mail', 'Lettres'],
    ['wait', 'Le grand saut'],
    ['mine', 'À personne'],
  ]) {
    G[k] = await ring.add({ name, drawing: 'sprout' });
    E[k] = await G[k].save(null, 0, plain('Dedans : ' + name), []);
  }
  const open = async (who, g, whom, pass) => {
    const code = await g.invite(whom),
      w = wire(who),
      v = (await readGardens(w, g.id)).others.find(o => o.id === g.id);
    if (whom.email) await guestKey(w, none, v, await openInvite(v, code), { passphrase: pass }, code);
    else await acceptInvite(w, none, v, code, pass);
  };
  await open('fanny', G.hers, { member: 'm-fanny' }, HERS);
  await open('max', G.max, { member: 'm-max2' }, HERS);
  // Called by the very name of someone else: it proves nothing.
  await ring.call(G.mail, 'Fanny');
  await open('lea', G.mail, { email: 'lea@exemple.test' }, HERS);
  await G.wait.invite({ member: 'm-fanny' });
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  // Nothing turns by itself: what is compared stands still.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await as('jules');
});
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: 't-' + who, url: site });
const shot = async name => {
  if (!process.env.SHOTS) return;
  await sleep(300);
  writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
let n = 0;
/** Opens an address as a new page, which notes what it asks of the server. */
async function goTo(hash, ...ready) {
  await visit(`${site}/?${++n}#${hash}`, ...ready);
  await page(`window.sent = performance.getEntriesByType('resource').filter(e => e.name.includes('/api/')).map(e => 'GET ' + new URL(e.name).pathname);
    const f = window.fetch; window.fetch = (u, o) => { sent.push((o?.method ?? 'GET') + ' ' + new URL(u, location.href).pathname); return f(u, o); }`);
}
const enter = pass => `type('#gPass', ${JSON.stringify(pass)}); q('#gOpen .btn').click(); `;
/** The preview of someone, the garden opened from its line. */
async function preview(id, then = "await until(() => q('[data-shut]') && !q('dialog') && q('#results > *') && !q('#apart button'));") {
  await goTo('as=' + id, '#apart .btn');
  await page(`q('#apart .btn').click(); await until(() => q('dialog #gPass')); ${enter(PASS)} ${then}`);
}
const apart = () => page("return q('#apart')?.innerText.replace(/\\s+/g, ' ').trim() ?? null");
const all =
  'JSON.stringify([document.documentElement.outerHTML, document.title, history.state, { ...localStorage }, { ...sessionStorage }])';
/** What a part of the page is, to the letter; each decrypted picture as what it holds, and an address without whose page it is on. */
const exact = `window.exact = async (s, photos) => {
  await until(() => [...document.querySelectorAll(s + ' img[src^="blob:"]')].length >= photos); await settled(); await wait(100);
  let html = q(s).outerHTML;
  for (const [u] of html.matchAll(/blob:[^"]+/g)) {
    const h = await crypto.subtle.digest('SHA-256', await (await fetch(u)).arrayBuffer());
    html = html.replaceAll(u, 'photo:' + [...new Uint8Array(h)].slice(0, 8).join('.'));
  }
  return html.replace(/#(as|g)=[^&"]+(&amp;|&)/g, '#');
};`;
/** The place of the reactions without the button, which the preview never has: hidden when nothing else is there. */
const NO_BUTTON =
  "{ const x = q('#reactions'); x.querySelector('[data-react-to]')?.remove(); x.removeAttribute('hidden'); x.hidden = !x.childElementCount; }";
/** What is read of the category and of each of its dreams, as text and to the letter; one is on the category's page. */
async function reading() {
  const out = await page(`${exact} await until(() => entry('Danser sous la pluie'));
    return { h1: q('h1').textContent, wrong: [...document.querySelectorAll('main [role="alert"]')].map(e => e.innerText), order: q('#order').innerHTML, list: await exact('#results', 2), title: document.title };`);
  out.dreams = {};
  for (const [t, photos] of [
    ['Danser sous la pluie', 1],
    ['Apprendre à siffler', 1],
    ['Dormir dans un arbre', 0],
  ])
    out.dreams[t] =
      await page(`(await until(() => entry(${JSON.stringify(t)}))).click(); window.write ??= []; await until(() => q('h1')?.textContent === ${JSON.stringify(t)} && q('.dream')); await settled();
      // Its discussion and the button to react apart: one of them writes and reacts there (garden-talk-page, garden-reactions-page).
      write.push(!!q('#say'), !!q('#reactions [data-react-to]')); q('#talk').remove(); ${NO_BUTTON}
      const r = { is: await exact('.dream', ${photos}), where: q('#where').textContent, says: q('.dream').innerText, own: document.querySelectorAll('.dream :is(form, input:not(:disabled), .file, [data-inplace]), #remove, #done, #again, #reactions *, #addNote, .arrange').length };
      history.back(); await until(() => q('#order')?.innerHTML); return r;`);
  out.write = await page('return write');
  return out;
}

test('the category and its dreams are to the letter what the guest reads on their own page', { skip }, async () => {
  await preview('m-fanny');
  await page("q('#apart .tile').click(); await until(() => entry('Danser sous la pluie'))");
  const manage = await page(
    'return document.querySelectorAll(\'a[href^="#garden"], #gNotes, a[href^="#new"], [data-mine], [data-grip]\').length',
  );
  const mine = await reading();
  await as('fanny');
  await goTo('g=' + G.hers.id, '#gPass');
  await page(enter(HERS));
  const theirs = await reading();
  await shot('07-page-de-l-invitee');
  assert.deepEqual(
    [mine.write, theirs.write],
    [
      [false, false, false, false, false, false],
      [true, true, true, true, true, true],
    ],
  );
  assert.deepEqual({ ...mine, write: null }, { ...theirs, write: null });
  assert.equal(manage, 0);
  const full = mine.dreams['Danser sous la pluie'];
  for (const words of ['Pieds nus', 'exemple.test/pluie', 'Camille', 'Encore mieux', 'Trempés', 'Attendre une averse'])
    assert.ok(full.says.includes(words), words);
  assert.match(mine.dreams['Apprendre à siffler'].is, /class="odds given"/);
  assert.doesNotMatch(mine.dreams['Dormir dans un arbre'].is, /class="odds/);
  for (const d of Object.values(mine.dreams)) {
    assert.equal(d.own, 0);
    assert.doesNotMatch(d.is, /SECRET|Journal/i);
  }
  assert.doesNotMatch(mine.list, /Rêve effacé/);
});

test('an age is what its guest reads, with the year that was saved: never worked out from my date of birth, nor that date', {
  skip,
}, async () => {
  const BORN = '1982-02-28',
    title = 'Traverser un lac gelé',
    born = (who, date) => app.sql('PL', `UPDATE accounts SET birth_date=${date ? `'${date}'` : 'NULL'} WHERE id='acc-${who}'`),
    dream = `(await until(() => entry(${JSON.stringify(title)}))).click(); await until(() => q('h1')?.textContent === ${JSON.stringify(title)} && q('.dream')); await settled(); q('#talk').remove(); ${NO_BUTTON}`,
    read = `${exact} ${dream} return { is: await exact('.dream', 0), says: q('.dream').innerText, all: ${all} };`,
    both = async () => {
      await as('jules');
      await preview('m-max');
      const mine = await page("q('#apart .tile').click(); " + read);
      await as('max');
      await goTo('g=' + G.max.id, '#gPass');
      const theirs = await page(enter(HERS) + read);
      assert.deepEqual([mine.is, mine.says], [theirs.is, theirs.says]);
      nothingOf([BORN, '1950-05-05'], [mine.all, theirs.all]);
      // The year alone, in what is read: an id may have four such figures.
      assert.doesNotMatch(mine.says, /1950/);
      return mine.says;
    };
  // Saved for someone born in 1980; my date was changed since, in another app, and the guest has one too.
  await G.max.load();
  const id = await G.max.save(
    null,
    0,
    { ...plain(title), since: { kind: 'age', at: '1988', age: 8 }, dueOn: { kind: 'age', at: '2090', age: 110 } },
    [],
  );
  born('jules', BORN);
  born('max', '1950-05-05');
  try {
    const before = await both();
    for (const x of [/8 ans/, /1988/, /110 ans/, /2090/]) assert.match(before, x);
    assert.doesNotMatch(before, /1990|2092/);
    // My own page works them out from my date as it is now, and has them saved: then both follow.
    await as('jules');
    await goTo('c=garden', '#gPass');
    await page(`${enter(PASS)} await until(() => q('[data-shut]'))`);
    for (let i = 0; i < 40 && G.max.entries.get(id).content.since.at !== '1990'; i++) {
      await sleep(250);
      await G.max.load();
    }
    const after = await both();
    for (const x of [/8 ans/, /1990/, /110 ans/, /2092/]) assert.match(after, x);
    assert.doesNotMatch(after, /1988|2090/);
  } finally {
    born('jules', null);
    born('max', null);
    await G.max.load();
    await G.max.remove(id, G.max.entries.get(id).version);
  }
});

test("what does not open is told as on the guest's page, without a button; a deleted one that does not is not", { skip }, async () => {
  const both = async () => {
    const wrong =
      "await until(() => entry('Danser sous la pluie')); return [[...document.querySelectorAll('main [role=\"alert\"]')].map(e => e.innerText), document.querySelectorAll('main [role=\"alert\"] button').length, document.querySelectorAll('#results li, #results .list > *').length]";
    await as('jules');
    await preview('m-fanny');
    const mine = await page("q('#apart .tile').click(); " + wrong);
    await as('fanny');
    await goTo('g=' + G.hers.id, '#gPass');
    return [mine, await page(enter(HERS) + wrong)];
  };
  const change = (id, by) => app.sql('DB', `UPDATE dream_garden_entries SET version=version+${by} WHERE id='${id}'`);
  change(E.gone, 7);
  change(E.quiet, 7);
  try {
    const [mine, theirs] = await both();
    assert.deepEqual(mine, theirs);
    assert.deepEqual([mine[0].length, mine[1]], [1, 0]);
    assert.match(mine[0][0], /^1 entrée ne s'ouvre pas/);
    change(E.quiet, -7);
    const [now, then] = await both();
    assert.deepEqual([now, then[0]], [then, []]);
  } finally {
    app.sql('DB', `UPDATE dream_garden_entries SET version=1 WHERE id='${E.quiet}'`);
    change(E.gone, -7);
  }
});

test('the garden open: theirs, apart from the list, and those they were invited to; of the others, nothing', { skip }, async () => {
  await goTo('', '.tiles');
  await page(
    `q('.tile[href="#c=garden"]').click(); await until(() => q('#gPass')); ${enter(PASS)} await until(() => q('[data-shut]') && q('.tiles')); await settled()`,
  );
  const usual = await page('return sent');
  await preview('m-fanny');
  await page('await settled()');
  await shot('01-jardin-ouvert');
  const home = await apart();
  assert.match(home, /Catégories verrouillées ouvertes à Fanny .*« Partagées avec moi ».* Sous la pluie .*3 rêves/);
  assert.match(home, /Le grand saut · Fanny a une invitation, pas encore acceptée/);
  assert.match(home, /à une adresse courriel n'est pas montré ici/);
  assert.doesNotMatch(home, /Max|Lettres|personne|Dedans|Aucune/);
  const r = await page(`const said = ${all}, list = q('#results').innerText, hero = q('.hero').innerText, sent = window.sent;
    type('#q', 'pluie'); await wait(50); const found = document.querySelectorAll('#results .list a').length;
    await go('as=m-fanny&all', '#by'); return { said, list, hero, found, sent, all: q('main').innerText };`);
  assert.doesNotMatch(r.said, /Carnet de Max|Lettres|À personne|Dedans|m-max2/);
  assert.match(r.hero, /2 graines/);
  assert.equal(r.found, 0);
  for (const s of [r.list, r.all]) assert.doesNotMatch(s, /Sous la pluie|Danser/);
  // What is asked: only reads, of the kinds that the home page asks for once open, and what this page is about.
  const kind = s => s.replace(/(\/garden\/)[\w-]+/, '$1:id').replace(/(photos?\/).*/, '$1:photo'),
    ids = s => /\/garden\/([\w-]+)/.exec(s)?.[1],
    kinds = new Set(r.sent.map(kind)),
    more = [...kinds].filter(k => !usual.map(kind).includes(k));
  assert.deepEqual(more.sort(), ['GET /api/guests', 'GET /api/list/as/m-fanny', 'GET /api/partners', 'GET /api/share-options']);
  assert.equal(r.sent.filter(s => s.endsWith('/partners')).length, 1);
  assert.ok(r.sent.filter(ids).every(s => usual.some(u => ids(u) === ids(s))));
  // One picture for its tile, of this category alone.
  assert.deepEqual(r.sent.filter(s => /\/photos?\//.test(s)).map(ids), [G.hers.id]);
});

test('the same person by their other place; another one of the same name; someone else', { skip }, async () => {
  await preview('m-fanny2');
  const other = await apart();
  assert.match(other, /ouvertes à Fanny B\. .* Sous la pluie .*Le grand saut · Fanny B\. a une invitation/);
  await preview('m-autre');
  const same = await apart();
  assert.match(same, /^Ce que vous avez ouvert à une adresse courriel/);
  assert.doesNotMatch(await page(`return ${all}`), /Sous la pluie|Le grand saut|Lettres/);
  await preview('m-max');
  assert.match(await apart(), /ouvertes à Max .* Carnet de Max .*1 rêve/);
  assert.doesNotMatch(await page(`return ${all}`), /Sous la pluie|Le grand saut|Lettres/);
  // By its address, what is open to another one is not there.
  const r = await page(`location.hash = 'as=m-max&d=${E.full}'; await until(() => q('main .card h1')); return q('main').innerText`);
  assert.doesNotMatch(r, /pluie/);
});

test('closed: the same line for everyone; hidden, or by the secret link, nothing', { skip }, async () => {
  const said = [];
  for (const id of ['m-fanny', 'm-max', 'm-autre']) {
    await goTo('as=' + id, '#apart .btn');
    said.push(await page("return q('#apart').innerHTML"));
    if (id === 'm-fanny') {
      await shot('04-jardin-ferme');
      const r = await page('await settled(); return sent');
      assert.ok(!r.some(s => /garden|partners/.test(s)), r.join());
    }
  }
  assert.equal(new Set(said).size, 1);
  assert.match(said[0], /Il y a peut-être plus à voir ici/);
  const { link } = await J.call('PUT', '/list/link', { on: true });
  assert.ok(link);
  await goTo('as=link', '.tiles');
  assert.equal(await apart(), null);
  // Open, no more; nor by an address of a locked category or of its dream.
  await goTo('', '.tiles');
  const open =
    await page(`q('.tile[href="#c=garden"]').click(); await until(() => q('#gPass')); ${enter(PASS)} await until(() => q('[data-shut]') && q('.tiles'));
    await go('as=link', '.seeing'); await settled(); const home = q('main').innerText; location.hash = 'as=link&d=${E.full}'; await until(() => q('main .card h1')); return home + q('main').innerText;`);
  assert.doesNotMatch(open, /pluie|verrouillée|jardin|Danser/i);
  await J.call('PUT', '/list/link', { on: false });
  await J.call('PUT', '/list', { hideGarden: true });
  try {
    await goTo('as=m-fanny', '.tiles');
    await page('await settled()');
    assert.equal(await apart(), '');
    // A dream of it says no more than one that never was.
    const texts = [];
    for (const d of [E.full, 'jamais-vu']) {
      await goTo('as=m-fanny&d=' + d, 'main .card h1');
      texts.push(await page("return q('main').innerText"));
    }
    assert.equal(texts[0], texts[1]);
  } finally {
    await J.call('PUT', '/list', { hideGarden: false });
  }
});

test('closing takes all of it away, wherever one is; its address opens the door, and says nothing', { skip }, async () => {
  const nothing = async what => {
    const r = await page(`await settled(); return ${all}`);
    nothingOf(['Sous la pluie', 'Danser', 'siffler', 'Dormir dans', 'Le grand saut', 'blob:', 'garden:', 'garden%3A'], r, what);
  };
  // On the page of the person: the line is back.
  await preview('m-fanny');
  await page("q('[data-shut]').click(); await until(() => q('#apart .btn'))");
  await nothing('home');
  // On the category: its door, at an address that names no other; open again, it is there.
  await preview('m-fanny');
  await page(
    "q('#apart .tile').click(); await until(() => entry('Danser sous la pluie')); q('[data-shut]').click(); await until(() => q('#gPass'))",
  );
  await nothing('category');
  assert.equal(await page('return location.hash'), '#as=m-fanny&c=garden');
  await page(`${enter(PASS)} await until(() => entry('Danser sous la pluie') && q('.seeing'))`);
  await shot('02-categorie');
  // From one dream to the next, then closed.
  const where =
    await page(`entry('Danser sous la pluie').click(); await until(() => q('.dream')); const a = q('#where').firstChild.textContent;
    q('[data-way="1"]').click(); await until(() => q('h1').textContent === 'Apprendre à siffler' && q('.dream')); const b = q('#where').firstChild.textContent; await wait(300);
    const title = document.title; q('[data-shut]').click(); await until(() => q('#gPass')); return [a, b, title, location.hash]`);
  assert.deepEqual(where, ['1 sur 3', '2 sur 3', 'Pissenlit', '#as=m-fanny&d=' + E.next]);
  await nothing('dream');
  // The keys lead nowhere behind the door.
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
  assert.equal(await page('await wait(100); return location.hash'), '#as=m-fanny&d=' + E.next);
  await page(`${enter(PASS)} await until(() => q('h1').textContent === 'Apprendre à siffler' && q('.seeing'))`);
  // On another visit: the same door for a dream of it as for one that never was.
  const doors = [];
  for (const d of [E.full, 'jamais-vu']) {
    await goTo('as=m-fanny&d=' + d, '#gPass');
    doors.push(await page("return q('main').innerHTML"));
  }
  assert.equal(doors[0], doors[1]);
  await page(`${enter(PASS)} await until(() => q('main .card h1'))`);
});

test('nothing open to them is said when it is sure, and only then', { skip }, async () => {
  app.sql('DB', `DELETE FROM dream_garden_guests WHERE garden='${G.mail.id}'`);
  await preview('m-autre');
  await shot('06-rien-d-ouvert');
  assert.equal(await apart(), "Aucune de vos catégories verrouillées n'est ouverte à Fanny.");
  // The groups say another partner since: whose the other place is, nothing tells.
  app.sql('PL', 'DELETE FROM partners');
  await preview('m-fanny2');
  assert.equal(await apart(), '');
  await preview('m-fanny');
  assert.match(await apart(), /Sous la pluie/);
  app.sql('PL', "INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny'), ('m-jules2','m-max2')");
  // The invitation is over.
  app.sql('DB', `UPDATE dream_garden_guests SET expires='2026-01-01T00:00:00.000Z' WHERE garden='${G.wait.id}'`);
  await preview('m-fanny');
  assert.match(await apart(), /Le grand saut · L'invitation pour Fanny a expiré/);
  app.sql('DB', `UPDATE dream_garden_guests SET expires='2999-01-01T00:00:00.000Z' WHERE garden='${G.wait.id}'`);
  // No longer in the group she was invited from: she sees nothing of it, and it is not said to be hers.
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-fanny'");
  await preview('m-fanny2');
  assert.doesNotMatch(await apart(), /Sous la pluie|Le grand saut/);
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-fanny'");
});

test('on a phone, in every language, light and dark; the keyboard is where the button was', { skip }, async () => {
  for (const lang of ['de', 'en', 'es', 'fr', 'hi', 'ht', 'it', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await goTo('as=m-fanny', '#apart .btn');
    assert.equal(await page('return document.documentElement.scrollWidth'), 375, lang);
  }
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await preview('m-fanny');
  const r =
    await page(`await until(() => q('#apart .tile img').src.startsWith('blob:')); await until(() => document.activeElement === q('#apart h2'));
    return [document.documentElement.scrollWidth, document.querySelectorAll('#apart .lock').length, q('#apart .tile small').textContent]`);
  assert.deepEqual(r, [375, 2, 'Verrouillée · 3 rêves']);
  if (!process.env.SHOTS) return;
  await page("q('#apart .notice').scrollIntoView({ block: 'center' })");
  await shot('05-invitation-en-attente');
  await page(
    "q('#apart .tile').click(); (await until(() => entry('Danser sous la pluie'))).click(); await until(() => q('#big img[src^=\"blob:\"]')); scrollTo(0, 0)",
  );
  await shot('03-reve');
  await cdp('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  });
  await page("location.hash = 'as=m-fanny'; await until(() => q('#apart .tile img')?.src.startsWith('blob:')); scrollTo(0, 0)");
  await shot('08-sombre');
});

/** Whether anything of the garden is left anywhere on the page. */
const clean = async what =>
  nothingOf(
    ['Sous la pluie', 'Danser', 'siffler', 'Dormir dans', 'Le grand saut', 'blob:', 'garden:', 'garden%3A'],
    await page(`await settled(); return ${all}`),
    what,
  );
/** Later, for the page: what it read is no longer fresh. */
const LATER = 'const clock = Date.now; Date.now = () => clock() + 25_000;';

test('closed by its delay, or when signing out, nothing is left; nor by an answer that comes after', { skip }, async () => {
  const delay = `localStorage.setItem('pissenlit-garden-delay', '5'); dispatchEvent(new StorageEvent('storage', { key: 'pissenlit-garden-delay' }));
    const real = Date.now; Date.now = () => real() + 6 * 60_000; dispatchEvent(new Event('wheel')); Date.now = real;`;
  for (const where of ['home', 'category', 'dream']) {
    await preview('m-fanny');
    if (where !== 'home') await page("q('#apart .tile').click(); await until(() => entry('Danser sous la pluie'))");
    if (where === 'dream') await page("entry('Danser sous la pluie').click(); await until(() => q('.dream')); await settled()");
    await page(`${delay} await until(() => !q('[data-shut]'))`);
    await clean(where);
  }
  // A photo on its way.
  await goTo('as=m-fanny', '#apart .btn');
  await page(`hold('/photos/'); q('#apart .btn').click(); await until(() => q('dialog #gPass')); ${enter(PASS)} await until(() => q('#apart .tile')); await asked('/photos/');
    q('[data-shut]').click(); await until(() => q('#apart .btn')); free('/photos/'); await wait(100)`);
  await clean('photo');
  // Who is who, for one person, while another one is looked at; then once closed.
  for (const then of [
    "location.hash = 'as=m-autre'; await until(() => q('.seeing') && location.hash === '#as=m-autre')",
    "q('[data-shut]').click()",
  ]) {
    await goTo('as=m-fanny2', '#apart .btn');
    await page(
      `hold('/partners'); q('#apart .btn').click(); await until(() => q('dialog #gPass')); ${enter(PASS)} await asked('/partners'); ${then}; await wait(100); free('/partners'); await wait(100)`,
    );
    await clean(then);
  }
});

test('a place joined since is not denied', { skip }, async () => {
  await preview('m-fanny2');
  assert.match(await apart(), /Sous la pluie/);
  app.sql('PL', "INSERT INTO groups (id,name,created,created_by) VALUES ('PZ','Club',datetime('now'),'acc-jules')");
  app.sql(
    'PL',
    "INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES ('m-jules3','PZ','Jules','jules@exemple.test',NULL,1,1,0,datetime('now')), ('m-fanny3','PZ','Fanny C.','fanny@exemple.test',NULL,0,1,0,datetime('now'))",
  );
  await page(
    `${LATER} location.hash = ''; await until(() => q('.to-who')); await settled(); location.hash = 'as=m-fanny3'; await until(() => q('.seeing')?.innerText.includes('Fanny C.')); await settled()`,
  );
  assert.match(await apart(), /ouvertes à Fanny C\. .*Sous la pluie/);
  // Without an answer, nothing is denied either.
  await goTo('as=m-fanny3', '#apart .btn');
  await page(`const f = window.fetch; window.fetch = (u, o) => String(u).endsWith('/partners') ? Promise.reject(new TypeError('cut')) : f(u, o);
    q('#apart .btn').click(); await until(() => q('dialog #gPass')); ${enter(PASS)} await until(() => q('[data-shut]') && !q('dialog') && q('#results > *') && !q('#apart button')); await settled()`);
  assert.equal(await apart(), '');
});

test('the preview does not wait for my own list: the line comes after, and moves nothing', { skip }, async () => {
  const slow = `const f = window.fetch; let go; const till = new Promise(r => (go = r)); window.fetch = async (u, o) => { if (String(u).endsWith('/api/list')) await till; return f(u, o); };`;
  await goTo('shared', 'main');
  const r = await page(`await settled(); ${slow} location.hash = 'as=m-fanny'; await until(() => q('.seeing') && q('#results .tile'));
    const before = q('#apart').innerHTML, tile = q('#results .tile'), at = tile.getBoundingClientRect().top; tile.focus({ preventScroll: true });
    go(); await until(() => q('#apart .btn')); return [before, tile.isConnected && tile.getBoundingClientRect().top - at, document.activeElement === tile, scrollY]`);
  assert.deepEqual(r, ['', 0, true, 0]);
  // On another page meanwhile, nothing comes.
  await goTo('shared', 'main');
  const n = await page(
    `await settled(); ${slow} location.hash = 'as=m-fanny'; await until(() => q('#results .tile')); location.hash = 'as=link'; await until(() => location.hash === '#as=link' && !q('#apart') && q('main')); go(); await settled(); return document.querySelectorAll('#apart, .notice').length`,
  );
  assert.equal(n, 0);
});

test('the garden opened from the line under the list: what it adds is on the screen', { skip }, async () => {
  await goTo('shared', 'main');
  const r = await page(`await settled(); const f = window.fetch; let go; const till = new Promise(r => (go = r));
    window.fetch = async (u, o) => { if (String(u).endsWith('/api/list')) await till; return f(u, o); };
    document.head.append(Object.assign(document.createElement('style'), { textContent: '#results { min-height: 3000px }' }));
    location.hash = 'as=m-fanny'; await until(() => q('#results .tile')); await wait(400); go(); const b = await until(() => q('#results + #apart .btn'));
    b.scrollIntoView({ block: 'end' }); const was = scrollY; b.click(); await until(() => q('dialog #gPass')); ${enter(PASS)}
    await until(() => q('#apart .tile') && document.activeElement.matches('#apart > *')); await wait(100);
    const { top, bottom } = document.activeElement.getBoundingClientRect(); return [was > 0, top >= 0 && bottom <= innerHeight]`);
  assert.deepEqual(r, [true, true]);
});

test('my own list grows old while the preview is on its way: the line is there all the same', { skip }, async () => {
  await goTo('as=m-fanny', '#apart .btn');
  await page(`await settled(); const f = window.fetch; let go; const till = new Promise(r => (go = r));
    window.fetch = async (u, o) => { if (String(u).endsWith('/list/as/m-max')) await till; return f(u, o); };
    location.hash = 'as=m-max'; await wait(400); const now = Date.now.bind(Date); Date.now = () => now() + 21000; go();
    await until(() => q('.seeing')?.innerText.includes('Max') && q('#apart .btn'))`);
});

test('hidden on another device, the garden is no longer spoken of once the list is read again', { skip }, async () => {
  await goTo('as=m-fanny', '#apart .btn');
  await J.call('PUT', '/list', { hideGarden: true });
  try {
    await page(`${LATER} location.hash = 'as=m-max'; await until(() => q('.seeing')?.innerText.includes('Max')); await settled()`);
    assert.equal(await apart(), '');
  } finally {
    await J.call('PUT', '/list', { hideGarden: false });
  }
});

test('ended on another device while going from one dream to the next, the dream goes', { skip }, async () => {
  await preview('m-fanny');
  await page("q('#apart .tile').click(); (await until(() => entry('Danser sous la pluie'))).click(); await until(() => q('.dream'))");
  app.sql('DB', `UPDATE dream_garden_guests SET ended='2026-01-01T00:00:00.000Z' WHERE garden='${G.hers.id}'`);
  try {
    await page(`${LATER} q('[data-way="1"]').click(); await until(() => q('main .card h1'))`);
    assert.doesNotMatch(await page('return document.body.innerText'), /siffler|Danser|Sous la pluie/);
  } finally {
    app.sql('DB', `UPDATE dream_garden_guests SET ended=NULL WHERE garden='${G.hers.id}'`);
  }
});

test('a long name without a space keeps to the page', { skip }, async () => {
  const name = 'M'.repeat(40);
  for (const g of [G.wait, G.hers]) {
    await g.load();
    await g.describe({ name, drawing: 'sprout' });
  }
  await preview('m-fanny');
  const r =
    await page(`const w = () => document.documentElement.scrollWidth, home = w(); q('#apart .tile').click(); await until(() => entry('Danser sous la pluie')); const c = w();
    entry('Danser sous la pluie').click(); await until(() => q('.dream')); return [home, c, w()]`);
  assert.deepEqual(r, [375, 375, 375]);
});

test('whom it is open to is changed here: the preview follows at once, and affirms nothing without an answer', { skip }, async () => {
  /** On the page of one of them that says whom it is open to; the clock stands still, so that nothing is read again for its age. */
  const at = (name, then) =>
      page(`window.confirm = () => true; window.still ??= Date.now(); Date.now = () => still;
    location.hash = ''; const tile = await until(() => [...document.querySelectorAll('#results .tile')].find(e => e.innerText.includes(${JSON.stringify(name)})));
    location.hash = 'garden=' + new URLSearchParams(tile.hash.slice(1)).get('c') + '&step=guest'; await until(() => q('#gGuest .btn')); ${then}`),
    see = async () => {
      await page("location.hash = 'as=m-max'; await until(() => q('.seeing') && q('#apart')); await settled()");
      return apart();
    };
  await preview('m-max');
  assert.match(await apart(), /Carnet de Max .*1 rêve/);
  await at('Carnet de Max', "q('#gInviteAgain').click(); await until(() => q('#gGiven'))");
  assert.match(await see(), /^Verrouillée · Carnet de Max · Max a une invitation/);
  await at('Carnet de Max', "q('#gEnd').click(); await until(() => q('[data-partner]'))");
  assert.equal(await see(), "Aucune de vos catégories verrouillées n'est ouverte à Max.");
  // A first invitation, to the partner that he is.
  const first = "[...document.querySelectorAll('[data-partner]')].find(b => b.innerText.includes('Max')).click();";
  await at('À personne', `${first} await until(() => q('#gGiven'))`);
  assert.match(await see(), /^Verrouillée · À personne · Max a une invitation/);
  await at('À personne', "q('#gEnd').click(); await until(() => q('[data-partner]'))");
  assert.match(await see(), /^Aucune/);
  // Made, but its answer is lost: what follows is read, and when that does not answer either, nothing is said.
  await at(
    'À personne',
    `const f = window.fetch; window.cut = /[/]guest$/; window.fetch = async (u, o) => { const r = await f(u, o); if (!cut?.test(String(u))) return r; window.lost = true; throw new TypeError('cut'); };
    ${first} await until(() => window.lost); await settled(); cut = /[/]ring$/`,
  );
  assert.equal(await see(), '');
  await page("cut = null; location.hash = ''; await until(() => q('.to-who'))");
  assert.match(await see(), /^Verrouillée · À personne · Max a une invitation/);
});

test('signed out by its button, nothing is left', { skip }, async () => {
  await preview('m-fanny');
  await page(
    "q('#apart .tile').click(); await until(() => entry('Danser sous la pluie')); hold('/auth'); q('[data-signout]').click(); await wait(100)",
  );
  nothingOf(['Danser', 'siffler', 'blob:'], await page(`return ${all}`));
  await page("free('/auth'); await until(() => !q('.seeing'))");
  await clean('signed out');
});
