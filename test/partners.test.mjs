// My partner, as the groups say (Potluck's `partners`), and the invitation to a locked category: theirs without a word, anyone
// else's only when the request says that it is on purpose. A couple that changes gives nothing and takes nothing back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { startApp } from './server.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { acceptInvite, createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app;
before(async () => {
  // Jules is with Fanny; Max and Zoé are another couple; Fanny and Jules are both in the second group too, where nobody said so.
  app = await startApp(
    ['jules', 'fanny', 'max', 'zoe', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('A','Famille Tremblay',$NOW,'acc-jules'), ('B','Les voisins',$NOW,NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('a-jules','A','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('a-fanny','A','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('a-max','A','Max','max@exemple.test',NULL,0,1,0,$NOW), ('a-zoe','A','Zoé','zoe@exemple.test',NULL,0,1,0,$NOW),
      ('b-jules','B','Jules T.','jules@exemple.test',NULL,0,1,0,$NOW), ('b-fanny','B','Fanny R.','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('b-sam','B','Sam','sam@exemple.test',NULL,0,1,0,$NOW);`,
  );
  couples(['a-jules', 'a-fanny'], ['a-max', 'a-zoe']);
});
after(() => app?.stop());
const couples = (...all) =>
  app.sql(
    'PL',
    `DELETE FROM partners; ${all.map(([a, b]) => `INSERT INTO partners (member_id,partner_id) VALUES ('${a}','${b}'), ('${b}','${a}');`).join(' ')}`,
  );

async function send(who, method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { ...(who && { cookie: `pl_session=t-${who}` }), 'accept-language': 'fr', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (r.ok) return bytes;
  throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()), { status: r.status });
}
const wire = who => ({
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(who, m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(who, b ? 'PUT' : 'GET', p, b, t),
});
const J = wire('jules'),
  F = wire('fanny'),
  none = { get: () => 0, set: () => {} };
const partners = who => wire(who).call('GET', '/partners');
const refused = (code, p) => assert.rejects(p, e => e.code === code || assert.fail(`${e.code ?? e} instead of ${code}`));
const guest = async () => (await readGardens(J)).mine.guest;

test('my partner only, once, whatever the groups they are in; never the couple of someone else', async () => {
  const mine = [{ ids: ['a-fanny', 'b-fanny'], name: 'Fanny', group: 'Famille Tremblay' }];
  assert.deepEqual(await partners('jules'), mine);
  assert.deepEqual((await partners('fanny'))[0].ids, ['a-jules', 'b-jules']);
  assert.deepEqual(await partners('sam'), []);
  await refused('account.loginRequired', partners(''));
  // Nothing of it in what tells about the groups.
  assert.ok(!/partner/i.test(JSON.stringify(await J.call('GET', '/share-options'))));
});

test('groups that disagree: both, neither chosen; one who left or died is not offered', async () => {
  couples(['a-jules', 'a-fanny'], ['b-jules', 'b-sam']);
  assert.deepEqual(
    (await partners('jules')).map(p => [p.name, p.group]),
    [
      ['Fanny', 'Famille Tremblay'],
      ['Sam', 'Les voisins'],
    ],
  );
  for (const gone of ['active=0', 'in_memory=1']) {
    app.sql('PL', `UPDATE members SET ${gone} WHERE id='b-sam'`);
    assert.deepEqual(
      (await partners('jules')).map(p => p.name),
      ['Fanny'],
      gone,
    );
    app.sql('PL', "UPDATE members SET active=1, in_memory=0 WHERE id='b-sam'");
  }
  couples(['a-jules', 'a-fanny'], ['a-max', 'a-zoe']);
});

test('the invitation: my partner; anyone else only on purpose; a couple that changes neither gives nor ends an access', async () => {
  const g = await createGarden(J, none, PASS, newCode());
  await refused('garden.notPartner', g.invite('a-max'));
  await refused('garden.notPartner', g.invite('b-sam'));
  assert.equal(await guest(), null);
  // By any of their places in my groups.
  const code = await g.invite('b-fanny');
  await acceptInvite(F, none, (await readGardens(F)).others[0], code, 'la rivière est douce en juin');
  couples(['a-jules', 'a-max']);
  assert.deepEqual([(await guest()).state, (await guest()).name], ['open', 'Fanny R.']);
  assert.equal((await readGardens(F)).others.length, 1);
  assert.deepEqual((await readGardens(wire('max'))).others, []);
  // Invited again, she would have a new access: on purpose, then, now.
  await refused('garden.notPartner', g.invite('b-fanny'));
  assert.equal((await guest()).state, 'open', 'refused, what she has stays');
  await g.invite('b-fanny', true);
  assert.equal((await guest()).state, 'invited');
});

test('« on purpose » is said, not guessed: anything but true is refused', async () => {
  let other;
  const changed = { ...J, call: (m, p, b, t) => J.call(m, p, p.endsWith('/guest') ? { ...b, other } : b, t) };
  const g = await openMine(changed, none, (await readGardens(J)).mine, { passphrase: PASS });
  for (other of [false, 1, 'true', null]) await refused('garden.bad', g.invite('b-fanny'));
  other = undefined;
  await refused('garden.notPartner', g.invite('b-fanny'));
});
