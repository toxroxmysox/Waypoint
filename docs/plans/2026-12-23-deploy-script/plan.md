# Deploy script: plan

Record: `grill.md`, ADR-0030. Issue #610. Built and tested on the Mac only.

| Part                               | File                       | Proof                                               |
| ---------------------------------- | -------------------------- | --------------------------------------------------- |
| Order of steps, reports            | `scripts/deploy/steps.mjs` | `tests/deploy-steps.test.ts` (stand-in ops)         |
| git, GitHub, ssh, public checks    | `scripts/deploy.mjs`       | `--dry-run` against the runbook                     |
| Server side (piped to `python3 -`) | `scripts/deploy/box.py`    | rehearsal only: `backend/test-deploy-rehearsal.mjs` |

Choices:

- Versions are images: `waypoint:<sha>` built beside the live one; go-live retags `waypoint:local` and runs `up -d --no-build`. Going back retags the previous image.
- Rehearsal boots PocketBase only (`--network none`, no env file). "Old version still runs" = it boots clean on the updated copy, and the schema it knew is intact.
- Rows and schema are read with `node:sqlite` inside the image, so no secrets are needed.
- The login-code check is PocketBase's synchronous test send with the OTP template.

Not proven without the server: every command in `box.py` other than the rehearsal logic. The first real use is the test of those (needs Scott's word).
