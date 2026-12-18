# Phases 115.21–115.23 — two-project integration and launch gates

## Synthetic release contract
Project IDs trg-pilot and cld-pilot, fixed target synthetic-preview-only. The pilot accepts only the existing 111-byte synthetic fixture. The V2 receipt now binds the destination ID, source digest and exact manifest of actual deterministic synthetic HTML/CSS output. See [the executable adapters and migration blueprint](static-build-adapters.md). The signing tool displays the project and receipt digest, and requires literal project-specific confirmation. The domain-separated release signature binds the receipt and exact approval manifest. The trusted executor chooses the expected project and enrolled public key, rejects a different project even if the request label is altered, and delegates to the guarded persistent policy for signature, epoch and one-use reservation checks. The compiled gate verifies exact directory contents before reservation, at durable completion, and afterwards. The V3 native Astro path now seals exact bytes in a trusted process and persists artifact evidence in the witnessed V3 policy. See [native Astro and readiness gates](astro-preproduction.md). Results always have deploy:false. The two project IDs and generated artifacts are synthetic; no editorial draft, private repository metadata, original source or credentials are copied into the public pilot.

## Intended definitive separation (design, not active infrastructure)
1. Private editorial source and draft management remain private; each project has a distinct editorial context and build adapter. Any private repository workflow must operate with minimum permissions and must never expose drafts to a public repository or untrusted PR.
2. Deterministic isolated build from a pinned, independently reviewed revision. Validate dependencies/lockfile, content rules, language/permalinks, assets, accessibility, links and technical SEO. Private execution verifies the release artifact, digest, manifest and approved target; public pilot never obtains private source access.
3. Trusted approver reviews project, exact immutable artifact digest, source revision, target, signing key fingerprint, issue/expiry, nonce and environment. Actual owner association remains independently authenticated. A production manifest must additionally bind the real revision and actual deployment environment; the current artifact and receipt are synthetic only.
4. Trusted executor checks project-specific authorization, global and per-project stop/revocation state, independently anchored policy, one-use D1 replay record and the immutable build artifact. Production must implement distinct site/target bindings and scoped identities; a global stop must fail closed for both. The current pilot has a single synthetic policy and only project-typed approvals, not a production multi-tenant authorization system.
5. A separately authorized deployment adapter would release only the verified artifact using a constrained site-specific identity. No credentials are acquired, no adapter is enabled and no deployment is authorized here. Private source, drafts, credentials and logs/artifacts containing them never cross to the public control layer.

GitHub built-in workflow tokens are repository scoped; a future cross-repository mechanism must be owner-approved, originate only from trusted private execution and avoid broad public workflow access, or remain owner-mediated. No new installation, token, endpoint or remote service is created. The fixed synthetic stream handoff remains the only exercised cross-repository contract.

## Launch readiness gates
| Gate | Required evidence before proceeding |
|---|---|
| A — Technical inventory | Read-only branch/config/manifest/lockfile audit for each project; identify static build readiness versus migration work. |
| B — Build adapters | In the existing experimental boundary, reference adapters generate and validate two actual synthetic static outputs; framework-native Astro compilation is now proven on the synthetic routes, while actual project parity remains pending; never clone or transfer real drafts. |
| C — Private editorial workflow | Owner approves integration scope and repository boundaries; verify private draft isolation, bilingual/content validation, restoration, and workflow permissions. |
| D — Production control design | Review independent witness durability and recovery, secure owner custody/identity enrollment, target-bound release digest, separation of projects, audit retention, rate limits, failure handling and rollback. Requires separate authorization for any real key/identity or resources. |
| E — Protected staging | Only after specific authorization, bind isolated staging and confirm authentication, no public draft leakage, actual build/artifact match, stop and rollback. No such deployment is performed now. |
| F — Publication readiness | Owner confirms legal/editorial completeness, privacy/cookie policy, typography/branding, domain and DNS/TLS plan, backups, accessibility, performance, links, monitoring, cost ceilings and rollback. |
| G — Official launch | Explicit owner authorization for each real domain/publication, execute scoped cutover, inspect live site from unauthenticated and authenticated views, verify post-release health and recovery plan. |

A launch date or percentage is not certified by synthetic tests. A site with an independent static build adapter may advance to the integration gate sooner; a legacy frontend/backend requires migration design and independent reproducible build first. The sites may launch separately if the owner chooses and all gates for that site are satisfied. Gate completion requires actual evidence, not merely a plan. Original repositories are unchanged; no real editorial data is consulted or transferred.

## Test commands
- node --test tests/*.test.mjs
- node --test local-runtime/signing.test.mjs
- node --test local-runtime/astro-build.test.mjs (locked isolated Astro package)
- node --test local-runtime/workerd-check.mjs (locked dependencies; local D1 replay binding plus guarded recovery and project-specific authorization)
- node local-runtime/guarded-demo.mjs trg-pilot
- node local-runtime/guarded-demo.mjs cld-pilot
