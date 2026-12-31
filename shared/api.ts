// What the API sends and takes (functions/api/, src/ui/).
import type { Audience, Category, Drawing, Due, Odds, OddsTheme, Since, Status } from './dream.ts';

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
  /** The person's own date of birth (YYYY-MM-DD), null without one; absent when it could not be read. Never anyone else's. */
  birthDate?: string | null;
  groups: MyGroup[];
}

/** `guest`: someone invited by an address, in none of my groups. */
export type ShareKind = 'group' | 'family' | 'member' | 'guest';
export interface ShareTarget {
  kind: ShareKind;
  id: string;
}
/** A share with its name, for its owner. `journal`: whether it lets my journal be read too. */
export interface ShareView extends ShareTarget {
  name: string;
  group: string;
  journal: boolean;
  /** Of the list: whether it lets my priorities be seen. */
  ranks: boolean;
  /** A guest who has not accepted yet, and sees nothing until then: until when it waits. `name` is then the address. */
  waiting?: string;
}
/**
 * What becomes of the journal for a share. `keep`: stays as it is on the server, so a page that is late never turns it on.
 * `{ notes }`: turned on now, for the notes to come and those already written that were chosen (their ids).
 */
export type JournalInput = 'keep' | { notes: string[] };
/** A share as it is sent. Without `journal`, the journal is private: a page from before says nothing of it. */
export interface ShareInput extends ShareTarget {
  journal?: JournalInput;
  /** Of the list: whether they see my priorities. Not said, it stays as it is: a page that is late changes nothing. */
  ranks?: boolean;
}
/** GET /api/guests: whom I invited by an address, by that address while it waits, then by the name they go by. */
export interface GuestView {
  id: string;
  name: string;
  waiting?: string;
}
/** GET /api/invitations: what waits for me, by which of my addresses, and the name I would be known by. */
export interface GuestInvitation {
  id: string;
  /** Whose list it is. */
  name: string;
  email: string;
}
export interface InvitationsView {
  invitations: GuestInvitation[];
  me: string;
  /** Where I accepted one, and see nothing for now. */
  quiet: SharedList[];
}
/** One of my groups, to share with. */
export interface ShareGroup {
  id: string;
  name: string;
  families: { id: string; name: string }[];
  members: { id: string; name: string; waiting?: string }[];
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
/** A note of someone else's journal, that they let me read. */
export interface JournalNote {
  text: string;
  created: string;
}
/** What one person answered a dream or a message with. `name`: whose it is, the only thing said of them. */
export interface Reaction {
  id: string;
  emoji: string;
  name: string;
  /** Of whoever asks. */
  mine: boolean;
  /** Someone else's, on my dream or my message, that I have not seen. */
  news?: true;
}
/** PUT /api/dreams/:id/reactions, answered by the TalkView. */
export interface ReactionInput {
  /** The message it is on; null for the dream itself. */
  on: string | null;
  /** One of shared/reactions.ts, in the place of mine if there is one; null takes mine away. */
  emoji: string | null;
  /** As the TalkView gave them. */
  me: string;
  name: string;
}
/** A message of a dream's discussion. `name`: whoever wrote it, the only thing said of them. */
export interface Message {
  id: string;
  name: string;
  text: string;
  created: string;
  /** Written by whoever asks. */
  mine: boolean;
  /** Absent without any. */
  reactions?: Reaction[];
}
/** GET /api/dreams/:id/talk, the oldest first, and what every change to it answers. */
export interface TalkView {
  messages: Message[];
  /** On the dream itself. */
  reactions: Reaction[];
  /** False for its owner alone, once nobody else sees the dream: nobody writes then. */
  shared: boolean;
  closed: boolean;
  /** Which account this is (opaque, and another on each dream), and the name it signs with: sent back with a message. */
  me: string;
  name: string;
}
/** How many messages a dream of mine has, and the id of the last one, null without any; and the same of its reactions, those on its messages included. */
export interface TalkState {
  count: number;
  last: string | null;
  reactions?: { count: number; last: string };
}
/** A note of my own journal. */
export interface Note extends JournalNote {
  id: string;
  /** Not in a garden: kept for me alone, whatever is shared; and the shares (their targets) that read it now. */
  alone?: boolean;
  readers?: string[];
}
/** POST /api/dreams/:id/notes (with its text) and PUT /api/dreams/:id/notes/:note. */
export interface NoteReaders {
  /** For me alone, whatever is shared. */
  alone?: boolean;
  /** The shares (their targets) I was told would read it: nobody else does, and nobody when it is not said. */
  readers?: string[];
}
/** A photo's address, and its credit if it has one. */
export interface Photo {
  id: string;
  url: string;
  author: string | null;
  license: string | null;
  source: string | null;
}
/** One of the times a dream came true. */
export interface Time {
  id: string;
  /** A day, a month or a year, exact or about (isWhen); empty for one from before that never said. */
  on: string;
  thanks: string | null;
  memory: string | null;
  /** In order, the main one first. */
  photos: Photo[];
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
  /** For when: a few words of one's own, and what the app can read and sort by. */
  due: string | null;
  dueOn: Due | null;
  /**
   * Its first time, as the pages from before know it: `doneOn` is then a day, always, and `memoryPhotos` are of that time
   * alone. Today's page reads `times`.
   */
  doneOn: string | null;
  thanks: string | null;
  memory: string | null;
  /** Every time it came true, the latest first; `first`: the id of the one above. */
  times: Time[];
  first: string;
  /** Come true, and still a dream to come: its owner would like to do it again. */
  again: boolean;
  steps: Step[];
  /** In order, the main one first. */
  photos: Photo[];
  memoryPhotos: Photo[];
  created: string;
  /** For someone else: how likely it is, only when its owner shows it. */
  odds?: Odds;
  /** For someone else: its position among the owner's priorities, in its category and among those they see, when they are shown. */
  place?: number;
  /** For someone else: the notes of the journal its owner lets them read, if any. */
  journal?: JournalNote[];
  /** Someone else's message there that I have not seen, or their reaction to my dream or my message. */
  unread?: boolean;
  /** What only its owner gets. `talk`: when it has messages or reactions; `rank`: its place among those of its category (rankOf). */
  own?: {
    audience: Audience;
    shares: ShareView[];
    inbox: boolean;
    notes: Note[];
    updated: string;
    talk?: TalkState;
    odds: Odds | null;
    /** Whether those who see the dream see that too: never when it is not said, nor by the secret link. */
    oddsShown: boolean;
    rank: string;
  };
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
    /** The theme that says how likely a dream not answered yet is. */
    oddsTheme: OddsTheme;
    /** My garden, if I have one: where its tile stands among the categories, and whether it is hidden while closed. */
    garden: { at: number; hidden: boolean } | null;
  };
}
/** PUT /api/list/audience: who sees these dreams of mine from now on, all at once. */
export interface AudienceInput {
  /** Each dream once, as it was read (`updated`). `shares`: for « some » only. */
  sets: { audience: Audience; shares?: ShareInput[]; dreams: { id: string; updated: string }[] }[];
  /** What the page said of my list (the targets it is shared with, whether it has a secret link), to make a dream follow it. */
  list?: { shares: string[]; link: boolean };
}
/** Those changed, and their new `updated`: any other asked for was changed elsewhere meanwhile, and left alone. */
export interface AudienceResult {
  updated: string;
  done: string[];
  /** The own shares each of them had, to put back; none for one that was not « some ». */
  was: Record<string, ShareInput[]>;
}
/** POST /api/dreams/:id/erase: what was read of it; changed since, it is not erased. */
export interface EraseInput {
  updated: string;
  notes: string[];
  photos: string[];
  /** Its times but the first; absent from a page that does not know them: then it is not erased if it has any. */
  times?: string[];
  /** The last message its owner accepted to lose with it, null or absent for none: with one after it, it is not erased. */
  talk?: string | null;
  /** The same for the last reaction. */
  reactions?: string | null;
  /** When they were copied elsewhere, the latest `created` of them: another emoji chosen since, it is not erased. */
  reacted?: string | null;
}
/** A list shared with me. */
export interface SharedList {
  id: string;
  name: string;
  count: number;
  /** The invitations by address I see it through, to leave it. */
  guest?: string[];
  /** A message I have not seen, or a reaction meant for me, on one of its dreams. */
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
/** POST /api/dreams/:id/times (`on` needed) and PUT /api/dreams/:id/times/:time (only what changes). */
export interface TimeInput {
  /** For one more: made by the page, so that asking again after a lost answer does not add it twice. */
  id?: string;
  on?: string;
  thanks?: string | null;
  memory?: string | null;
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
  dueOn?: Due | null;
  /** This page knows the ages: its « not specified » takes one out, where a page from before says it unasked. */
  ages?: true;
  odds?: Odds | null;
  /** Of a dream that says it, and not with a new one: `odds: null` takes it back. */
  oddsShown?: boolean;
  doneOn?: string | null;
  thanks?: string | null;
  memory?: string | null;
  /** Which time those three are of: the first one, by its id. Without it, they are refused once another took its place. */
  first?: string;
  /** For a new dream that comes out of the garden: the other times it came true. */
  times?: TimeInput[];
  again?: boolean;
  steps?: Step[];
  /** Private when a new dream does not say. */
  audience?: Audience;
  shares?: ShareInput[];
  inbox?: boolean;
  /** For a new dream that comes out of the garden: when it was planted, and its journal. */
  created?: string;
  notes?: { text: string; created: string }[];
  /** A photo to fetch from the web, for a new dream. */
  photoUrl?: string | null;
}
