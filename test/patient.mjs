// What the tests' server runs first, around the real one (server.mjs). The tests write in its databases from outside while it
// answers, which nothing does online; and the local database says « database is locked » at once instead of waiting for the end
// of that write. So its requests wait, as the tests' own do on their side. That refusal alone: nothing was written then, and
// D1 itself never answers it to the app; any other error goes through as it is.
import server from './index.js';

const REAL = Symbol('real');
const waiting = async ask => {
  for (const end = Date.now() + 5000; ; ) {
    try {
      return await ask();
    } catch (e) {
      if (!/database is locked/.test(e?.message) || Date.now() > end) throw e;
      await new Promise(r => setTimeout(r, 5));
    }
  }
};
const statement = s => ({
  [REAL]: s,
  bind: (...x) => statement(s.bind(...x)),
  first: (...x) => waiting(() => s.first(...x)),
  all: () => waiting(() => s.all()),
  run: () => waiting(() => s.run()),
  raw: (...x) => waiting(() => s.raw(...x)),
});
const patient = db => ({
  prepare: q => statement(db.prepare(q)),
  batch: l => waiting(() => db.batch(l.map(s => s[REAL]))),
});

export default { fetch: (request, env, ctx) => server.fetch(request, { ...env, DB: patient(env.DB), PL: patient(env.PL) }, ctx) };
