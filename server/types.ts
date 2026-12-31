// The environment, the table rows and the request bodies.
import type { Audience, Category, Due, Since, Status } from '../shared/dream.ts';

export interface Env {
  /** Pigeon's database, where Pissenlit has its own tables. */
  DB: D1Database;
  /** The shared database of descaps.ca (Potluck's): the accounts, their sessions and addresses, and the groups. */
  PL?: D1Database;
  /** The secret every app of descaps.ca holds: it keys the emailed codes and decrypts the mail key. Never change it. */
  ACCOUNTS_SECRET?: string;
  /** The domain the session cookie is set for (descaps.ca), so that one sign-in is valid in every app. */
  COOKIE_DOMAIN?: string;
  /** '1' on a local run: without a mail key, the codes are not emailed but shown on the page. */
  DEV?: string;
  /** '1' with DEV=1 (the tests): new passwords are not checked against known breaches, so nothing leaves the machine. */
  OFFLINE?: string;
  /** Pissenlit's address on the shared domain: elsewhere (pages.dev), people are sent there, to share the session. */
  PISSENLIT_URL?: string;
}

/** An untrusted JSON body: each handler reads the fields it needs and checks them. */
export type Body = Record<string, unknown>;

export interface DreamRow {
  id: string;
  owner: string;
  title: string;
  category: Category;
  /** The owner's own category it is in; `category` is then the one it goes by without it. */
  custom: string | null;
  /** 0 when not specified: since_kind and since_at then mean nothing. */
  since_known: number;
  since_kind: Exclude<Since['kind'], 'unknown' | 'age'>;
  since_at: string | null;
  why: string | null;
  url: string | null;
  status: Status;
  due: string | null;
  due_kind: Due['kind'] | null;
  due_at: string | null;
  /** The ages typed; since_at and due_at are then their years, or null without a date of birth. */
  since_age: number | null;
  due_age: number | null;
  done_on: string | null;
  thanks: string | null;
  memory: string | null;
  /** The id of the time these three are of (server/times.ts); null for the one that was always there. */
  first_time: string | null;
  again: number;
  steps: string;
  audience: Audience;
  inbox: number;
  /** For its owner alone, as `rank`: what someone else is sent (told, in dreams.ts) has it only while `odds_shown` is 1. */
  odds: number | null;
  odds_theme: string | null;
  odds_shown: number;
  rank: string | null;
  created: string;
  updated: string;
  deleted: string | null;
}
export interface ListRow {
  owner: string;
  id: string;
  name: string;
  link: string | null;
  hidden: string;
  /** 1 when the form of a new dream starts on « like my list ». */
  follow: number;
  names: string;
  category_order: string;
  odds_theme: string | null;
}
