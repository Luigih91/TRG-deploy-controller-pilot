# Phase 115.23 — native Astro synthetic build and immutable artifact pilot

## Boundary and build
The existing public pilot alone is changed. No original project files, private repository metadata, real editorial data, credentials, DNS, Cloudflare resources or deployment are involved. The isolated package pins Astro 7.5.2 with a separate npm lockfile; root workerd/Miniflare package and lock are unchanged. Install scripts are disabled in CI. The initial 7.5.0 dependency graph reported four moderate findings through SVGO/css-select/css-what. Astro 7.5.2 with the explicit transitive css-what 8.1.0 override passes npm audit at low threshold. The override crosses the upstream declared major range: its actual SVG selector optimization and the full synthetic Astro builds are tested, but full compatibility with an eventual real asset pipeline is not established; re-audit/remove the override when upstream supports the fixed version. Do not ignore future audit findings.

```sh
npm ci --ignore-scripts
npm --prefix astro-pilot ci --ignore-scripts
npm --prefix astro-pilot audit --audit-level=low
node astro-pilot/build-cli.mjs trg-pilot < fixtures/synthetic-export.json
node astro-pilot/build-cli.mjs cld-pilot < fixtures/synthetic-export.json
node --test tests/*.test.mjs
node --test local-runtime/signing.test.mjs
node --test local-runtime/astro-build.test.mjs
node --test local-runtime/workerd-check.mjs
```

The build uses Astro's actual CLI, static directory-format output, reusable Astro layout and getStaticPaths. It builds from only the exact fixed 111-byte fixture, explicit route taxonomy and trusted templates in its own temporary directory. Subprocess environment is restricted, telemetry disabled, and no server/hosting adapter or deployment command is configured. The local process uses already installed locked dependencies. This is a trusted local build, not a sandbox against malicious dependency code or a hostile OS administrator. No CLI path accepts an arbitrary source directory or arbitrary editorial content.

| Synthetic project | Pages | Exact scope |
|---|---:|---|
| TRG | 13 | All prior synthetic IT/EN routes, F1/MotoGP/WEC/Rally, article, 404 |
| CLD | 9 | All prior synthetic pages, plus content index and empty podcast archive |

All prior synthetic reference routes are preserved. CLD taxonomy and shared components demonstrate an independent Astro static structure. The index is a static listing, not a full-text search engine; podcast contains no real episode or remote player. Backend/authentication, real content schemas, legacy permalink parity, actual graphics, search and newsletter remain future private integration work. No full-browser, legal, real editorial, SEO or accessibility certification is claimed; mechanical HTML/link, route, loopback HTTP and repeatability checks are performed. Noindex is not a privacy control.

## V3 artifact proof and durable evidence
The builder enumerates exact expected output paths, rejects symlinks/non-regular/hard-linked files, bounds file reads, validates structural indicators and internal links, and seals UTF-8 bytes as immutable strings inside a private process-scoped map. The receipt includes synthetic project, target, fixture SHA-256, compiler/version, digest of trusted compilation inputs and lockfile, and SHA-256 of a canonical V3 manifest. Each file path, byte length and digest is manifested. Separate fresh builds are compared byte-for-byte. The canonical archive contains the manifest and payload strings, and can be verified against a fresh trusted snapshot. No arbitrary archive import or directory handoff is supported; caller-visible buffers are detached copies. The snapshot is process-scoped (not a durable WORM/object store), and a hostile local process could corrupt the trusted execution environment. There is deliberately no deployment or network handoff.

The personal synthetic approver displays the V3 digest, target, project, time, nonce, epoch and key fingerprint and requires explicit project-specific confirmation. The trusted executor chooses the snapshot and project, independently verifies the enrolled key and domain-separated proof, and checks the immutable snapshot within the durable completion guard. V2 proofs cannot authorize V3 output. The durable policy independently rechecks the Astro proof before reservation and stores project, artifact and compiler digests, signed approval-manifest digest, and release signature tied to the same signer/nonce. The independent witness commits all artifact-intent rows plus existing policy/intents/events. Evidence is append-only locally. Expiry or D1 failure consumes an intent but does not produce accepted evidence or handoff. A local read-only capability is issued only following durable acceptance and exposes copies of the verified snapshot; it does not confer continuing release authorization, and copied data cannot be recalled after stop/revocation. Real distribution must have a separate final live policy/target check and constrained identity.

Fresh experimental SQLite policy stores use user_version 3. Existing V2 local policies keep their original commitment format and continue prior synthetic operations; Astro approvals require V3 plus independent witness. No migration of actual or existing remote D1 data is performed. V3 local backup and witnessed recovery retain artifact evidence; stale approval fails after epoch change. D1 replay SQL remains unchanged and receives only synthetic source digest/nonces; artifact evidence lives in the separate witnessed local policy. No real policy or remote D1 is changed.

## Pre-production readiness and remaining gates
Ready: synthetic framework-native compilation, route parity with prior synthetic reference, exact dependency lock, deterministic output, immutable local verification, project-bound V3 approval, durable witnessed evidence, local D1 replay/recovery and no-deploy checks.

Not ready: exact integration of original sites and their private content; production identity/key custody and independent witness placement; real protected staging, real feature/route/redirect parity, production artifact store and atomic final release, per-site target binding and scoped identities; accessibility, complete editorial/privacy/legal, performance and external integrations; DNS/TLS and rollback. Future authorized work should validate the native adapter in the actual private experimental build boundary using only synthetic inputs first, with explicit migration/integration and staging gates. No owner credential or administrative action is required for this synthetic phase.
