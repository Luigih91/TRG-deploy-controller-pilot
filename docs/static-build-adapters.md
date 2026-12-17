# Phase 115.22 — synthetic static build adapters

## Executable scope
The dependency-free Node reference compiler builds actual HTML/CSS and an artifact manifest from only the fixed 111-byte synthetic export. It does not import either original repository, read actual drafts, use private keys, start a remote service, or deploy. It is not a full Astro build or a migration of the actual legacy frontend. The experimental routes are representative; they do not certify current production permalink parity.

| Project | Synthetic routes | Output |
|---|---|---|
| trg-pilot | IT/EN paired home, F1, MotoGP, WEC, Rally, article; 404 | 13 HTML, CSS, robots.txt, manifest |
| cld-pilot | Home, Economics, Sport, Cinema, Theatre, article; 404 | 7 HTML, CSS, robots.txt, manifest |

Run from the pilot root on a trusted local machine using fresh absolute output directories:
```sh
node local-runtime/build-cli.mjs trg-pilot /absolute/new-trg-dir < fixtures/synthetic-export.json
node local-runtime/build-cli.mjs cld-pilot /absolute/new-cld-dir < fixtures/synthetic-export.json
node local-runtime/guarded-demo.mjs trg-pilot
node local-runtime/guarded-demo.mjs cld-pilot
node --test tests/*.test.mjs
node --test local-runtime/signing.test.mjs
node --test local-runtime/workerd-check.mjs
```
The CLI accepts only the exact fixed fixture, refuses existing output roots, and emits the receipt. The portable HTML has no runtime JS, network dependency, real media, login, forms or backend. It includes language metadata, semantic landmarks, internal links and noindex. Automated checks cover routes, links, expected bytes, structural indicators and loopback HTTP serving; these are not a full accessibility, browser compatibility, legal or SEO audit. Noindex is not access control; future protected preview requires real authentication. The robots policy does not block crawling of the noindex pages.

## Artifact-bound authorization
The V2 synthetic receipt digest is SHA-256 of the canonical manifest of all payload files, including project, compiler, preview target, source digest, and sorted file paths, sizes and SHA-256 digests. The manifest excludes itself from its payload list. The outer domain-separated proof also binds the exact signed approval manifest. Old receipt-only V1 signatures are not compatible. The expected project, trusted public key and local output root are chosen by the trusted host, not request data.

The compiled gate validates the actual directory before consuming an approval, at completion of the durable replay/epoch/expiry policy through an internal synchronous guard, and after the host returns. It denies missing/extra files or directories, mismatches, symbolic links, hard links and altered manifests. A consumed intent remains consumed on a subsequent failure. A denial after committed acceptance is possible if files change after the completion guard; no deployment follows, and a fresh approval would be required. Directory access is on a trusted local host, not an isolation boundary against a hostile concurrent OS user; these checks alone cannot provide atomic verification and publication. Future trusted execution must use immutable verified bytes and an atomic release handoff and independent per-project policy/target bindings. The original memory-only gate remains for policy unit tests, not as the compiled-file gate. The host must enforce the completion guard. Every result is non-deploying.

## CLDivulgo migration blueprint
1. Privately inventory current content types, routes, dynamic features and existing links; classify keep/replace/retire, including redirects. No private inventory is transferred to this pilot.
2. Build an independent static Astro reference implementation in the existing isolated experimental boundary: shared layout, taxonomy, static content schema, articles, SEO metadata, accessible navigation, search index and podcast embeds that do not leak drafts. Use synthetic fixtures only. Establish a reproducible exact dependency lock and review build scripts, dependency audit and output.
3. Identify remaining dynamic needs and explicitly choose scoped replacements or intentionally disabled features. Keep editorial authoring, draft assets, authentication and private build execution outside the public delivery layer. Do not silently drop legacy functionality; verify parity or record owner-approved changes.
4. Implement project-specific build adapters for the approved framework with pinned revision, deterministic manifests, validated links, assets, locale/redirect parity, semantic HTML and output privacy scan. Separate build/test from future release permissions. Preserve source/backup and restoration evidence, final origin and target bindings.
5. After separate authorization, test private protected staging, owner-controlled key association, per-project identities, stop/recovery and actual verified artifact handoff. Test accessibility, browser/mobile, SEO, performance and editorial/legal readiness before official DNS/TLS cutover. No remote resource, real content, production change or deployment is currently authorized.

The public pilot is a synthetic reference contract, not the editorial system or a credential holder. The existing private synthetic export interface can feed either adapter; no new cross-repository permission or automatic transfer is required.
