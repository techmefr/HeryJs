# Étude : HeryJs génère les mocks du front (format shamock)

Statut : étude, rien n'est implémenté. Document de travail à supprimer ou à transformer en spec.

## Idée

Le backend connaît ses routes, ses schémas Zod, ses factories et ses vraies réponses. Il peut écrire un fichier JSON de mocks que le front rejoue avec shamock, hors ligne, sans backend lancé. Les mocks suivent le contrat réel au lieu d'être écrits à la main et de dériver.

Le format JSON est le seul contrat. HeryJs n'importe pas shamock à l'exécution, et shamock n'importe jamais HeryJs.

## Format visé (celui de `installMock({ routes })`)

```json
{
  "POST /auth/login": { "data": { "token": "..." }, "messages": [] },
  "POST /blog-posts/search": { "data": [], "meta": { "page": 1, "limit": 15, "last_page": 1, "total": 0 }, "messages": [] },
  "POST /blog-posts/search #1a2b3c4d": { "data": [{ "id": "..." }], "meta": { "page": 1, "limit": 15, "last_page": 1, "total": 1 }, "messages": [] },
  "POST /blog-posts/create #9f8e7d6c": { "$status": 400, "$body": { "error": { "status": 400, "key": "validation.failed", "message": "...", "details": {} } } }
}
```

- Clé `METHOD /path`, plus `?query` canonique si besoin, plus ` #<hash>` pour distinguer des corps de requête différents sur la même route.
- `#<hash>` = `bodyKey(body)` de shamock : FNV-1a 32 bits du JSON aux clés triées. Une clé avec hash gagne sur la clé sans hash, qui sert de réponse par défaut.
- Un statut autre que 2xx s'écrit `{ "$status", "$body" }`.

La plupart des routes HeryJs sont des `POST` avec body (`search`, `create`, `update`, `delete`, `restore`). Le `#hash` répond donc directement à la question « plusieurs scénarios sur une même route ».

## Ce qui existe déjà dans HeryJs

| Besoin | Existant |
|---|---|
| Liste des routes | `hery routes --json` : boot Nest en mémoire, `IntrospectionService.all()` (`packages/cli/src/commands/routes.ts`, `src/technical/introspection/introspection.service.ts`) |
| Schémas et statuts | `hery openapi` depuis les blueprints (`packages/cli/src/lib/openapi.ts`, `openapi-paths.ts`, `openapi-schemas.ts`), sans valeurs d'exemple |
| Vraies réponses | `examples/blog-post/doc-examples.spec.ts` : supertest sur AppModule, scénarios `{ method, path, request, response }`, écrits avec `DOC_EXAMPLES_WRITE=true` (`pnpm docs:examples`) |
| Données factices | factories faker (`examples/blog-post/blog-post.factory.ts`), seeders, `prisma/seed.ts` |
| Enveloppes | succès `{ data, meta?, messages }` (`src/technical/http/envelope.ts`), erreur `{ error: { status, key, message, details? } }` (`domain-exception.filter.ts`), validation = 400 `validation.failed` |
| Ajout d'une commande | `packages/cli/src/commands/<x>.ts` enregistrée dans `packages/cli/src/hery.ts` |

## Deux façons de produire les corps

### A. Enregistrer de vraies réponses (recommandé pour commencer)

Généraliser le mécanisme de `doc-examples.spec.ts` : les mêmes scénarios produisent, en plus des exemples de doc, un fichier shamock.

- Fidélité maximale : c'est la vraie réponse, enveloppe, pagination et erreurs comprises.
- Presque tout existe déjà : il manque une sortie au format shamock et le calcul de `#hash`.
- Limite : il faut Postgres (même prérequis que les tests e2e), et les données dépendent du seed. Il faut un seed déterministe (faker avec graine fixe, horloge fake) pour que le fichier ne change pas à chaque export.

### B. Générer depuis les blueprints et les factories (plus tard)

Construire les corps à partir des schémas OpenAPI et des factories, sans base.

- Pas de Postgres, export rapide en CI.
- Couvre facilement les cas vides, la pagination et les 400 de validation.
- Plus de code, et un risque d'écart avec le runtime (règles RLS, capabilities, champs calculés).

## Proposition

1. Commande `hery mocks:export -o mocks.json`, ou option du script `docs:examples`, qui écrit le fichier depuis les scénarios enregistrés (voie A).
2. Une réponse par défaut par route (clé sans hash), plus une clé `#hash` par scénario utile : liste vide, liste paginée, erreur de validation, 403, 404.
3. Les routes d'auth (`login`, `me`) sont incluses, sinon le front ne démarre pas.
4. Le fichier est committé (ou publié avec le client généré) et versionné avec l'API.
5. Le front l'utilise ainsi : `installMock({ baseUrl, routes: mocks, unhandled: 'error' })`.

## Questions ouvertes

- Calcul de `#hash` : réimplémenter FNV-1a (une dizaine de lignes) ou mettre `shamock` en devDependency du CLI pour importer `bodyKey` ? La devDependency évite un écart d'algorithme et ne couple pas le runtime.
- Faut-il un `scenarios` shamock par cas (`empty`, `loggedOut`, `validationError`) plutôt que des `#hash` ? Les deux se combinent.
- Données variables (ids, dates, jetons) : les figer au seed ou les remplacer à l'export.
- Voie B un jour : réutiliser `buildOpenApiDocument` et les factories des blueprints.

Voir aussi `shamock/STUDY-backend-generated-mocks.md`.
