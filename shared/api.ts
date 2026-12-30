// What the API sends and takes (functions/api/, src/ui/).
import type { Audience, Category, Drawing, Since, Status } from './dream.ts';

export interface Ok {
  ok: true;
}
export interface ErrorResponse {
  error: string;
  code: string;
}
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
}
export interface SessionView {
  enabled: boolean;
  /** Pissenlit's own address on the shared domain, where the session is shared; null when not set. */
  site: string | null;
  signedIn: boolean;
  email: string | null;
  name: string | null;
  lang: string | null;
  needsEmail: boolean;
  image: string | null;
  groups: MyGroup[];
}

export type ShareKind = 'group' | 'family' | 'member';
export interface ShareTarget {
  kind: ShareKind;
  id: string;
}
/** A share with its name, for its owner. */
export interface ShareView extends ShareTarget {
  name: string;
  group: string;
}
/** One of my groups, to share with. */
export interface ShareGroup {
  id: string;
  name: string;
  families: { id: string; name: string }[];
  members: { id: string; name: string }[];
}
/** GET /api/partners: whom the groups' organizers declared as my partner, one per person; never anyone else's couple. */
export interface PartnerView {
  /** Their places in my groups, the declared one first. */
  ids: string[];
  name: string;
  group: string;
}

export interface Step {
  text: string;
  done: boolean;
}
export interface Note {
  id: string;
  text: string;
  created: string;
}
/** A message of a dream's discussion. `name`: whoever wrote it, the only thing said of them. */
export interface Message {
  id: string;
  name: string;
  text: string;
  created: string;
  /** Written by whoever asks. */
  mine: boolean;
}
/** GET /api/dreams/:id/talk, the oldest first, and what every change to it answers. */
export interface TalkView {
  messages: Message[];
  /** False for its owner alone, once nobody else sees the dream: nobody writes then. */
  shared: boolean;
  closed: boolean;
  /** Which account this is (opaque, and another on each dream), and the name it signs with: sent back with a message. */
  me: string;
  name: string;
}
/** How many messages a dream of mine has, and the id of the last one. */
export interface TalkState {
  count: number;
  last: string;
}
/** A photo's address, and its credit if it has one. */
export interface Photo {
  id: string;
  url: string;
  author: string | null;
  license: string | null;
  source: string | null;
}
export interface Dream {
  id: string;
  title: string;
  /** One of the app's, always; `custom`: the owner's own category it is in, if any (see placeIn). */
  category: Category;
  custom: { id: string; drawing: Drawing } | null;
  since: Since;
  why: string | null;
  url: string | null;
  status: Status;
  due: string | null;
  doneOn: string | null;
  thanks: string | null;
  memory: string | null;
  steps: Step[];
  /** In order, the main one first. */
  photos: Photo[];
  memoryPhotos: Photo[];
  created: string;
  /** Someone else's message there that I have not seen. */
  unread?: boolean;
  /** What only its owner gets. `talk`: when it has messages. */
  own?: { audience: Audience; shares: ShareView[]; inbox: boolean; notes: Note[]; updated: string; talk?: TalkState };
}
/** A category of a list. `name`: null for the app's own name; `drawing`: null for the app's categories. */
export interface CategoryView {
  id: string;
  name: string | null;
  drawing: Drawing | null;
  /** For its owner, and one of their own: its dreams, those to sort and in the bin included. */
  count?: number;
  /** On the page only: the garden, closed. */
  locked?: boolean;
}
export interface ListView {
  name: string;
  dreams: Dream[];
  /** In order: all of them for their owner; for someone else, only those that hold a dream they see. */
  categories: CategoryView[];
  /** What only its owner gets, on their own list. */
  own?: {
    shares: ShareView[];
    hidden: Category[];
    link: string | null;
    /** Whether the form of a new dream starts on « like my list »; the server itself never makes one visible for it. */
    follow: boolean;
    /** My garden, if I have one: where its tile stands among the categories, and whether it is hidden while closed. */
    garden: { at: number; hidden: boolean } | null;
  };
}
/** POST /api/dreams/:id/erase: what was read of it; changed since, it is not erased. */
export interface EraseInput {
  updated: string;
  notes: string[];
  photos: string[];
  /** The last message its owner accepted to lose with it, null or absent for none: with one after it, it is not erased. */
  talk?: string | null;
}
/** A list shared with me. */
export interface SharedList {
  id: string;
  name: string;
  count: number;
  /** A message I have not seen, on one of its dreams. */
  unread?: boolean;
}
export interface Deleted {
  id: string;
  title: string;
  deleted: string;
}
/** A web page read for a new dream. `blocked`: the site did not answer; the title then comes from the address. */
export interface PageRead {
  url: string;
  site: string;
  title: string;
  image: string | null;
  category: Category;
  blocked: boolean;
}
/** POST /api/dreams (title, category and since needed) and PUT /api/dreams/:id (only what changes). */
export interface DreamInput {
  title?: string;
  /** One of the app's, or the id of one of mine. */
  category?: string;
  /** Null with one of the app's: out of my own, even into the one it went by. */
  custom?: null;
  since?: Since;
  why?: string | null;
  url?: string | null;
  status?: Status;
  due?: string | null;
  doneOn?: string | null;
  thanks?: string | null;
  memory?: string | null;
  steps?: Step[];
  /** Private when a new dream does not say. */
  audience?: Audience;
  shares?: ShareTarget[];
  inbox?: boolean;
  /** For a new dream that comes out of the garden: when it was planted, and its journal. */
  created?: string;
  notes?: { text: string; created: string }[];
  /** A photo to fetch from the web, for a new dream. */
  photoUrl?: string | null;
}
