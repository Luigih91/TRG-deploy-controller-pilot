# TRG-deploy-controller-pilot

Experimental deployment controller using synthetic data only. **No deployment or publication.**

- [Native Astro compilation, immutable artifacts and pre-production gates](docs/astro-preproduction.md)
- [Static build adapters and CLDivulgo migration blueprint](docs/static-build-adapters.md)
- [Guarded recovery and synthetic key custody](docs/guarded-recovery.md)
- [Two-project integration and launch gates](docs/editorial-integration-plan.md)
- [Persistent policy and synthetic handoff](docs/persistent-policy.md)
- [Remote D1 SQL evidence](docs/remote-d1-evidence.md)
- [Pilot boundaries](docs/pilot-integration.md)

Local guarded synthetic demonstration: `node local-runtime/guarded-demo.mjs trg-pilot` (or `cld-pilot`).
No real credentials, keys, or editorial content are accepted by the pilot.

Generate an actual synthetic static artifact in a fresh absolute local directory:

`node local-runtime/build-cli.mjs trg-pilot /absolute/new-dir < fixtures/synthetic-export.json`

Use `cld-pilot` for the other project. The compiled gate is synthetic-only; no deployment path is enabled.

Phase 115.23 native Astro: install the isolated locked package with `npm --prefix astro-pilot ci --ignore-scripts`, then `node astro-pilot/build-cli.mjs trg-pilot < fixtures/synthetic-export.json` (or `cld-pilot`). V3 approvals are experimental and never deploy.
