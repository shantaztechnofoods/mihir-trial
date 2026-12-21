# Owner decisions — index
The binding list of owner rules is **`OWNER-RULES.md`**. It is logic-locked and pinned by
`tests/ownerRules.test.mjs`. This file does not duplicate it: it only points to it and records the newest
permanent decisions, which must also be added to OWNER-RULES.md through a PR with the owner's yes.

| Date / time (IST) | Decision |
|---|---|
| 2026-12-21 19:11 | Keep the LIVE approval protection permanently, specific to each release. `scripts/promote-to-live.sh` refuses unless `LIVE_APPROVAL` (the owner's dated words) and `LIVE_APPROVAL_SHA` (the exact approved Trial commit) are given; pinned by `tests/permanentStandards.test.mjs`. Integrations, architecture and the release workflow stay exactly as they are. |
| 2026-12-21 19:00 | Every LIVE release needs the owner's separate, explicit approval. This replaces the 18:45 auto-promote rule. |
| 2026-12-21 19:00 | Development Speed Protocol is permanent (`DEVELOPMENT-SPEED-PROTOCOL.md`). |
| 2026-12-21 19:02 | Product & Engineering Master Standard is permanent (`PRODUCT-MASTER-STANDARDS.md`). |
| 2026-12-21 19:03 | No paid subscriptions, services or infrastructure. No Supabase Pro for now (18:36). |
| 2026-12-21 18:17 | HKM-15 trial report on LIVE set to match the paper form. |
