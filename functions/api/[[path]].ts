// Pissenlit: the API (Cloudflare Pages Functions + D1). The code lives in server/ (one module per area) and shared/
// (rules shared with the page); this file only routes requests.
// Errors are { error, code }: `error` in the request's language (locales/server/, or descaps-common's catalogs for a
// Refusal of the accounts code), `code` the message key.
import { pickLang, Refusal, type Lang } from 'descaps-common';
import type { ErrorResponse } from '../../shared/api.ts';
import { saveLang, sessionView } from '../../server/account.ts';
import { saveAudience } from '../../server/audience.ts';
import { accountRoute, authRoute, manageRoute } from '../../server/auth.ts';
import * as categories from '../../server/categories.ts';
import * as dreams from '../../server/dreams.ts';
import * as garden from '../../server/garden.ts';
import * as gardenTalk from '../../server/garden-talk.ts';
import * as guests from '../../server/guests.ts';
import { t } from '../../server/i18n.ts';
import * as reactions from '../../server/reactions.ts';
import * as talk from '../../server/talk.ts';
import type { Body, Env } from '../../server/types.ts';
import { fail, HttpError, json } from '../../server/util.ts';

type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>, lang: Lang) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler; raw: boolean }[] = [];
/** A route. `raw`: the handler reads the body itself (a photo's bytes). */
const on = (method: string, pattern: string, fn: Handler, raw = false): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, raw });
};
const after = (req: Request, start: RegExp): string => new URL(req.url).pathname.replace(start, '');

on('GET', '/session', (env, req, b, p, lang) => sessionView(env, req, lang));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));
// descaps-common's handlers answer their own routes (404 otherwise).
on('POST', '/auth(?:/.*)?', (env, req, b, p, lang) => authRoute(env, req, after(req, /^\/api\/auth/), b, lang));
for (const m of ['GET', 'POST', 'PUT'])
  on(m, '/account(?:/.*)?', (env, req, b, p, lang) => accountRoute(env, req, after(req, /^\/api\/account/), b, lang));
for (const m of ['GET', 'POST'])
  on(m, '/groups/:gid/manage(?:/.*)?', (env, req, b, { gid }) =>
    manageRoute(env, req, gid, after(req, /^\/api\/groups\/[^/]+\/manage/), b),
  );

on('GET', '/list', (env, req, b, p, lang) => dreams.listView(env, req, lang));
on('PUT', '/list', (env, req, b) => dreams.saveList(env, req, b));
on('PUT', '/list/audience', (env, req, b, p, lang) => saveAudience(env, req, b, lang));
// For a page from before « Who sees what ».
on('PUT', '/list/open', (env, req, b) => dreams.openDreams(env, req, b));
on('PUT', '/list/link', (env, req, b) => dreams.saveLink(env, req, b));
on('GET', '/list/as/:who', (env, req, b, { who }) => dreams.listAs(env, req, who));
on('POST', '/categories', (env, req, b) => categories.createCategory(env, req, b));
on('PUT', '/categories/:id', (env, req, b, { id }) => categories.saveCategory(env, req, id, b));
on('POST', '/categories/:id/remove', (env, req, b, { id }) => categories.removeCategory(env, req, id, b));
on('GET', '/share-options', (env, req, b, p, lang) => dreams.options(env, req, lang));
on('GET', '/partners', (env, req) => dreams.partners(env, req));
on('GET', '/bin', (env, req) => dreams.binView(env, req));
on('POST', '/read', (env, req, b, p, lang) => dreams.readLink(env, req, b, lang));
on('POST', '/photo', (env, req, b) => dreams.readPhoto(env, req, b));
on('POST', '/dreams', (env, req, b, p, lang) => dreams.createDream(env, req, b, lang));
on('PUT', '/dreams/:id', (env, req, b, { id }, lang) => dreams.updateDream(env, req, id, b, lang));
on('DELETE', '/dreams/:id', (env, req, b, { id }) => dreams.deleteDream(env, req, id));
on('POST', '/dreams/:id/erase', (env, req, b, { id }) => dreams.eraseDream(env, req, id, b));
on('POST', '/dreams/:id/restore', (env, req, b, { id }, lang) => dreams.restoreDream(env, req, id, lang));
on('POST', '/dreams/:id/notes', (env, req, b, { id }, lang) => dreams.addNote(env, req, id, b, lang));
on('PUT', '/dreams/:id/notes/:note', (env, req, b, { id, note }, lang) => dreams.saveNote(env, req, id, note, b, lang));
on('DELETE', '/dreams/:id/notes/:note', (env, req, b, { id, note }, lang) => dreams.deleteNote(env, req, id, note, lang));
on('POST', '/dreams/:id/times', (env, req, b, { id }, lang) => dreams.addTime(env, req, id, b, lang));
on('PUT', '/dreams/:id/times/:time', (env, req, b, { id, time }, lang) => dreams.saveTime(env, req, id, time, b, lang));
on('DELETE', '/dreams/:id/times/:time', (env, req, b, { id, time }, lang) => dreams.removeTime(env, req, id, time, lang));
on('GET', '/dreams/:id/talk', (env, req, b, { id }) => talk.readTalk(env, req, id));
on('POST', '/dreams/:id/talk', (env, req, b, { id }) => talk.addMessage(env, req, id, b));
on('PUT', '/dreams/:id/talk', (env, req, b, { id }) => talk.closeTalk(env, req, id, b));
on('PUT', '/dreams/:id/talk/read', (env, req, b, { id }) => talk.markRead(env, req, id, b));
on('DELETE', '/dreams/:id/talk/:message', (env, req, b, { id, message }) => talk.deleteMessage(env, req, id, message));
on('PUT', '/dreams/:id/reactions', (env, req, b, { id }) => reactions.react(env, req, id, b));
on('PUT', '/dreams/:id/reactions/read', (env, req, b, { id }) => reactions.markSeen(env, req, id, b));
on('DELETE', '/dreams/:id/reactions/:reaction', (env, req, b, { id, reaction }) => reactions.dropReaction(env, req, id, reaction));
on('PUT', '/dreams/:id/photo/:kind', (env, req, b, { id, kind }, lang) => dreams.putPhoto(env, req, id, kind, lang), true);
on('PUT', '/dreams/:id/steps', (env, req, b, { id }, lang) => dreams.sortSteps(env, req, id, b, lang));
on('PUT', '/dreams/:id/place', (env, req, b, { id }) => dreams.placeDream(env, req, id, b));
on('PUT', '/dreams/:id/photos', (env, req, b, { id }, lang) => dreams.sortPhotos(env, req, id, b, lang));
on('GET', '/dreams/:id/photos/:photo', (env, req, b, { id, photo }) => dreams.getPhoto(env, req, id, photo));
on('PUT', '/dreams/:id/photos/:photo', (env, req, b, { id, photo }, lang) => dreams.putCredit(env, req, id, photo, b, lang));
on('DELETE', '/dreams/:id/photos/:photo', (env, req, b, { id, photo }, lang) => dreams.deletePhoto(env, req, id, photo, lang));
on('GET', '/guests', (env, req) => guests.guests(env, req));
on('POST', '/guests', (env, req, b) => guests.inviteGuest(env, req, b));
on('DELETE', '/guests/:id', (env, req, b, { id }) => guests.endGuest(env, req, id));
on('GET', '/invitations', (env, req) => guests.invitations(env, req));
on('POST', '/invitations/:id', (env, req, b, { id }) => guests.acceptInvitation(env, req, id));
on('GET', '/shared', (env, req) => dreams.sharedLists(env, req));
on('GET', '/shared/:id', (env, req, b, { id }) => dreams.sharedList(env, req, id));
on('GET', '/link/:token', (env, req, b, { token }) => dreams.linkedList(env, token));
on('GET', '/link/:token/dreams/:id/photos/:photo', (env, req, b, { token, id, photo }) => dreams.linkedPhoto(env, token, id, photo));

// The garden (server/garden.ts): opaque bytes only, for its owner and the one person they chose.
on('GET', '/garden', (env, req) => garden.gardensView(env, req));
on('POST', '/garden', (env, req, b) => garden.create(env, req, b));
on('DELETE', '/garden/:id', (env, req, b, { id }) => garden.turnOff(env, req, id));
on('POST', '/garden/:id/restore', (env, req, b, { id }) => garden.turnOn(env, req, id));
on('GET', '/garden/:id/ring', (env, req, b, { id }) => garden.ringView(env, req, id));
on('POST', '/garden/:id/ring', (env, req, b, { id }) => garden.addRing(env, req, id, b));
on('DELETE', '/garden/:id/ring/:one', (env, req, b, { id, one }) => garden.dropRing(env, req, id, one));
on('POST', '/garden/:id/ring/:one/restore', (env, req, b, { id, one }) => garden.takeRing(env, req, id, one));
on('PUT', '/garden/:id/own', (env, req, b, { id }) => garden.saveOwn(env, req, id, b));
on('PUT', '/garden/:id/keys', (env, req, b, { id }) => garden.saveKeys(env, req, id, b));
on('POST', '/garden/:id/devices', (env, req, b, { id }) => garden.addDevice(env, req, id, b));
on('DELETE', '/garden/:id/devices/:device', (env, req, b, { id, device }) => garden.removeDevice(env, req, id, device));
on('GET', '/garden/:id/entries', (env, req, b, { id }) => garden.entriesView(env, req, id));
on('POST', '/garden/:id/changes', (env, req, b, { id }) => garden.change(env, req, id, b));
on('GET', '/garden/:id/photos/:photo', (env, req, b, { id, photo }) => garden.getPhoto(env, req, id, photo));
on('PUT', '/garden/:id/photos/:photo', (env, req, b, { id, photo }) => garden.putPhoto(env, req, id, photo), true);
on('POST', '/garden/:id/guest', (env, req, b, { id }) => garden.invite(env, req, id, b));
on('PUT', '/garden/:id/guest', (env, req, b, { id }) => garden.accept(env, req, id, b));
on('POST', '/garden/:id/rotation', (env, req, b, { id }) => garden.startRotation(env, req, id, b));
on('PUT', '/garden/:id/rotation', (env, req, b, { id }) => garden.rotateEntries(env, req, id, b));
on('POST', '/garden/:id/rotation/finish', (env, req, b, { id }) => garden.finishRotation(env, req, id, b));
on('PUT', '/garden/:id/rotation/messages', (env, req, b, { id }) => gardenTalk.rotateMessages(env, req, id, b));
on('GET', '/garden/:id/messages', (env, req, b, { id }) => gardenTalk.messagesView(env, req, id));
on('POST', '/garden/:id/messages', (env, req, b, { id }) => gardenTalk.say(env, req, id, b));
on('POST', '/garden/:id/messages/erase', (env, req, b, { id }) => gardenTalk.erase(env, req, id, b));
on('POST', '/garden/:id/messages/copies', (env, req, b, { id }) => gardenTalk.copies(env, req, id, b));
on('GET', '/garden/:id/incoming', (env, req, b, { id }) => gardenTalk.incoming(env, req, id));
on('PUT', '/garden/:id/entries/:entry/talk', (env, req, b, { id, entry }) => gardenTalk.close(env, req, id, entry, b));
on('PUT', '/garden/:id/reads', (env, req, b, { id }) => gardenTalk.saveReads(env, req, id, b));

const decoded = (v: string): string => {
  try {
    return decodeURIComponent(v);
  } catch {
    return fail(404, 'request.notFound');
  }
};

/** A JSON body: an account image is about 70 KB, a dream far less, unless it comes out of the garden with its journal. */
const MAX_JSON = 300_000;
/** A garden's: its index and an entry, encrypted, in base64. */
const MAX_GARDEN = 700_000;

export async function onRequest(context: EventContext<Env, 'path', unknown>): Promise<Response> {
  const { request, env, params } = context;
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  const lang = pickLang(request);
  try {
    for (const r of routes) {
      const m = r.method === request.method && path.match(r.re);
      if (!m) continue;
      // Untrusted JSON: each handler reads the fields it needs and checks them.
      let body: Body = {};
      if (!r.raw && request.method !== 'GET' && request.method !== 'DELETE') {
        const text = await request.text();
        if (text.length > (path.startsWith('/garden') ? MAX_GARDEN : MAX_JSON)) fail(413, 'request.tooBig');
        try {
          body = text ? JSON.parse(text) : {};
        } catch {
          fail(400, 'request.badJson');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      }
      const groups = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decoded(v)]));
      return await r.fn(env, request, body, groups, lang);
    }
    fail(404, 'request.notFound');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    if (e instanceof Refusal) return json({ error: e.text(lang), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
