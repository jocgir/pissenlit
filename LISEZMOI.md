# Pissenlit

[English](README.md)

Une liste de rêves, pour une personne : ce qu'elle veut vivre, depuis quand elle en rêve, et le souvenir du jour où c'est
arrivé. Chaque rêve est une graine de pissenlit; le jour où il se réalise, la graine s'envole. Une des applications de
[descaps.ca](https://descaps.ca), avec le même compte et les mêmes groupes. Sans publicité, logiciel libre (AGPL-3.0).

## Ce qu'elle fait

- **Des rêves**, dans quinze catégories (chacune peut être masquée, ou toutes les vides d'un coup, sur l'appareil utilisé) : depuis quand (non précisé, une année, environ tant d'années,
  l'enfance, un jour précis), pourquoi, un lien, une échéance souple, de petites étapes.
- **Accompli** : le jour, grâce à qui, quelques mots et des photos du souvenir.
- **Les photos** : jusqu'à douze par rêve, et douze pour son souvenir, dans l'ordre choisi, chacune avec un crédit
  facultatif (auteur, licence, lien). Elles se relaient sur les tuiles, une à la fois, sauf si on a demandé moins
  d'animations.
- **Un journal** par rêve, pour son propriétaire seulement.
- **Coller un lien** : le titre et la photo de la page font un nouveau rêve, ou attendent dans « À trier ». Sur Android,
  l'app installée est dans le menu Partager du système.
- **Le partage**, en lecture seule : toute la liste ou un seul rêve, avec des groupes, des sous-groupes et des personnes de
  descaps.ca, ou par un lien secret qu'on peut désactiver. La page de partage dit combien de rêves sont
  privés, et rend visibles ceux qu'on choisit. « Voir comme… » montre ce qu'une personne voit vraiment.
- Un rêve supprimé peut être repris pendant 30 jours; tout ce qui est écrit se télécharge en texte.
- Douze langues, clair et sombre, installable.

## Qui voit quoi

| Un rêve… | Son propriétaire | Ceux avec qui la liste est partagée | Ceux choisis pour lui | Le lien secret |
|---|---|---|---|---|
| comme la liste | oui | oui | | oui |
| pour certaines personnes | oui | non | oui | non |
| privé, à trier ou supprimé | oui | non | non | non |

Un nouveau rêve est privé tant que son propriétaire n'en décide pas autrement. Seul le propriétaire peut modifier. Le journal ne part jamais vers quelqu'un d'autre. La composition d'un groupe est lue à
chaque requête : qui le quitte perd l'accès. Les règles sont dans [server/access.ts](server/access.ts), testées dans
[test/api.test.mjs](test/api.test.mjs).

Les textes ne sont pas chiffrés dans la base de données : la personne qui l'administre peut les lire.

## Comment elle est faite

Cloudflare Pages et Functions, D1, TypeScript; aucun cadriciel dans la page. Les comptes, les groupes, les langues et l'app
installable viennent de [descaps-common](https://github.com/jocgir/descaps-common).

- `DB` est la base de Pigeon, où Pissenlit a ses propres tables (`dream…`), suivies dans `pissenlit_migrations`.
- `PL` est la base partagée de descaps.ca (celle de Potluck). Pissenlit y lit les groupes et y connecte les gens; elle n'en
  change jamais le schéma.
- Les photos sont dans la base, réduites d'abord par la page (environ 300 Ko chacune); un compte peut en garder 60 Mo, et
  tous les comptes ensemble 300 Mo, car la base est aussi celle de Pigeon et s'arrête à 500 Mo. Seul
  [server/photos.ts](server/photos.ts) y touche, pour pouvoir les déplacer un jour. `dream_photos`, d'avant qu'il puisse y
  en avoir plusieurs, est seulement gardée telle quelle.

## La lancer

```bash
npm install
cp wrangler.example.toml wrangler.toml
npx descaps-secrets local
npm run db:local
npm run dev
```

Ouvrez ensuite http://localhost:8796 et inscrivez-vous : le code s'affiche dans la page.

`npm run lint`, `npm run typecheck`, `npm test` et `npm run build` sont ce que la CI exécute.

## La mettre en ligne

`npx descaps-secrets check`, puis `push` (voir descaps-common), et `npm run db:remote` pour les migrations, avant le code
qui en a besoin. Chaque push sur `main` est déployé une fois les tests réussis; le déploiement s'arrête s'il manque une
migration.
