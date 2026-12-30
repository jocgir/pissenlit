// A locked category opened to anyone by an address of theirs: no group is needed, and only an account that has confirmed that
// address accepts. What is kept of the address and until when, what is never said of it, and whom the access follows then.
// Without a page: the page's own code against the app. Run: npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { startApp } from './server.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { codeProof, guestToken, newCode, Unopened } from '../src/ui/garden/crypto.ts';
import { acceptInvite, createGarden, guestKey, openInvite, openMine, openTheirs, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin';
let app;
const wire = who => {
  const send = async (method, path, body, token) => {
    const r = await fetch(app.base + '/api' + path, {
      method,
      headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
      body,
    });
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (r.ok) return bytes;
    const e = JSON.parse(Buffer.from(bytes).toString());
    throw Object.assign(new Error(e.error), { code: e.code, status: r.status });
  };
  return {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  };
};
const J = wire('jules'),
  F = wire('fanny'),
  M = wire('max');
const none = { get: () => 0, set: () => {} };
const content = title => ({ title, text: 'Pieds nus.', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const refused = (code, p) => assert.rejects(p, e => e.code === code || assert.fail(`${e.code ?? e} instead of ${code}`));
const view = async (w = F) => (await readGardens(w)).others[0];

let g;
const LEA = 'lea@exemple.test',
  L = wire('lea'),
  D = wire('paul');
const row = () => app.sql('DB', 'SELECT account, member, length(invite) invite, ended FROM dream_garden_guests')[0];
/** What the link opens for someone: told of only to who has it. */
const linked = async w => (await readGardens(w, g.id)).others.find(o => o.id === g.id);
const accepts = async (w, code) => acceptInvite(w, none, await linked(w), code, FANNY);
const guest = async () => (await readGardens(J)).mine.guest;
const move = (email, to) => app.sql('PL', `UPDATE account_emails SET account_id='acc-${to}' WHERE email='${email}'`);
const late = () => app.sql('DB', "UPDATE dream_garden_guests SET expires='2020-01-01T00:00:00.000Z'");

before(async () => {
  // Léa and Paul are in no group; Fanny is in Jules's, and is not his partner.
  app = await startApp(
    ['jules', 'fanny', 'max', 'lea', 'paul'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW), ('m-zoe','PG','Zoé','zoe@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-zoe');
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jules.bis@exemple.test','acc-jules',$NOW);`,
  );
});
after(() => app?.stop());
beforeEach(async () => {
  app.sql('DB', 'PRAGMA foreign_keys=ON; DELETE FROM dream_garden_keys; DELETE FROM dream_garden_guests; DELETE FROM dream_gardens;');
  app.sql('PL', "DELETE FROM throttle; UPDATE members SET active=1; DELETE FROM account_emails WHERE email='zoe@exemple.test';");
  for (const w of ['lea', 'paul', 'fanny']) move(`${w}@exemple.test`, w);
  g = await createGarden(J, none, PASS, newCode());
  await g.save(null, 0, content('Danser'), []);
});

test('someone in no group: invited by their address, they accept, read, and have nothing else', async () => {
  const code = await g.invite({ email: '  LEA@Exemple.test ' });
  assert.deepEqual([row().account, row().member], [`mail:${LEA}`, 'mail:'], 'as the accounts write it');
  // My name, and that it is by an address; not before they hold the link.
  assert.deepEqual((await readGardens(L)).others, []);
  const v = await linked(L);
  assert.deepEqual([v.name, v.byMail, v.pass, v.mine], ['Jules', true, null, null]);
  assert.equal((await accepts(L, code)).entries.size, 1);
  assert.deepEqual([row().account, row().member, row().invite], ['acc-lea', 'mail:', null], 'the address is erased');
  assert.equal((await readGardens(L)).others.length, 1, 'theirs from now on, link or not');
  assert.equal((await openTheirs(L, none, await view(L), FANNY)).entries.size, 1);
  // Nothing of my groups, my lists, nor my other things.
  assert.deepEqual(await L.call('GET', '/share-options'), []);
  assert.deepEqual(await L.call('GET', '/partners'), []);
  assert.deepEqual((await L.call('GET', '/session')).groups, []);
  await refused('garden.notFound', L.call('POST', `/garden/${g.id}/changes`, {}, 'x'.repeat(43)));
  // Once: the same link gives nothing more, to them or to another.
  await assert.rejects(accepts(L, code));
  assert.equal(await linked(D), undefined);
});

test('what I am told of my guest: accepted or not, and neither their address nor their account', async () => {
  await g.invite({ email: LEA });
  const waiting = await guest();
  assert.deepEqual(waiting, { member: '', byMail: true, name: '', state: 'invited' });
  const code = await g.invite({ again: true });
  await accepts(L, code);
  assert.deepEqual(await guest(), { ...waiting, state: 'open' });
  // Nothing more is there, whatever it is called. « lea » alone would now and then be spelled by a random id or key.
  const all = await readGardens(J),
    keys = o => Object.keys(o).sort();
  assert.deepEqual(keys(all), ['mine', 'off', 'others']);
  assert.deepEqual([all.off, all.others, all.mine.devices], [[], [], []]);
  assert.deepEqual(keys(all.mine), ['dataKey', 'devices', 'gen', 'guest', 'id', 'keysRev', 'pass', 'recovery', 'rev']);
  assert.deepEqual(keys(all.mine.pass), ['iterations', 'salt', 'wrap']);
  assert.ok(!/lea@|exemple\.test|acc-lea/i.test(JSON.stringify(all)));
});

test('only an account that has confirmed the address accepts, even with the link', async () => {
  const code = await g.invite({ email: LEA }),
    v = await linked(L),
    raw = await openInvite(v, code),
    // Everything the link gives, in other hands.
    put = w => guestKey(w, none, v, raw, { passphrase: FANNY }, code);
  for (const w of [D, F, M]) {
    assert.equal(await linked(w), undefined);
    await refused('garden.notFound', put(w));
  }
  // An account's own word is not enough: the address must be one it has confirmed.
  app.sql('PL', "DELETE FROM account_emails WHERE email='lea@exemple.test'");
  await refused('garden.notFound', put(L));
  app.sql('PL', "INSERT INTO account_emails (email,account_id,confirmed) VALUES ('lea@exemple.test','acc-lea','2026-01-01')");
  await refused('garden.notFound', put(D));
  assert.equal((await put(L)).entries.size, 1);
});

test('the address changes hands: before, the invitation goes with it; after, the access stays with the account', async () => {
  let code = await g.invite({ email: LEA });
  move(LEA, 'paul');
  assert.equal(await linked(L), undefined, 'no longer theirs');
  assert.equal((await accepts(D, code)).entries.size, 1);
  // Once accepted, whoever has the address next has nothing of it; and who accepted keeps it.
  move(LEA, 'lea');
  assert.equal(await linked(L), undefined);
  assert.equal((await openTheirs(D, none, await view(D), FANNY)).entries.size, 1);
  await assert.rejects(accepts(L, code));
  // Invited again, it is that account: the address is no longer known.
  code = await g.invite({ again: true });
  assert.equal(await linked(L), undefined);
  assert.equal((await accepts(D, code)).entries.size, 1);
});

test('the address is erased once accepted, expired, or withdrawn; expired, a new key comes before another', async () => {
  const kept = () => JSON.stringify(app.sql('DB', 'SELECT * FROM dream_garden_guests')).includes('exemple');
  await g.invite({ email: LEA });
  assert.ok(kept());
  late();
  // By anyone's visit.
  await readGardens(M);
  assert.equal(kept(), false);
  assert.deepEqual([row().account, row().invite], ['mail:', 0], 'nor the key it held');
  assert.equal((await guest()).state, 'expired');
  assert.equal(await linked(L), undefined);
  await refused('garden.changed', g.invite({ again: true }));
  await refused('garden.guestTaken', g.invite({ email: LEA }));
  await g.endAccess();
  assert.equal(await guest(), null);
  const code = await g.invite({ email: LEA });
  // The withdrawal stopped half-way: the address is gone at its first step.
  const stop = {
    ...J,
    call: (m, p, b, t) => (p.endsWith('/finish') ? Promise.reject(Object.assign(new Error(), { code: 'stop' })) : J.call(m, p, b, t)),
  };
  const half = await openMine(stop, none, (await readGardens(J)).mine, { passphrase: PASS });
  await refused('stop', half.endAccess());
  assert.equal(kept(), false);
  assert.equal(row().account, 'mail:');
  await assert.rejects(accepts(L, code));
});

test('expired but not swept yet, or for another garden: no way in', async () => {
  const code = await g.invite({ email: LEA }),
    v = await linked(L),
    raw = await openInvite(v, code);
  late();
  await refused('garden.changed', guestKey(L, none, v, raw, { passphrase: FANNY }, code));
  assert.deepEqual([row().account, row().member], [`mail:${LEA}`, 'mail:'], 'a refusal takes nothing');
  await refused('garden.changed', g.invite({ again: true }));
});

test('one guest at a time; the same address again replaces the link', async () => {
  const first = await g.invite({ email: LEA });
  await refused('garden.guestTaken', g.invite({ email: 'paul@exemple.test' }));
  await refused('garden.guestTaken', g.invite({ member: 'm-zoe' }));
  const next = await g.invite({ email: LEA });
  await assert.rejects(accepts(L, first), Unopened);
  assert.equal((await accepts(L, next)).entries.size, 1);
  // Accepted, no address is compared: the answer is the same for theirs and for any other.
  for (const email of [LEA, 'paul@exemple.test', 'personne@exemple.test']) await refused('garden.guestTaken', g.invite({ email }));
});

test('nothing says whether an address has an account: the same answer, and the accounts are not looked at', async () => {
  const answers = [];
  for (const email of [LEA, 'personne@exemple.test', 'fanny@exemple.test']) {
    app.sql('DB', 'DELETE FROM dream_garden_guests');
    answers.push(JSON.stringify([(await g.invite({ email })).length, await guest()]));
  }
  assert.equal(new Set(answers).size, 1);
  // My partner has no account yet: the group's address stands for them, and they are answered as anyone.
  app.sql('DB', 'DELETE FROM dream_garden_guests');
  const code = await g.invite({ member: 'm-zoe' });
  assert.deepEqual(
    [await guest(), row().account],
    [{ member: 'm-zoe', byMail: false, name: 'Zoé', state: 'invited' }, 'mail:zoe@exemple.test'],
  );
  // They sign up with it: theirs, as a person of the group, for as long as they are in it. Nobody has to give them the link again.
  app.sql('PL', "INSERT INTO account_emails (email,account_id,confirmed) VALUES ('zoe@exemple.test','acc-paul','2026-01-01')");
  assert.equal((await readGardens(D)).others.length, 1);
  await accepts(D, code);
  assert.equal((await readGardens(D)).others.length, 1);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-zoe'");
  assert.deepEqual((await readGardens(D)).others, []);
});

test('an address of mine is refused, any of them; a bad one too; and there is a limit in a day', async () => {
  for (const email of ['jules@exemple.test', ' Jules.BIS@exemple.test']) await refused('garden.ownAddress', g.invite({ email }));
  for (const email of ['', 'lea', 'lea@exemple', 'a b@exemple.test', 3, null, `${'a'.repeat(200)}@exemple.test`])
    await refused('account.emailInvalid', g.invite({ email }));
  assert.equal(row(), undefined);
  for (let i = 0; i < 20; i++) await g.invite({ email: LEA });
  await refused('garden.tooManyInvites', g.invite({ email: LEA }));
  await refused('garden.tooManyInvites', g.invite({ again: true }));
  assert.equal(row().account, `mail:${LEA}`, 'the last one still waits');
});

test('invited to my own garden by an address I took since: nothing', async () => {
  const code = await g.invite({ email: LEA }),
    v = await linked(L);
  move(LEA, 'jules');
  assert.deepEqual((await readGardens(J, g.id)).others, []);
  await refused('garden.notFound', guestKey(J, none, v, await openInvite(v, code), { passphrase: FANNY }, code));
});

test('no group in common is needed, nor ends anything: only the owner does', async () => {
  const f = await accepts(F, await g.invite({ email: 'fanny@exemple.test' }));
  app.sql('PL', "UPDATE members SET active=0 WHERE id IN ('m-fanny','m-jules')");
  await f.load();
  assert.equal((await readGardens(F)).others.length, 1);
  // Out of any group, I sign as I do everywhere: with the start of my address.
  assert.equal((await view(F)).name, 'jules');
  await g.endAccess();
  await refused('garden.notFound', f.load());
  assert.deepEqual((await readGardens(F)).others, []);
});

test('a member who was invited before stays the guest there is, and can be given another link', async () => {
  // As the app of before left it: a person of the group, not my partner, whose invitation waits.
  const code = await g.invite({ email: 'fanny@exemple.test' });
  app.sql('DB', "UPDATE dream_garden_guests SET account='acc-fanny', member='m-fanny', invite=substr(invite,1,61)");
  assert.deepEqual(await guest(), { member: 'm-fanny', byMail: false, name: 'Fanny', state: 'invited' });
  assert.equal((await acceptInvite(F, none, (await readGardens(F)).others[0], code, FANNY)).entries.size, 1);
  assert.equal((await guest()).state, 'open');
  await refused('garden.notPartner', g.invite({ member: 'm-fanny' }));
  const next = await g.invite({ again: true });
  assert.equal((await accepts(F, next)).entries.size, 1);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-fanny'");
  assert.deepEqual((await readGardens(F)).others, [], 'as a person of the group, still');
  await refused('garden.changed', g.invite({ again: true }));
});

test('the proof of the code is needed, and kept as a hash only', async () => {
  const code = await g.invite({ email: LEA }),
    v = await linked(L),
    raw = await openInvite(v, code),
    token = await guestToken(raw),
    put = proof =>
      L.call(
        'PUT',
        `/garden/${g.id}/guest`,
        { gen: v.gen, proof, pass: { wrap: v.invite, salt: 'A'.repeat(43), iterations: 1_000_000 } },
        token,
      );
  for (const x of [undefined, 'A'.repeat(43), token]) await refused('garden.locked', put(x));
  assert.equal(row().invite, 93);
  const proof = await codeProof(code, g.id),
    hexed = app.sql('DB', 'SELECT hex(invite) h FROM dream_garden_guests')[0].h.toLowerCase();
  assert.ok(!hexed.includes(Buffer.from(proof, 'base64url').toString('hex')));
  await put(proof);
  assert.equal(row().account, 'acc-lea');
});
