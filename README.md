# Pissenlit

[Français](LISEZMOI.md)

A list of dreams, for one person: what they want to live, since when they have dreamed of it, and the memory of the day it
came true. Each dream is a seed of a dandelion; the day it happens, the seed flies away. One of the apps of
[descaps.ca](https://descaps.ca), with the same account and the same groups. No ads, free software (AGPL-3.0).

## What it does

- **Dreams**, in fifteen categories (each may be hidden, or all the empty ones at once, on the device in hand): since when (not
  specified, a year, about so many years, childhood, an exact day), why, a link, a loose deadline, small steps.
- **Come true**: the day, thanks to whom, a few words and photos of the memory.
- **Photos**: up to twelve of a dream, and twelve of its memory, in the order chosen, each with an optional credit (author,
  license, link). They take turns on the tiles, one at a time, unless less motion is asked for.
- **A journal** per dream, for its owner alone.
- **Paste a link**: the page's title and photo make a new dream, or wait in « To sort ». On Android, the installed app is
  in the system's Share menu.
- **Sharing**, read only: the whole list or a single dream, with groups, sub-groups and people of descaps.ca, or by a
  secret link that can be ended. The page that shares says how many dreams are private, and makes visible those chosen.
  « See as… » shows what someone really sees.
- A deleted dream can be brought back for 30 days; everything written can be downloaded as text.
- Twelve languages, light and dark, installable.

## Who sees what

| A dream… | Its owner | Those the list is shared with | Those chosen for it | The secret link |
|---|---|---|---|---|
| like the list | yes | yes | | yes |
| for certain people | yes | no | yes | no |
| private, to sort, or deleted | yes | no | no | no |

A new dream is private until its owner says otherwise. Only the owner changes anything. The journal never leaves for anyone else. Who is in a group is read at each request:
whoever leaves it loses access. The rules are in [server/access.ts](server/access.ts), tested in
[test/api.test.mjs](test/api.test.mjs).

The texts are not encrypted in the database: whoever administers it can read them.

## How it is built

Cloudflare Pages and Functions, D1, TypeScript; no framework in the page. Accounts, groups, languages and the installable
app come from [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` is Pigeon's database, where Pissenlit has its own tables (`dream…`), tracked in `pissenlit_migrations`.
- `PL` is the shared database of descaps.ca (Potluck's). Pissenlit reads the groups and signs people in; it never changes
  its schema.
- Photos are kept in the database, shrunk by the page first (about 300 KB each); an account may keep 60 MB of them, and
  all the accounts together 300 MB, as the database is Pigeon's too and stops at 500 MB. Only
  [server/photos.ts](server/photos.ts) touches them, so they can move elsewhere. `dream_photos`, from before there could
  be several, is only kept as it was.

## Run it

```bash
npm install
cp wrangler.example.toml wrangler.toml
npx descaps-secrets local
npm run db:local
npm run dev
```

Then open http://localhost:8796 and sign up: the code shows on the page.

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` are what the CI runs.

## Put it online

`npx descaps-secrets check`, then `push` (see descaps-common), and `npm run db:remote` for the migrations, before the code
that needs them. Every push to `main` is deployed once the tests pass; the deploy stops if a migration is missing.
