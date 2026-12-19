# Load and page speed tests

```bash
docker build -f infrastructure/docker/Dockerfile.api -t storeforge-api:perf .
docker build -f infrastructure/docker/Dockerfile.web -t storeforge-web:perf .
tests/load/stack.sh up        # production stack on 127.0.0.1:28443 with seeded data
source "${TMPDIR:-/tmp}/storeforge-perf/session.env"
for set in public cart admin; do LH_SET=$set bunx @lhci/cli@0.16.1 autorun; done
tests/load/run.sh             # k6 steps 10, 50, 100 and 250, about 48 minutes
tests/load/stack.sh down
```

Budgets are in `lighthouserc.cjs` at the repository root; results go to `docs/performance/`.
