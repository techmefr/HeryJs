---
title: The module system
description: hery install — the optional layer, à la carte or as a full package, and why it never edits your app module.
---

The kernel, `@heryjs/core`, is what every project gets. Everything beyond it — search engines, GraphQL, WebSockets, mail, storage, exports, imports, an outbound HTTP client, webhooks, an admin panel — is a module, installed with `hery install` and removed with `hery uninstall`.

A module is an npm package. `hery install` adds the dependencies it declares, runs its `install()` once, declares it in the `modules` of `hery.config.ts` and lists its contract in `src/hery.modules.ts`. `HeryModule.forRoot` reads those two and imports the module's Nest module at boot, so `src/app.module.ts` never names it.

Where the module's runtime lives depends on where the package is. Installed in `node_modules`, it runs from the package and nothing is copied. In a checkout of the framework, where each module is a workspace under `packages/`, its `src/runtime/` is copied into `src/modules/<name>`.

The official modules are held to the same conventions as the kernel: a guard and a policy on every route, tenant scoping, and a paged collection route wherever one is exposed.

## Listing and installing

```bash
pnpm hery module:list                      # what is available
pnpm hery install storage                  # one
pnpm hery install storage mail graphql     # several
pnpm hery install --all                    # the full package
```

`install` takes a variadic list of module ids. In a project, `module:list` lists the modules found among its dependencies; naming one that is not there yet adds `@heryjs/<name>` first, next to the `@heryjs/core` the project already has. `--all` installs every module `module:list` shows — it _ignores_ any names given alongside it, and in a framework checkout that includes both search drivers, which is rarely what you want.

Running `pnpm hery install` with no arguments prints `nothing to install` and exits 0. An unknown id reports itself and sets a failing exit code, but the other names in the same invocation are still installed.

## What is available

| Id                      | What it adds                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `search-elasticsearch`  | Swaps free-text search onto Elasticsearch — docker service, driver, DI wiring.                                                        |
| `search-meilisearch`    | The same, onto Meilisearch.                                                                                                           |
| `graphql`               | A GraphQL endpoint (Apollo driver) with a session guard mirroring the REST auth flow.                                                 |
| `mcp`                   | An authenticated MCP gateway over Streamable HTTP, exposing resources as tools.                                                       |
| `live`                  | Bidirectional WebSocket support (Socket.IO).                                                                                          |
| `stream`                | One-to-many audio/video over LiveKit.                                                                                                 |
| `mail`                  | Outgoing mail: a `MailLog` model, a driver registry, and a BullMQ job that sends.                                                     |
| `mail-resend`           | A `MailDriver` sending over Resend, landing inside `mail`.                                                                            |
| `error-reporter-sentry` | An `ErrorReporterDriver` sending unexpected errors to Sentry over its envelope API, with no SDK.                                      |
| `mail-smtp`             | A `MailDriver` sending over SMTP, landing inside `mail`.                                                                              |
| `storage`               | File storage behind a driver registry — local disk with signed local URLs by default.                                                 |
| `export`                | Turn records into a downloadable file: an `Exportable`, a CSV driver, and a queued path.                                              |
| `export-xlsx`           | An `ExportDriver` writing real spreadsheets through exceljs, landing inside `export`.                                                 |
| `export-pdf`            | An `ExportDriver` writing paginated PDF tables through pdfkit, landing inside `export`.                                               |
| `import`                | Turn an uploaded file back into records, with a per-row report of what was rejected.                                                  |
| `http-client`           | Call other people's APIs behind one contract, with a fake driver that cannot reach the network.                                       |
| `two-factor`            | TOTP two-factor authentication with recovery codes.                                                                                   |
| `oauth`                 | Social sign-in.                                                                                                                       |
| `sso`                   | Enterprise single sign-on.                                                                                                            |
| `scim`                  | SCIM 2.0 provisioning of users and teams, per tenant.                                                                                 |
| `sse`                   | Server-sent events.                                                                                                                   |
| `peer`                  | WebRTC signalling.                                                                                                                    |
| `sms`                   | Outgoing SMS behind a driver registry.                                                                                                |
| `push`                  | Push notifications behind a driver registry.                                                                                          |
| `notifier`              | One notification through mail, SMS and push, with per-user preferences.                                                               |
| `billing`               | Subscription state mirrored from a provider, and a quota guard.                                                                       |
| `billing-stripe`        | The Stripe driver, landing inside `billing`.                                                                                          |
| `embeddings`            | The embedding driver vector search needs.                                                                                             |
| `observe`               | Wires `@nestjs/observe`.                                                                                                              |
| `admin-astro`           | An admin panel built with Astro, discovering its sections from `GET /introspect`.                                                     |
| `impersonation`         | Let an admin act as another user, tenant-bounded and audit-logged, via a bearer token for the target.                                 |
| `webhooks`              | Receive inbound webhooks with HMAC-SHA256 signature verification and run each one through Event, Job, Notification, Audit and Signal. |

Some entries are **drivers** rather than modules, and share the destination of the module they extend — `mail-resend` and `mail-smtp` that of `mail`, `export-xlsx` and `export-pdf` that of `export`, `billing-stripe` that of `billing` — because a module may not import another module. No module lands in `src/technical` or edits a file there (`lint:module-destinations` refuses it): each reaches the kernel through `@heryjs/core`.

That split is one convention, not a per-module accident. [Modules and drivers](../guides/modules-and-drivers/) is the whole shape, and every module above follows it.

`hery module:monitoring` looks like a module but is a separate command: it scaffolds Prometheus, Grafana and Loki as a local compose stack. It is not in the registry, so it does not appear in `module:list` and `--all` does not cover it.

## Two channels, discovered rather than hardcoded

Every module above is **official** — it lives in the HeryJs repository's `packages/` directory. `module:list` labels each entry with its channel:

```
admin-astro [official] - Add an admin panel built with Astro...
```

In a checkout of the framework, discovery walks `packages/*` and requires whatever `src/module.ts` it finds there — there is no barrel file listing packages by hand. A project has no `packages/` of its own: it finds modules among its declared dependencies.

The **community** channel is that same scan: any npm package a project depends on is a module once it adds a `heryjs.module: true` marker to its own `package.json` and default-exports a definition. There is no registry to submit to.

A package that carries the marker but exports the wrong shape is **reported**, not skipped:

```
✖ bad-module is not a usable module:
    it declares no description
    it declares no install function
    it declares no meta
```

That is the one failure worth being loud about, because the alternative symptom is an `install` command that says nothing at all.

## A module is these fields

```ts
export interface ModuleDefinition {
  name: string; // the id you type
  description: string; // the line module:list prints
  meta: { compatibility: string }; // the HeryJs range it was written against
  dest?: string; // only when src/runtime/ lands somewhere unusual
  dependencies?: string[];
  install(context: InstallContext): void | Promise<void>;
}
```

`name` is kebab-case, and that is checked rather than recommended: the name becomes a directory, a package name, an npm id and the word you type, and those four have exactly one spelling in common.

`dependencies` are npm specifiers handed to `pnpm add -w` before `install()` runs.

`dest` is where `src/runtime/` lands, from the project root — and most modules do not declare it. Left out it is `src/modules/<name>`, which is where a module that adds something of its own goes; declaring that value by hand is **refused**, not tolerated, so one destination has one spelling. What remains worth declaring is a module that lands somewhere else: `admin-astro` lands on `admin` because it is not application code at all. It stays a declared field rather than a local constant so `lint:module-drift` can find the installed half of every file without parsing anyone's source.

`meta.compatibility` is a semver range. It matters more here than in a framework whose modules stay resident: a HeryJs module runs once and leaves code behind, so installing one written against another kernel is not a runtime error anyone can undo — it is files on disk written against a contract that has moved. So it is checked while nothing has been written yet, before the first dependency is even added:

```
$ pnpm hery install some-module
✖ some-module was written for HeryJs >=2.0.0, and this project is on 1.4.2
    install it with --force if you mean to take that on
```

`--force` installs it anyway and prints the same line as a warning. The refusal is a default, not a wall: the files land, and you own them.

The version it is compared against is not your project's — that one is yours to number as you like — but the kernel yours was generated from, declared in `@heryjs/cli` (`packages/cli/src/lib/kernel-version.ts`). A range nobody can parse is reported as the malformed field it is rather than as a version mismatch.

There is no `channel` field. The loader stamps it from where it found the module, so nothing can claim to be official.

## Starting one: `hery module:new`

```bash
pnpm hery module:new audit-trail
```

It writes a module that already satisfies the contract, so your first run is never spent on the shape of the definition:

```
packages/audit-trail/package.json          name, the heryjs.module marker, pinned dependencies
packages/audit-trail/tsconfig.json         #kernel/* pointed at the kernel
packages/audit-trail/src/module.ts         the definition, compatibility filled in
packages/audit-trail/src/runtime/…         a service, a Nest module, and a spec
```

The name has to be kebab-case, and it is refused if a directory or an installable module already answers to it. The shape is the same rule the loader applies, from the same function: a module that arrives without ever having been scaffolded is held to it too.

Three things in there are the constraints rather than the convenience. `meta.compatibility` is written from the kernel you scaffolded against, so it is never the field nobody filled in. **The spec is under `src/runtime`**, which means `copyRuntime` copies it into the project alongside the code, and the installing project's own suite runs it — a module with no spec is a module whose installer has nothing to run. And the `tsconfig.json` includes `test` before that directory exists, because the day you add integration tests is the day your typed lint rules would otherwise report every file in it as outside the project.

Moving that directory into its own repository is all it takes to make it a community module — see [Publishing a module](../guides/publishing-a-module/) for what the package has to declare, and `examples/hery-module-maintenance` for a complete one.

That spec runs where it is written, without being installed first: `pnpm run test:module-specs` runs every `src/runtime/**/*.spec.ts` under `packages/`, against the kernel's own sources. Installing the module then runs the copy too, under the project's own suite.

## Checking one: `hery module:validate`

```bash
pnpm hery module:validate audit-trail
```

Called with no name it checks every module it can discover, official and community alike:

```
✔ mail
✖ audit-trail its src/module.ts imports node:fs — every write goes through the
    install context, which is what makes idempotence and the record of what was
    touched hold for every module
✖ audit-trail src/runtime/audit.service.ts imports #technical/auth/session.guard
    — a module reaches the kernel through #kernel/, which is rewritten to the
    app's own #technical/ on the way in
```

Everything it asks for is checked from the package alone, so a third-party author runs it on their own package with none of this project present. It reads the definition the same way `install` does, then looks at what is around it:

|                                                                    |                                                                                                                                                                                   |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/module.ts` never imports `node:fs`                            | every write goes through the install context                                                                                                                                      |
| `src/runtime/` exists, and holds more than specs                   | a module ships real files, never runtime code in string constants                                                                                                                 |
| something under `src/runtime/` is a spec                           | `copyRuntime` copies it in with the code, so the installer has something to run                                                                                                   |
| the only subpath import is `#kernel/`                              | it is the one specifier rewritten on the way in; any other arrives pointing at nothing                                                                                            |
| a kernel import names a public entry, `@heryjs/core/<entry>`       | everything else under `src/technical` is internal and may move; a file the module installs into a kernel folder itself stays reachable                                            |
| no relative import climbs out of the package                       | nothing above `src/runtime` is copied                                                                                                                                             |
| a `tsconfig.json` that is present maps `#kernel/*`                 | otherwise the author's own `tsc` typechecks against no kernel at all — and a published package ships none, so this one applies where the module is authored                       |
| a `test/` directory that is present is in the tsconfig's `include` | left out, it is outside the project: every typed lint rule reports every file in it as "not found by the project service", which names neither the tsconfig nor the missing entry |

Typechecking the runtime is deliberately not in that list: that is the author's own `tsc`, against their own `tsconfig`.

The same checks run over the official modules in this repository as `pnpm run lint:module-validity`, part of `lint:conventions` and so of CI — what is demanded of a community module is demanded of the official ones first.

## A module is its default export

```ts
import type { ModuleDefinition } from 'heryjs';

export default {
  name: 'storage',
  description: 'Add file storage behind a swappable provider.',
  meta: { compatibility: '>=0.0.1' },
  install(context) {
    context.copyPackageFile('docker-compose.storage.yml');
    context.copyRuntime();
    context.nextSteps(['Import StorageModule into src/app.module.ts']);
  },
} satisfies ModuleDefinition;
```

That is a plain object literal, and `import type` is erased by the compiler, so a published module has **no runtime dependency on HeryJs at all** — the contract is checked when the module is built and gone by the time it is installed.

It is deliberate. The contract used to be a `registerModule()` call into a module-level Map, which only ever worked for the modules living in this repository: a third-party package had nothing to import that function from, and a bundled copy of it would have been a second Map the CLI never reads — so a community module loaded fine and registered nothing, silently.

## The official modules are packages too

The official modules are published as `@heryjs/<name>`, versioned with the kernel:

```bash
pnpm hery install storage
```

The npm name is not what you type. `hery install` takes the name in the definition, so `@heryjs/storage` and a fork of it published under another id are both `storage`. When two modules answer to one name, the loader says which one wins rather than picking quietly:

```
! two modules are named "storage" — the official one wins, and the other is
  unreachable by that name
```

## `install()` cannot touch the filesystem itself

A module never imports `node:fs`. Every write goes through the context it is handed, which is what makes idempotence, the skip logging and the record of what was touched hold for **every** module rather than for the ones whose author remembered them:

|                                         |                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `copyRuntime()`                         | copies `src/runtime/` to `dest` unless the package is in `node_modules`, skipping existing files |
| `copyPackageFile(name)`                 | copies a file from the package root into the project, skipping one already there                 |
| `addPrismaModels(models)`               | writes the models it owns to `prisma/schema/<module>.prisma`                                     |
| `addModelFields(model, fields)`         | adds columns to a Prisma model the module does not own                                           |
| `chainScript(script, command)`          | appends a command to one of the root `package.json` scripts                                      |
| `addWorkspace(directory)`               | declares a directory in `pnpm-workspace.yaml`                                                    |
| `patchExactStrings(file, pairs, guard)` | exact-match replacements in a kernel file the module extends                                     |
| `nextSteps(steps)`                      | the closing numbered list                                                                        |
| `touched`                               | every path this install wrote, in order                                                          |

A file that does not exist is skipped rather than created: every one of these callers extends something the project already owns, so a missing file means the project is not shaped the way the module expected, and inventing it would be worse than saying so.

Every write is one named operation, and each intent has exactly one of them. The four that target a file the project always has in the same place — the Prisma schema, the root manifest, the workspace file — take no path at all: the operation says which file it means, so two modules cannot spell that path differently, and the patch check below knows what to look for without being told. And none of them takes a callback receiving the file's source and returning a new one: what a module writes has to be readable without running it. `patchExactStrings` is the one that stays general, for the files a module extends, and it is declarative in the same way — pairs of exact strings, plus the guard that makes a second install a no-op.

### A patch that stops applying is a silent failure

`patchExactStrings` throws when it cannot find its search text — but only on a project that has not been patched yet. Once the guard is in the file, the whole patch is skipped as already applied, so a kernel refactor that moves the anchored text turns the patch into a no-op that reports success. In this repository that is exactly how one module went on installing a value the kernel had stopped reading.

`pnpm run lint:module-patches` closes that: it runs each installed module's `install()` against a context that writes nothing and only records what it would patch, then checks the project still holds every mark. No official module uses `patchExactStrings` today.

It is part of `lint:conventions`, and so of CI, alongside `lint:module-drift`, which compares the two copies of a module's runtime.

## Installing is idempotent, per file

Every copied file is guarded:

```
src/modules/storage/storage.module.ts already exists, skipping.
```

Nothing is overwritten and nothing is re-templated, so a file you have edited by hand survives a re-install untouched. `install --force` does not change this: it overrides the compatibility refusal above and nothing else.

Schema and manifest writes guard on content: models already declared, fields already present, a workspace already listed or a command already chained are skipped. A module already declared in `hery.config.ts` or `src/hery.modules.ts` is left as it is.

The record of what is installed is the `modules` of `hery.config.ts`.

## `hery uninstall`

```bash
pnpm hery uninstall storage
```

It removes the module's npm dependencies, its `hery.config.ts` entry and contract, any import of it in `src/app.module.ts`, its own schema file, the fields it added to models it does not own, and, for a module run from `node_modules`, its package. A copied runtime is deleted only when it is unchanged since `hery install`; otherwise nothing is uninstalled and the modified files are listed. What is left to you is reviewing patched kernel files and writing the migration that drops the tables and columns.

`pnpm add -w` runs on every install of a module that declares dependencies, even when every file is then skipped.

## `install` never edits your app module

A module that ships a contract (`<name>.hery.ts`) is wired through `hery.config.ts`, and `src/app.module.ts` stays yours. A module that needs options takes them there, as `['@heryjs/<name>', options]`, and `HeryModule.forRoot` refuses to boot on a module nobody installed, on options its schema rejects, or on a required module that is not declared.

Two modules also wire into a _resource_ module, because they are per-resource by nature: `live` (a gateway) and `stream` (a controller) both go into `src/functional/<name>/<name>.module.ts`.

## Schema and environment

A module that owns models writes them to `prisma/schema/<module>.prisma` — `mail`, `webhooks`, `billing`, `oauth`, `scim`, `sso`, `sms`, `push`, `notifier`, `two-factor`. `impersonation`, `notifier`, `push` and `two-factor` also add fields to kernel models they do not own. Each leaves you one migration behind, so run `pnpm hery migrate` afterwards: `hery install` never runs Prisma itself.

**No module writes to `.env`.** Every variable a module needs has a working development default, so a fresh install runs with no configuration at all. It is still validated: a module is opt-in, so `technical/config/env.ts` cannot declare variables for a module that may not be installed, and each module declares a schema of its own instead — `storage.env.ts`, `stream.env.ts`, one per module that has configuration — parsed through `technical/config/module-env.ts` when the module is imported. A misspelled `STORAGE_DRIVR` is refused at boot with the module's name on it, rather than silently becoming `local`.

The one command that does write env vars is `pnpm hery up --start`: for each search module whose compose file is present, it starts the service and resolves the Docker-assigned port into `.env` as `ELASTICSEARCH_URL` or `MEILISEARCH_URL`. So installing a search module and running `hery up --start` are two halves of the same step.

The compose files for `stream`, `storage` and `monitoring` are not covered by `hery up` — start those by hand:

```bash
docker compose -f docker-compose.storage.yml up -d
```

## Module configuration at a glance

Every variable below has a working development default, and none of them are written to `.env` by the installer.

| Module                                                                                                            | Variables                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search-elasticsearch`                                                                                            | `ELASTICSEARCH_URL`                                                                                                                                |
| `search-meilisearch`                                                                                              | `MEILISEARCH_URL`, `MEILISEARCH_API_KEY`                                                                                                           |
| `stream`                                                                                                          | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`                                                                                             |
| `storage`                                                                                                         | `STORAGE_URL_SECRET`, `STORAGE_DRIVER`, `STORAGE_MAX_UPLOAD_BYTES`, `STORAGE_ALLOWED_CONTENT_TYPES`, `STORAGE_S3_*`                                |
| `mail-resend`                                                                                                     | `RESEND_API_KEY`, `RESEND_FROM` — no defaults, and read lazily on first send                                                                       |
| `error-reporter-sentry`                                                                                           | `SENTRY_DSN`, with `SENTRY_ENVIRONMENT` and `SENTRY_RELEASE` optional, read lazily on first report                                                 |
| `mail-smtp`                                                                                                       | `MAIL_SMTP_HOST`, `MAIL_SMTP_FROM`; `MAIL_SMTP_PORT`, `MAIL_SMTP_TLS`, `MAIL_SMTP_USER`, `MAIL_SMTP_PASSWORD` optional — read lazily on first send |
| `admin-astro`                                                                                                     | `PUBLIC_API_URL`                                                                                                                                   |
| `webhooks`                                                                                                        | `WEBHOOK_SIGNATURE_TOLERANCE_SECONDS`                                                                                                              |
| `graphql`, `mcp`, `live`, `mail`, `export`, `export-xlsx`, `export-pdf`, `import`, `http-client`, `impersonation` | none                                                                                                                                               |

Which driver a module runs is **not** in that table, because it is not environment at all — it is `hery.config.ts`, typed and committed. The env vars a module-and-drivers slice reads are only the secrets the chosen driver needs, plus the one name-selecting variable a `default` may read (`MAIL_DRIVER`, `HTTP_CLIENT_DRIVER`). Those two axes are separate on purpose, and mixing them is the most common way to get the convention wrong — see [Modules and drivers](../guides/modules-and-drivers/).

The development defaults are development defaults in the literal sense — the LiveKit dev keys are `devkey`/`secret` and the MinIO credentials are `heryjs`/`heryjs-dev-secret`. You do not have to remember to replace them: under `NODE_ENV=production` every one of those defaults is refused at boot, naming the variable that is still set to it, because a credential printed in a public repository is not a credential and a URL pointing at localhost is not a service. The S3 credentials are checked when the S3 provider is constructed rather than when the module is imported, so a production app on the local driver is never refused a boot over credentials it does not use.

The two secrets the framework itself signs with, `SIGNAL_TOKEN_SECRET` and `STORAGE_URL_SECRET`, answer to the same contract from the kernel's own schema. They are separate on purpose — the local storage driver signs its URLs the same way the signal SSE token is signed, and one shared value would mean a leak on either side forges both.
