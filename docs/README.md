# Documentation

Every plan for the business platform lives here: the owner's original specifications, the approved Phase 0 architecture, and the detailed plans for features, security, design, testing, deployment and development. Nothing in these pages is built yet unless a page says so; planned items are marked as planned.

**Status (19 December 2026):** Phase 0 architecture approved by the owner on 17 December 2026, with all eight decisions in [decisions/decisions.md](decisions/decisions.md). The store is built and Phase 3 (release and pilot) is in progress; see the [roadmap](roadmap/roadmap.md) for its gate.

## Start here

| If you want to know | Read |
|---|---|
| What the owner asked for, in their own words | [specs/](#original-specifications) |
| What was decided and why | [decisions/decisions.md](decisions/decisions.md) |
| How the system fits together | [architecture/overview.md](architecture/overview.md) |
| What gets built, and when | [product/features.md](product/features.md), [roadmap/roadmap.md](roadmap/roadmap.md) |
| How "done" is judged | [product/acceptance-criteria.md](product/acceptance-criteria.md) |

## Using the product

- [Store owner guide](guides/store-owner-guide.md): set up the shop and handle orders
- [Pilot checklist](guides/pilot-checklist.md): the one-week pilot with a real shop

## Original specifications

Copied word for word from the owner. Where they and the approved design differ, the approved design wins and the difference is recorded in [decisions/decisions.md](decisions/decisions.md).

- [Master specification](specs/01-master-specification.md)
- [Blueprint: folder structure, cautions and priorities](specs/02-blueprint-structure-and-priorities.md)
- [Design research and skills brief](specs/03-design-research-brief.md)
- [Phase 0 review requests and later instructions](specs/04-phase0-review-and-later-requests.md)

## Product

- [Feature catalogue](product/features.md): every feature in the spec, with MVP / after launch / future scope
- [Acceptance criteria](product/acceptance-criteria.md): the spec's 18 criteria and how each will be shown
- [Business modules](product/business-modules.md): how future business types (restaurant, appointments) plug in

## Architecture

- [Overview](architecture/overview.md): summary, pushbacks on the spec, system diagram
- [Folder structure](architecture/folder-structure.md): the monorepo layout
- [Database](architecture/database.md): ERD, schema and the Drizzle version decision
- [Backend modules](architecture/modules.md): module boundaries and dependency diagram
- [Product recommendations](architecture/recommendations.md): what is kept about shoppers, how products are scored, privacy and limits
- [Multi-tenancy](architecture/multi-tenancy.md): tenant isolation and the RLS test results
- [API conventions](api/conventions.md): `/api/v1` rules, errors, pagination, idempotency

## Security

- [Security index](security/README.md)
- [Authentication and authorization](security/authentication.md): staff (Better Auth) and shopper (email code) sign-in
- [Threat model](security/threat-model.md)
- [Controls checklist](security/controls-checklist.md): every control in spec §11, mapped to OWASP
- [Security tests](security/security-tests.md)

## Design

- [Design system](design/design-system.md): visual direction, palette, typography
- [Tokens](design/tokens.md), [Components](design/components.md), [Screens](design/screens.md)
- [Research and mockups](design/research-and-mockups.md): galleries viewed and the three mockups

## Quality and performance

- [Testing strategy](testing/strategy.md)
- [Performance strategy](performance/strategy.md): Core Web Vitals, Lighthouse and API latency targets

## Deployment

- [Deployment architecture](deployment/architecture.md): containers, hosts, cookies, Caddy
- [Self-hosting guide](deployment/self-hosting.md): install on your own VPS
- [Backup and restore](deployment/backup-and-restore.md): backups, restore, restore drill (built; drill passed on one machine)
- [Restore log](operations/restore-log.md): result of every restore drill
- [Upgrades](deployment/upgrades.md): upgrade.sh, migrations on start, rollback
- [Release notes](releases/README.md): format, `next.md` and the release check
- [Staging deploy from CI](deployment/staging.md): workflow, server setup, GitHub secrets (built, not yet run)

## Development

- [Workflow](development/workflow.md): local setup, CI, code quality rules, phase report template
- [Dependencies](development/dependencies.md): significant packages and why each is used

## Roadmap and decisions

- [Roadmap](roadmap/roadmap.md): about 30 weeks to a sellable MVP for one developer
- [Decisions](decisions/decisions.md): the eight approved decisions
- [Sources checked](sources.md)
- [Full Phase 0 proposal](_source/phase0-architecture-proposal.md): the complete approved document these pages were split from

## Keeping docs current

A change to scope, a decision or a security control updates the matching page in the same pull request. Never mark something built or tested here until code and a passing test prove it.
