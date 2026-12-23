---
paths:
  - 'docs/DEPLOY_RUNBOOK.md'
  - 'deploy/**'
  - 'Dockerfile'
---

# Deploy

Additions to `docs/DEPLOY_RUNBOOK.md`.

- Container down? Start the old image and take the backup before building: building first runs migrations with no rollback point.
- `docker restart` does not reload `waypoint.env`: recreate the container (`docker compose up -d --force-recreate`).
