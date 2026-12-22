---
title: Project structure
description: The four layers of a HeryJs project, the import rules between them, and the CI checks that keep them true.
---

A project created by `hery new` holds your code and the wiring. The kernel, the CLI and the modules are npm packages it depends on (`@heryjs/core`, `@heryjs/cli`, `@heryjs/<module>`):

```
src/
  app.module.ts          HeryModule.forRoot(heryConfig, heryModules), plus your own modules
  hery.modules.ts        the contracts of the installed modules, written by hery install
  main.ts  create-app.ts
  functional/            business domains
  devtools/              testing/ and test-support.ts, which boot this project's AppModule
hery.config.ts           declares the modules to wire, and their configuration
blueprints/              one-time generator input, created by hery create:blueprint
prisma/
  schema/                the schema, one folder Prisma reads as one file
    _hery/core.prisma    the kernel's models, rewritten from @heryjs/core by hery sync
    <module>.prisma      one per installed module that owns models
    app.prisma           the project's own models, written by hery generate
test/
admin/                   the Astro admin panel, once admin-astro is installed
```

The HeryJs repository itself also holds what those packages are built from:

```
src/technical/           the kernel, published as @heryjs/core
src/devtools/            inspector, pipeline, dev dashboard, conventions, testing
src/hery/                HeryModule, the kernel composition a project imports
packages/core/           the @heryjs/core package
packages/cli/            the hery CLI, published as @heryjs/cli
packages/<module>/       one package per module
examples/                a reference resource and a community module
admin/                   the admin-astro runtime, installed in this repository
docs/                    this site
```

The code is split by **lifecycle rather than by theme**: whether it is always present, optional, business-specific, or dev-only. Each layer has one rule about who may import it, and the rules are not documentation — they are dependency-cruiser rules that fail CI.

## `functional/` — one folder per business domain

Every business resource gets its own folder, and every folder follows the same shape. Nothing inside `functional/` imports from another domain's folder: shared logic belongs in `technical/`, and a value one domain needs from another is passed in by the caller.

That constraint is what makes the layout predictable enough to generate into, and to navigate without an exploration tax — a reader who knows one domain knows all of them.

## `technical/` — the kernel

Everything a resource needs but does not own itself: the capabilities engine, teams, the tenant-scoped Prisma client, the domain exception hierarchy and its filter, the response envelope, the session guard, the search contract. A project receives it as `@heryjs/core` and imports its public entries, such as `@heryjs/core/capabilities`.

The kernel is **never optional**, and that is the property its rules protect. It must not depend on `functional/`, or it would stop being reusable. It must not depend on `modules/`, or it would stop being _removable_ — uninstalling a module would break the kernel underneath it.

## Modules — the optional layer

Code that arrives through `hery install` and can be taken out again. A module installed from `node_modules` runs from its package; in a checkout of the framework, where the module is a workspace, `hery install` copies its runtime into `src/modules/<name>`. Two rules keep "optional" honest.

**No module imports another module.** Otherwise uninstalling one would break the other. Shared logic goes to the kernel. `notifier`, a facade over mail, SMS and push, is the one declared exception.

**The kernel never imports a module.** `HeryModule.forRoot` reads the `modules` of `hery.config.ts` and matches them with the contracts listed in `src/hery.modules.ts`. `src/app.module.ts` does not name them. See [The module system](../guides/modules/).

## `devtools/` — never ships to production

The request inspector, the dev dashboard and the test helpers. One rule: nothing under `technical/`, `functional/` or `modules/` may import from `devtools/` — **except a spec file**, which is the reason a `testing/` folder lives in there.

This replaced a grep. "Must not reach production" used to be approximated by a script scanning controllers for a hand-rolled `NODE_ENV === 'production'` check. It is now a structural property: a production import path into a dev tool is a build failure, whatever the code looks like.

The composition files, `app.module.ts` and `src/hery/`, sit outside that rule's scope on purpose.

## The CLI

The `hery` CLI reads a blueprint and writes files into `src/functional/`. It is not part of the running application: a project depends on `@heryjs/cli` as a tool, and nothing in `src/` imports it.

## `pnpm-workspace.yaml` — the 24-hour install cooldown

`hery new` copies this file, minus the `admin` and `docs` workspace entries, and
it carries one setting worth knowing about before it surprises you:

```yaml
minimumReleaseAge: 1440
```

pnpm refuses to install a package version published less than 24 hours ago.
It is a defence against a compromised release: the window in which a malicious
version is live and not yet pulled is usually measured in hours, and a project
that simply waits a day is not in it.

The cost is that **a dependency you published yourself minutes ago will not
install**, and neither will a hotfix someone else just shipped. That is the
trade, and it is yours to make:

```yaml
minimumReleaseAge: 0
```

Lower it, remove it, or keep it. What it must not be is a rule nobody knew was
there — which is what it was until this section existed.

## The checks that hold the line

Generated code belongs to you, which means the generator's guarantees expire the moment you edit it. Structural rules and standalone linters stand in for them.

In a project, `pnpm hery check` runs the convention checks `@heryjs/core` ships, then the `hery lint` rules. The list below is what this repository runs on itself.

`pnpm arch:check` runs dependency-cruiser over `src/`:

| Rule                              | What it forbids                                                     |
| --------------------------------- | ------------------------------------------------------------------- |
| `no-cross-domain-imports`         | one `functional/` domain importing another                          |
| `no-infrastructure-to-functional` | `technical/`, `modules/` or `devtools/` importing a business domain |
| `no-kernel-to-module`             | `technical/` importing `modules/`                                   |
| `no-cross-module-imports`         | one module importing another, `notifier` excepted                   |
| `no-production-to-devtools`       | anything but a spec reaching into `devtools/`                       |
| `no-circular`                     | circular dependencies anywhere                                      |

Alongside them, each its own CI step:

- `pnpm test` includes `src/architecture.spec.ts`, which asserts that every folder in `functional/` carries the conventional files: `.module.ts`, `.controller.ts`, `.service.ts`, `.policy.ts`, `.dto.ts` and `.spec.ts`. A domain without a spec fails the suite.
- `pnpm lint:capabilities` — every route in every controller under `src/`, `examples/` and `packages/` carries a `@Capability(...)` or a `@PublicRoute('<why>')`, reads included. Kernel, module and devtools routes serve data exactly like a resource route does, so they are held to it too.
- `pnpm lint:scope-parity` — every `search()` in a `functional/` service goes through `scopeWhereFor(...)`, and every preset comes from the resource's single `<NAME>_PRESETS` declaration rather than a literal.
- `pnpm lint:rls` — every model the schema declares carries a `tenantId`, or is annotated `/// @hery.tenantFree <reason>` with the reason it cannot; and every model that carries one is either covered by a Postgres row-level policy or recorded as enforced in code, never neither and never both.
- `pnpm lint:subject` — every capability subject comes from `subjectOf(user)`.
- `pnpm lint:pagination` — every collection route the framework writes itself (`technical/`, `devtools/`, `modules/`, the module packages) pages through `parsePageQuery`/`okPage`, or declares `@UnpaginatedRoute('<why>')`. A generated resource is out of scope: its blueprint decides.
- `pnpm lint:dev-guard` — no controller hand-rolls its own production check instead of using `DevOnlyGuard`.
- `pnpm lint:module-drift` — every installed copy of a module's runtime must say the same thing as `packages/<name>/src/runtime`, in either direction. In this repository the installed copy is `admin/`; `src/modules/` holds only integration specs, which have no authored counterpart.
- `pnpm lint:coverage` — a meta-check that every top-level directory is reached by _some_ linter, so a newly added folder cannot quietly escape all of them. Two roots are allow-listed (`docs`, which ships its own toolchain, and `packages/admin-astro/src/runtime`, the admin template whose copy is only verified for real once `hery install` writes it into `admin/`), plus two file types read by the tools that own them (`.cjs`, `.mjs`) — the script describes that list as recorded debt rather than a licence.

All of this exists so the structure above is still true after months of hand-editing generated code, not just on day one.
