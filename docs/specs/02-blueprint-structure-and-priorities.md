# Blueprint: project structure, cautions and priorities (original, as given by the owner)

> The owner's preferred monorepo layout, three cautions and build priorities, copied as pasted on 17 December 2026. The pasted text came through as one item per line; it is laid out here as the folder tree it describes, with the wording unchanged. The approved layout is in [../architecture/folder-structure.md](../architecture/folder-structure.md).

## 8. Recommended project structure

I'd use a monorepo so the frontend, backend, shared schemas and deployment configuration stay organized.

```
business-platform/
├── apps/                      Application projects
│   ├── web/                   TanStack Start storefront + dashboard
│   ├── api/                   NestJS backend
│   └── mobile/                Future Expo application
├── packages/                  Shared packages
│   ├── database/              Drizzle schema and migrations
│   ├── shared/                Shared types and schemas
│   ├── ui/                    Reusable UI components
│   ├── config/                Shared configuration
│   └── api-client/            Typed API client
├── infrastructure/            Deployment
│   ├── docker/                Dockerfiles
│   ├── compose/               Docker Compose
│   ├── proxy/                 Caddy or Traefik
│   └── scripts/               Backup and restore
├── docs/                      Documentation
│   ├── architecture/          System architecture
│   ├── api/                   API documentation
│   ├── security/              Security documentation
│   └── deployment/            Installation guides
├── package.json / bun.lock
├── turbo.json / tsconfig.json
└── .env.example / README.md
```

I'd use Turborepo with Bun workspaces for managing the monorepo, but keep the setup simple initially.

## 9. Three things I'd be particularly careful about

1. Don't build a generic plugin system too early.

   A configurable modular monolith is enough initially. Build actual modules first. Only introduce a third-party plugin SDK when there is a real need.

2. Don't make everything multi-tenant unnecessarily.

   Your core architecture should support multi-tenancy, but if a customer purchases an independent installation, that installation should be simple: one business, one database, one deployment.

3. Don't overbuild the first version.

   The first sellable product should have a complete e-commerce workflow, not 20 half-finished business modules.

## 10. My suggested development priorities

| Build order | Priority | Scope |
|---|---|---|
| Foundation | Must have | Authentication, tenants, permissions, design system, database and deployment. |
| E-commerce | Must have | Products, cart, checkout, orders, inventory, customers and dashboard. |
| Premium customization | Must have | Themes, branding, configurable modules and responsive storefront. |
| Self-hosting | Must have | Docker, backups, documentation, migrations and upgrades. |
| Mobile application | Later | Expo and React Native using the same API. |
| Additional industries | Later | |

Note (approved decision 8): the MVP's customization is logo, colour and font only; deeper customization is the first job after launch. See [../decisions/decisions.md](../decisions/decisions.md).
