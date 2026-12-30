// A locked category opened to someone by a link: accepted by a passkey alone, by a passphrase, or by the guest's own garden; and
// what becomes of the access at each thing that happens to either of them. Without a page: the page's own code against the app.
// Run: npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { startApp } from './server.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { b64, codeProof, guestToken, newCode, random, Unopened } from '../src/ui/garden/crypto.ts';
import {
  acceptInvite,
  changeGuestPassphrase,
  changeGuestWay,
  changeKeys,
  createGarden,
  guestKey,
  openInvite,
  openMine,
  openTheirs,
  readGardens,
  Unread,
} from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin',
  HERS = 'un sentier dans la brume du matin',
  CODE = newCode();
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
const passkey = () => {
  const device = b64(random(16)),
    prf = random(32);
  return { device, prf, say: () => ({ device, prf: prf.slice() }), named: () => ({ device, prf: prf.slice(), name: 'iPhone' }) };
};
const titles = g => [...g.entries.values()].map(e => e.content.title);
const view = async (w = F) => (await readGardens(w)).others[0];
const envelopes = () => app.sql('DB', 'SELECT garden, id, gen, length(name) named FROM dream_garden_keys WHERE guest=1');

let g, hers;
/** Fanny's own garden, open. */
const herGarden = async (secret = { passphrase: HERS }) => openMine(F, none, (await readGardens(F)).mine, secret);
/** Invited, and accepted this way. */
async function given(way) {
  const code = await g.invite({ member: 'm-fanny' }),
    v = await view();
  return guestKey(F, none, v, await openInvite(v, code), way, code);
}
const byMine = async () => openTheirs(F, none, await view(), { mine: await herGarden() });

before(async () => {
  app = await startApp(
    ['jules', 'fanny', 'max'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
});
after(() => app?.stop());
beforeEach(async () => {
  app.sql('DB', 'PRAGMA foreign_keys=ON; DELETE FROM dream_garden_keys; DELETE FROM dream_garden_guests; DELETE FROM dream_gardens;');
  app.sql('PL', 'DELETE FROM throttle');
  g = await createGarden(J, none, PASS, newCode());
  await g.save(null, 0, content('Danser sous la pluie'), []);
  hers = await createGarden(F, none, HERS, CODE);
  await hers.save(null, 0, content('Siffler avec les merles'), []);
});

test('by a passkey alone: it opens, reads, and is the only way; a passphrase can be added with it', async () => {
  const k = passkey(),
    f = await given(k.named());
  assert.deepEqual([titles(f), f.owner], [['Danser sous la pluie'], false]);
  const v = await view();
  assert.deepEqual([v.invite, v.pass, v.mine, v.devices.map(d => d.id)], [null, null, null, [k.device]]);
  assert.equal((await f.devices())[0].name, 'iPhone');
  assert.deepEqual(titles(await openTheirs(F, none, v, k.say())), ['Danser sous la pluie']);
  await assert.rejects(openTheirs(F, none, v, passkey().say()), Unopened);
  await assert.rejects(openTheirs(F, none, v, FANNY), Unopened);
  await assert.rejects(f.save(null, 0, content('Intrus'), []), Unopened);
  await changeGuestWay(F, none, v, k.say(), { passphrase: FANNY });
  const both = await view();
  assert.equal(both.devices.length, 1, 'the passkey stays');
  for (const s of [FANNY, k.say()]) assert.equal((await openTheirs(F, none, both, s)).entries.size, 1);
});

test('by her own garden: nothing else opens it, and nothing of hers is said with it', async () => {
  await given({ mine: await herGarden() });
  const v = await view();
  assert.deepEqual([v.invite, v.pass, v.devices, v.mine.garden], [null, null, [], hers.id]);
  assert.deepEqual(titles(await byMine()), ['Danser sous la pluie']);
  // Her passkey opens hers, thus his.
  const own = await herGarden(),
    k = passkey();
  await own.holdKey(HERS);
  await own.addDevice(k.say(), 'Mac');
  assert.equal((await openTheirs(F, none, v, { mine: await herGarden(k.say()) })).entries.size, 1);
  // Another garden's master key opens nothing.
  await assert.rejects(openTheirs(F, none, v, { mine: g }), Unopened);
  await assert.rejects(openTheirs(F, none, { ...v, mine: { ...v.mine, garden: g.id } }, { mine: g }), Unopened);
  // It is not among her passkeys, nor can it be taken out as one.
  assert.deepEqual(await (await byMine()).devices(), []);
  assert.deepEqual(titles(await herGarden()), ['Siffler avec les merles']);
});

test('the owner sees the same whichever way it was accepted, and that nothing changed since', async () => {
  const seen = async () => {
    const { mine } = await readGardens(J),
      ring = await g.rings(),
      entries = await J.call('GET', `/garden/${g.id}/entries`);
    return JSON.stringify([mine, ring, entries]);
  };
  const all = [];
  for (const way of [async () => ({ passphrase: FANNY }), async () => passkey().named(), async () => ({ mine: await herGarden() })]) {
    const before = app.sql('DB', `SELECT rev, keys_rev FROM dream_gardens WHERE id='${g.id}'`);
    await given(await way());
    all.push(await seen());
    assert.equal(app.sql('DB', `SELECT rev FROM dream_gardens WHERE id='${g.id}'`)[0].rev, before[0].rev);
  }
  assert.equal(all[1], all[0]);
  assert.equal(all[2], all[0]);
  assert.ok(!all[2].includes(hers.id) && !all[2].includes('own:'), all[2]);
  // Her garden turned off, or gone: the same still.
  await F.call('DELETE', `/garden/${hers.id}`);
  assert.equal(await seen(), all[0]);
});

test('moved from a passphrase and passkeys to her own garden: those open it no more', async () => {
  const f = await given({ passphrase: FANNY }),
    k = passkey();
  await f.holdKey(FANNY);
  await f.addDevice(k.say(), 'Mac');
  const old = await view();
  await assert.rejects(changeGuestWay(F, none, old, { passphrase: HERS }, { mine: await herGarden() }), Unopened);
  await changeGuestWay(F, none, old, { passphrase: FANNY }, { mine: await herGarden() });
  const v = await view();
  assert.deepEqual([v.pass, v.devices, v.mine.garden], [null, [], hers.id]);
  assert.equal((await byMine()).entries.size, 1);
});

test('only who is invited accepts, once, in time, and with a garden that is theirs and in use', async () => {
  const code = await g.invite({ member: 'm-fanny' }),
    v = await view(),
    raw = await openInvite(v, code),
    token = await guestToken(raw),
    proof = await codeProof(code, g.id);
  const put = (w, body, t = token) => w.call('PUT', `/garden/${g.id}/guest`, { gen: v.gen, proof, ...body }, t);
  const own = { garden: hers.id, wrap: await (await herGarden()).sealGuest(v, raw) };
  // The link in the wrong hands: another account has nothing, even with the key.
  await refused('garden.notFound', put(M, { mine: own }));
  assert.deepEqual((await readGardens(M)).others, []);
  await refused('garden.locked', put(F, { mine: own }, 'x'.repeat(token.length)));
  await refused('garden.changed', put(F, { mine: { ...own, garden: g.id } }));
  await refused('garden.changed', put(F, { mine: { ...own, garden: 'A'.repeat(16) } }));
  await refused('garden.bad', put(F, {}));
  await refused('garden.bad', put(F, { mine: own, pass: v.pass }));
  await refused('garden.bad', put(F, { mine: { ...own, more: 1 } }));
  await refused('garden.bad', put(F, { device: { id: `own:${hers.id}`, wrap: own.wrap, name: own.wrap } }));
  assert.deepEqual(envelopes(), [], 'nothing of a refusal is kept');
  // Hers turned off: it could not open anything.
  await F.call('DELETE', `/garden/${hers.id}`);
  await refused('garden.changed', put(F, { mine: own }));
  await F.call('POST', `/garden/${hers.id}/restore`, {});
  const kept = app.sql('DB', 'SELECT expires FROM dream_garden_guests')[0].expires;
  app.sql('DB', "UPDATE dream_garden_guests SET expires='2020-01-01T00:00:00.000Z'");
  assert.equal(await view(), undefined, 'expired: as if there were none');
  await refused('garden.changed', put(F, { mine: own }));
  await refused('garden.changed', guestKey(F, none, v, raw, passkey().named(), code));
  assert.deepEqual(envelopes(), []);
  app.sql('DB', `UPDATE dream_garden_guests SET expires='${kept}'`);
  await put(F, { mine: own });
  // Used: a passkey is now added the ordinary way only, and the code opens nothing.
  await refused('garden.changed', guestKey(F, none, v, raw, passkey().named(), code));
  await assert.rejects(openInvite(await view(), code), Unopened);
  assert.equal(envelopes().length, 1);
});

test('no answer when accepting: it is asked whether it is done', async () => {
  for (const way of [passkey().named(), { mine: await herGarden() }]) {
    const code = await g.invite({ member: 'm-fanny' }),
      v = await view();
    const deaf = {
      ...F,
      call: async (m, p, b, t) => {
        const r = await F.call(m, p, b, t);
        if (m === 'PUT') throw Object.assign(new Error('silence'), { status: 0, code: '' });
        return r;
      },
    };
    assert.equal((await guestKey(deaf, none, v, await openInvite(v, code), way, code)).entries.size, 1);
  }
});

test('an invitation from before the proofs still opens with its code alone', async () => {
  const code = await g.invite({ member: 'm-fanny' });
  // As it was kept then: the key only.
  app.sql('DB', 'UPDATE dream_garden_guests SET invite=substr(invite,1,61)');
  await acceptInvite(F, none, await view(), code, FANNY);
  await changeGuestPassphrase(F, none, await view(), FANNY, HERS);
  assert.equal((await openTheirs(F, none, await view(), HERS)).entries.size, 1);
  // What it reads of an access without a passphrase: no invitation to accept, so that no code does anything.
  await given({ mine: await herGarden() });
  const v = await view();
  assert.deepEqual([v.invite, v.pass], [null, null]);
  await assert.rejects(acceptInvite(F, none, v, code, FANNY), Unopened);
  assert.ok((await view()).mine);
});

// ---- Each thing that happens, and what becomes of the access ----

test('she changes her garden’s passphrase, or replaces it with her recovery code: it still opens', async () => {
  await given({ mine: await herGarden() });
  const next = 'trois hiboux dans la grange';
  await changeKeys(F, hers.id, { passphrase: HERS }, { passphrase: next });
  assert.equal((await openTheirs(F, none, await view(), { mine: await herGarden({ passphrase: next }) })).entries.size, 1);
  await changeKeys(F, hers.id, { code: CODE }, { passphrase: HERS });
  assert.equal((await byMine()).entries.size, 1);
});

test('she turns her garden off: closed, not lost; brought back, it opens again; gone for good, only an invitation does', async () => {
  await given({ mine: await herGarden() });
  await F.call('DELETE', `/garden/${hers.id}`);
  const off = await readGardens(F);
  assert.deepEqual([off.mine, off.off.map(o => o.id), off.others[0].mine.garden], [null, [hers.id], hers.id]);
  await F.call('POST', `/garden/${hers.id}/restore`, {});
  assert.equal((await byMine()).entries.size, 1);
  await F.call('DELETE', `/garden/${hers.id}`);
  app.sql('DB', `UPDATE dream_gardens SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${hers.id}'`);
  // What is over is swept whenever someone, even another, looks at their garden.
  const v = await view();
  assert.deepEqual(envelopes(), []);
  assert.deepEqual([v.invite, v.pass, v.mine, v.devices], [null, null, null, []], 'still listed, to say what to do');
  assert.equal((await readGardens(J)).mine.guest.state, 'open');
  hers = await createGarden(F, none, HERS, CODE);
  await given({ mine: await herGarden() });
  assert.equal((await byMine()).entries.size, 1);
});

test('her garden, empty, is not taken away while it opens his', async () => {
  await given({ mine: await herGarden() });
  const own = await herGarden();
  for (const e of [...own.entries.values()]) await own.remove(e.id, e.version);
  await refused('garden.changed', own.turnOffEmpty());
  assert.equal((await byMine()).entries.size, 1);
});

test('she loses her passkey: her passphrase if she has one, else another invitation', async () => {
  const lost = passkey();
  let f = await given(lost.named());
  await f.removeDevice(lost.device);
  const v = await view();
  assert.deepEqual([v.pass, v.mine, v.devices], [null, null, []]);
  await assert.rejects(openTheirs(F, none, v, lost.say()), Unopened);
  const next = passkey();
  f = await given(next.named());
  assert.equal(f.entries.size, 1);
  await assert.rejects(openTheirs(F, none, await view(), lost.say()), Unopened);
});

test('he ends the access: every envelope goes at once, and none opens the new key', async () => {
  for (const way of [passkey().named(), { mine: await herGarden() }, { passphrase: FANNY }]) {
    const f = await given(way),
      kept = await view();
    await g.endAccess();
    assert.deepEqual(envelopes(), []);
    assert.deepEqual((await readGardens(F)).others, []);
    await refused('garden.notFound', f.load());
    // Even with an envelope kept from before.
    const secret = way.mine ? { mine: await herGarden() } : way.device ? { device: way.device, prf: way.prf } : way.passphrase;
    await refused('garden.notFound', openTheirs(F, none, kept, secret));
    await refused('garden.notFound', changeGuestWay(F, none, kept, way.passphrase ? way : secret, { mine: await herGarden() }));
    assert.deepEqual(envelopes(), []);
  }
});

test('he invites again: nothing from before comes back to life', async () => {
  await given({ mine: await herGarden() });
  const kept = await view(),
    code = await g.invite({ member: 'm-fanny' });
  assert.deepEqual(envelopes(), []);
  const v = await view();
  assert.deepEqual([v.mine, v.devices, v.pass], [null, [], null]);
  // The data key is the same until an access ends: she still holds it, and may accept, but reads nothing before.
  await refused('garden.notFound', openTheirs(F, none, kept, { mine: await herGarden() }));
  await guestKey(F, none, v, await openInvite(v, code), { passphrase: FANNY }, code);
  assert.deepEqual([(await view()).mine, envelopes()], [null, []]);
});

test('he turns his garden off, then brings it back: nothing meanwhile, then as before', async () => {
  await given({ mine: await herGarden() });
  await J.call('DELETE', `/garden/${g.id}`);
  assert.deepEqual((await readGardens(F)).others, []);
  await J.call('POST', `/garden/${g.id}/restore`, {});
  assert.equal((await byMine()).entries.size, 1);
});

// ---- What the security review found ----

test('accepted, and then not read: it is said apart, and the envelope that is there is the one that opens', async () => {
  const code = await g.invite({ member: 'm-fanny' }),
    v = await view(),
    k = passkey();
  const cut = {
    ...F,
    call: (m, p, b, t) =>
      p.endsWith('/entries') ? Promise.reject(Object.assign(new Error('silence'), { status: 0, code: '' })) : F.call(m, p, b, t),
  };
  await assert.rejects(guestKey(cut, none, v, await openInvite(v, code), k.named(), code), Unread);
  assert.equal((await openTheirs(F, none, await view(), k.say())).entries.size, 1);
});

test('two acceptances at once: one is made, and only its envelope is kept', async () => {
  for (let i = 0; i < 8; i++) {
    const code = await g.invite({ member: 'm-fanny' }),
      v = await view(),
      raw = await openInvite(v, code),
      own = await herGarden();
    const r = await Promise.allSettled([
      guestKey(F, none, v, raw, { mine: own }, code),
      guestKey(F, none, v, raw, passkey().named(), code),
      guestKey(F, none, v, raw, passkey().named(), code),
    ]);
    assert.equal(r.filter(x => x.status === 'fulfilled').length, 1, `${i}`);
    assert.equal(envelopes().length, 1, `${i}`);
  }
});

test('accepted another way meanwhile: what comes with the code is refused, whatever it is, and nothing is added', async () => {
  const code = await g.invite({ member: 'm-fanny' }),
    v = await view(),
    raw = await openInvite(v, code);
  await guestKey(F, none, v, raw, passkey().named(), code);
  const before = JSON.stringify(await view());
  for (const way of [{ passphrase: FANNY }, passkey().named(), { mine: await herGarden() }])
    await refused('garden.changed', guestKey(F, none, v, raw, way, code));
  assert.equal(JSON.stringify(await view()), before);
  // Without the code, it is a change of what opens it, as before.
  await guestKey(F, none, await view(), raw, { passphrase: FANNY });
  assert.ok((await view()).pass);
});

test('a new invitation is accepted with its code only, not by what opened the garden before', async () => {
  await given({ passphrase: FANNY });
  const kept = await view(),
    code = await g.invite({ member: 'm-fanny' });
  await refused('garden.locked', changeGuestPassphrase(F, none, kept, FANNY, HERS));
  await refused('garden.locked', changeGuestWay(F, none, kept, { passphrase: FANNY }, { mine: await herGarden() }));
  const v = await view();
  await refused('garden.locked', guestKey(F, none, v, await openInvite(v, code), { passphrase: FANNY }, newCode()));
  assert.ok((await view()).invite, 'it still waits');
  await acceptInvite(F, none, v, code, FANNY);
  // The proof is kept as a hash, and what is sent out is the key alone.
  assert.equal(Buffer.from(v.invite, 'base64url').length, 61);
});
