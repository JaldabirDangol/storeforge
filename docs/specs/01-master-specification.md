# Master project specification (original, as given by the owner)

> This is the owner's original master specification, copied word for word as pasted on 17 December 2026. It is the starting brief, not the approved design: where the Phase 0 review changed something (for example the Drizzle version, shopper sign-in, hosting, or what is in the MVP), the approved version is in [../decisions/decisions.md](../decisions/decisions.md) and the other docs in this folder.

# MASTER PROJECT SPECIFICATION — MODULAR BUSINESS & E-COMMERCE PLATFORM

## 1. Your Role

Act as a principal software architect, senior full-stack engineer, product designer, security engineer and performance engineer.

Your task is to architect and build a production-quality, modular, customizable business platform with e-commerce as its first fully implemented business module.

Do not treat this as a simple CRUD application, portfolio template or generic admin dashboard.

The product must be suitable for:
- Demonstrating a complete e-commerce solution.
- Selling to individual businesses.
- Customizing for different industries.
- Supporting independent customer deployments.
- Eventually supporting hosted multi-tenant SaaS.
- Supporting web and native mobile clients through a shared API.

Prioritize maintainability, security, performance, usability, extensibility and professional visual quality.

Do not overengineer. Every architectural decision must solve a real requirement.

---

## 2. Product Vision

Build one modular business platform that can support different types of businesses through configurable modules.

Initial business type: E-commerce.

Potential future business types:
- Retail.
- Restaurants.
- Electronics stores.
- Fashion stores.
- Service businesses.
- Appointment-based businesses.
- Wholesale businesses.

The platform must separate:
1. Core platform functionality.
2. Business-specific modules.
3. User-facing applications.
4. Infrastructure and deployment.

Do not create completely separate applications for each business type.

Build reusable capabilities that can be enabled, disabled or configured.

---

## 3. Mandatory Technology Stack

Frontend:
- TanStack Start.
- TanStack Router.
- React.
- TypeScript.
- Tailwind CSS.
- shadcn/ui.
- TanStack Query.
- Zustand where appropriate.
- React Hook Form.
- Zod.

Backend:
- Node.js LTS.
- NestJS.
- TypeScript.
- REST API.
- OpenAPI/Swagger.
- Modular monolith architecture.

Database:
- PostgreSQL.
- Drizzle ORM.
- Version-controlled database migrations.
- Proper indexes and constraints.
- Transactions for critical business operations.

Authentication:
- Better Auth or another well-supported solution after compatibility verification.
- Secure session-based authentication for browser clients.
- Token-based authentication strategy for future mobile clients.
- Email verification.
- Password reset.
- MFA support.

Infrastructure:
- Docker.
- Docker Compose.
- Caddy or Traefik.
- S3-compatible object storage.
- GitHub Actions.

Development tooling:
- Bun as package manager and development tool.
- Node.js as production backend runtime.
- ESLint.
- Prettier.
- Vitest.
- Playwright.
- Supertest.

Do not use Bun-specific APIs in shared business logic unless explicitly justified.

Verify framework and library compatibility before implementation. Do not invent APIs or rely on deprecated packages.

---

## 4. Architecture Requirements

Use a modular monolith.

Do not begin with microservices.

Separate the frontend from the backend.

The backend must expose a versioned REST API:
`/api/v1`

The API must be usable by:
- TanStack Start frontend.
- Future React Native mobile app.
- Third-party integrations.
- External customer applications.

Keep business logic independent of HTTP controllers, hosting providers and UI frameworks.

Suggested backend modules:

- Authentication
- Users
- Tenants
- Memberships
- Roles
- Permissions
- Business Settings
- Products
- Categories
- Product Variants
- Inventory
- Cart
- Checkout
- Orders
- Payments
- Customers
- Discounts
- Shipping
- Notifications
- File Management
- Analytics
- Audit Logs
- Integrations

Every module should have clear boundaries and responsibilities.

Avoid circular dependencies.

Use dependency injection appropriately.

Do not place all business logic in controllers or service classes containing unrelated functionality.

---

## 5. Multi-Tenancy

The platform must support multiple independent businesses.

Every business-owned resource must belong to a tenant.

Implement:
- Tenant creation.
- Tenant membership.
- Tenant-specific configuration.
- Tenant-specific branding.
- Tenant-specific permissions.
- Tenant-specific data.
- Tenant-specific module configuration.

Security requirement:

A user must never access another tenant's resources unless explicitly authorized.

Never trust tenant IDs provided by the client without verifying membership and permissions.

Enforce tenant context in the backend data-access layer.

Evaluate PostgreSQL Row-Level Security as an additional isolation mechanism.

Include automated tests attempting cross-tenant access.

Support two deployment modes architecturally:

1. Shared multi-tenant deployment.
2. Independent single-customer deployment with its own application and database.

Do not create separate codebases for these deployment modes.

---

## 6. Core Platform Features

Implement:

- Registration and authentication.
- Login and logout.
- Email verification.
- Password reset.
- User profile.
- Business creation and onboarding.
- Team invitations.
- User memberships.
- Role-based access control.
- Granular permissions.
- Business settings.
- Branding configuration.
- Currency and timezone.
- Language configuration.
- Feature/module configuration.
- Notification preferences.
- Audit logging.
- File management.
- API documentation.
- Integration configuration.

Support multiple users per business.

Provide predefined roles such as Owner, Admin, Manager and Staff.

Allow custom roles.

Permissions must be enforced server-side.

---

## 7. E-commerce Module

Build a complete, usable e-commerce module.

### Storefront

- Customizable homepage.
- Reusable content sections.
- Product listings.
- Product detail pages.
- Categories.
- Collections.
- Search.
- Filters.
- Sorting.
- Product variants.
- Product images and galleries.
- Product reviews.
- Wishlist.
- Shopping cart.
- Guest checkout.
- Customer accounts.
- Coupons.
- Discounts.
- Related products.
- Responsive layouts.
- SEO metadata.
- Sitemap.
- Robots configuration.

### Products

Support:
- Simple products.
- Variable products.
- Product attributes.
- SKU.
- Pricing.
- Sale pricing.
- Stock tracking.
- Product status.
- Multiple images.
- Categories.
- Search metadata.

### Inventory

- Stock quantities.
- Stock adjustments.
- Low-stock alerts.
- Inventory movement history.
- Variant-level inventory.
- Prevent overselling.
- Transaction-safe stock updates.

### Orders

- Order creation.
- Order history.
- Order status management.
- Payment status.
- Shipping status.
- Order cancellation.
- Refund workflows.
- Order notes.
- Printable invoices.
- Email notifications.

Use database transactions for checkout and order creation.

Use idempotency protection for payment and checkout operations.

Never assume a payment succeeded based solely on a frontend response.

### Payments

Create an extensible payment-provider architecture.

Initial methods:
- Cash on delivery.
- Manual bank transfer.

Design adapters for future payment gateways.

Do not store raw card details.

Verify payment webhooks securely.

### Shipping

- Shipping methods.
- Shipping charges.
- Delivery zones.
- Delivery status.
- Tracking information.

---

## 8. Dashboard

Build a professional business dashboard.

Include:

- Revenue overview.
- Orders overview.
- Customer statistics.
- Sales charts.
- Top-selling products.
- Recent orders.
- Low-stock alerts.
- Recent activities.
- Quick actions.

Management sections:
- Products.
- Categories.
- Inventory.
- Orders.
- Customers.
- Discounts.
- Shipping.
- Payments.
- Team.
- Roles.
- Settings.
- Store customization.
- Integrations.

Analytics must be based on real database data.

Never use hardcoded fake statistics in production screens.

Provide useful loading, empty, error and success states.

---

## 9. Customization and Extensibility

The platform must be configurable without modifying its core source code for every customer.

Support:

- Business-specific branding.
- Logo.
- Color themes.
- Typography configuration.
- Storefront themes.
- Configurable navigation.
- Feature toggles.
- Business-specific settings.
- Custom domain support as a future capability.
- Module registration architecture.

Create clear interfaces for adding future business modules.

A future restaurant module should be able to introduce menus, tables and restaurant orders without modifying unrelated e-commerce logic.

Do not implement an unrestricted dynamic code execution or arbitrary plugin system in the initial version.

---

## 10. Mobile and API Readiness

Do not build a separate mobile application in the initial MVP.

However, all backend functionality must be accessible through documented APIs.

Plan for React Native and Expo.

Ensure:
- Mobile-compatible authentication.
- Token/session lifecycle design.
- API pagination.
- Consistent error responses.
- Stable API contracts.
- Upload support.
- Mobile-friendly checkout and order flows.

Do not couple business logic to server-rendered frontend functions.

---

## 11. Security Standards

Use OWASP ASVS as a verification reference and OWASP API Security Top 10 as a threat checklist.

Implement:

- Argon2id password hashing if handling passwords directly.
- Secure session management.
- Secure cookies.
- CSRF protection where applicable.
- CORS allowlists.
- Rate limiting.
- Request validation.
- Input sanitization where appropriate.
- SQL injection prevention.
- XSS protection.
- Secure file uploads.
- Content Security Policy.
- Secure HTTP headers.
- Authentication throttling.
- Authorization checks.
- Tenant isolation.
- Audit logs.
- Secrets management.
- Dependency vulnerability scanning.
- Database backups.
- Least-privilege infrastructure.

Never expose:
- Password hashes.
- Session tokens.
- API secrets.
- Internal stack traces.
- Sensitive payment data.

Create security tests for:
- Unauthorized access.
- Cross-tenant access.
- Privilege escalation.
- IDOR.
- Invalid input.
- Authentication abuse.
- Payment webhook spoofing.
- File upload abuse.

Do not claim security compliance without documented testing.

---

## 12. Performance Requirements

Set measurable performance targets.

Core Web Vitals:
- LCP: below 2.5 seconds.
- INP: below 200 milliseconds.
- CLS: below 0.1.

Lighthouse targets:
- Performance: 90+.
- Accessibility: 95+.
- Best Practices: 95+.
- SEO: 95+.

Backend:
- API p95 latency target below 300ms for ordinary indexed database operations under defined test conditions.
- API p99 target below 800ms.
- Track error rate.
- Track throughput.
- Track memory consumption.
- Track database query latency.

Use:
- Lighthouse.
- Chrome DevTools.
- Web Vitals.
- k6.
- Playwright.
- OpenTelemetry.

Run load tests with 10, 50, 100 and 250 concurrent virtual users.

Record the environment, dataset, test duration and results.

Optimize:
- Database indexes.
- Query patterns.
- Pagination.
- Image sizes.
- Lazy loading.
- Code splitting.
- Caching.
- API response sizes.
- Unnecessary frontend re-renders.

Do not introduce caching without a clear invalidation strategy.

---

## 13. Design and User Experience

The application must look like a premium commercial SaaS product.

Visual inspiration:
- Linear.
- Stripe.
- Shopify.
- Vercel.
- Raycast.

Do not copy their interfaces.

Create an original and consistent design system.

Design principles:
- Minimal.
- Clean.
- Premium.
- Professional.
- Functional.
- Consistent.
- Accessible.
- Responsive.

Typography:
- Inter or Geist.

Icons:
- Lucide.

Requirements:
- Light and dark themes.
- Responsive navigation.
- Collapsible sidebar.
- Mobile drawer.
- Searchable navigation.
- Command menu.
- Breadcrumbs.
- Consistent spacing.
- Consistent button hierarchy.
- Consistent forms.
- Accessible dialogs.
- Toast notifications.
- Loading skeletons.
- Empty states.
- Error states.
- Confirmation dialogs.
- Subtle transitions.
- Keyboard accessibility.

Avoid:
- Excessive gradients.
- Excessive rounded cards.
- Unnecessary decorative elements.
- Random color choices.
- Generic AI dashboard designs.
- Overloaded interfaces.
- Tiny unreadable text.
- Inconsistent spacing.
- Unnecessary animations.

Every screen must be designed intentionally.

Do not sacrifice usability for visual appearance.

---

## 14. Testing Strategy

Unit tests:
- Business logic.
- Pricing calculations.
- Permissions.
- Validation.
- Inventory operations.

Integration tests:
- Database operations.
- Authentication.
- Tenant isolation.
- Orders.
- Checkout.
- Payment workflows.

End-to-end tests:
- Business registration.
- Business onboarding.
- Login.
- Product creation.
- Product browsing.
- Cart.
- Checkout.
- Order management.
- Customer management.
- Team invitations.
- Permission enforcement.

Use realistic test data.

Test failure cases, not just successful flows.

No critical feature should be marked complete without relevant automated tests.

---

## 15. Deployment and Self-Hosting

The product must support independent customer deployment.

Use Docker Compose.

Provide:
- Frontend container.
- Backend container.
- PostgreSQL configuration.
- Reverse proxy.
- Environment configuration.
- Database migrations.
- Health checks.
- Persistent volumes.
- Backup scripts.
- Restore instructions.
- Logging.
- HTTPS setup.
- Upgrade documentation.

A customer should be able to deploy the application on a VPS using documented instructions.

Target deployment process:

1. Provision VPS.
2. Install Docker.
3. Download deployment package.
4. Configure environment variables.
5. Configure domain.
6. Start Docker Compose.
7. Run migrations.
8. Create initial administrator.
9. Verify application health.

Do not require customers to depend on your hosting account.

Keep customer data and infrastructure independent.

---

## 16. Development Workflow

Do not attempt to generate the entire application in one response.

Work in phases.

### Phase 0: Research and architecture

Before coding:
- Analyze all requirements.
- Identify architectural risks.
- Verify library compatibility.
- Design the architecture.
- Design database relationships.
- Define API conventions.
- Define module boundaries.
- Define security strategy.
- Define deployment strategy.

Deliver:
- Architecture document.
- Technology decisions.
- Database ERD.
- Folder structure.
- API conventions.
- Threat model.
- Development roadmap.

Wait for architectural review before proceeding.

### Phase 1: Foundation

- Monorepo.
- Frontend setup.
- Backend setup.
- PostgreSQL.
- Drizzle migrations.
- Authentication.
- Tenant architecture.
- Authorization.
- Design system.
- Docker development environment.
- CI pipeline.

### Phase 2: E-commerce MVP

- Products.
- Categories.
- Inventory.
- Storefront.
- Cart.
- Checkout.
- Orders.
- Customers.
- Dashboard.

### Phase 3: Customization

- Branding.
- Themes.
- Feature configuration.
- Storefront customization.
- Roles and permissions.

### Phase 4: Quality and security

- Unit tests.
- Integration tests.
- E2E tests.
- Security tests.
- Performance tests.
- Accessibility audit.
- Error handling.

### Phase 5: Production readiness

- Docker deployment.
- Backups.
- Monitoring.
- Documentation.
- Installation guide.
- Upgrade guide.
- Recovery testing.

### Phase 6: Future expansion

- React Native app.
- Restaurant module.
- CRM.
- Appointments.
- Invoicing.
- Additional integrations.

---

## 17. Code Quality Rules

- Strict TypeScript.
- Avoid `any`.
- No unnecessary abstractions.
- No duplicated business logic.
- No giant components.
- No giant service classes.
- No circular module dependencies.
- No hardcoded secrets.
- No fake production data.
- No unvalidated API input.
- No unchecked tenant access.
- No silent error swallowing.
- No undocumented critical workflows.
- Use clear naming conventions.
- Use consistent API responses.
- Use database transactions where necessary.
- Keep functions focused.
- Keep modules independently understandable.

Do not install packages just because they are popular.

Explain significant dependencies and their purpose.

Prefer maintained libraries with verified compatibility.

---

## 18. Final Acceptance Criteria

The product is not complete merely because it runs.

It must demonstrate:

1. A customer can create a business.
2. The business owner can invite team members.
3. Permissions are enforced.
4. A business can configure its branding.
5. Products can be created and managed.
6. Customers can browse the storefront.
7. Customers can add products to their cart.
8. Customers can complete a checkout using supported payment methods.
9. Orders can be managed.
10. Inventory is updated safely.
11. Tenant data remains isolated.
12. The frontend works on mobile screens.
13. APIs are documented and usable independently.
14. Critical security tests pass.
15. Performance is measured against defined targets.
16. The system can be deployed on a customer's VPS.
17. Database backups can be restored.
18. The system has usable documentation.

For every completed phase, report:
- What was implemented.
- Files created or modified.
- Architectural decisions.
- Tests executed.
- Test results.
- Known issues.
- Security considerations.
- Performance measurements.
- Remaining work.

Never claim something is implemented or tested unless it actually is.

---

## 19. Your First Task

Do not start coding yet.

First produce:

1. A complete architecture proposal.
2. A detailed monorepo folder structure.
3. Database ER diagram and schema proposal.
4. Backend module dependency diagram.
5. API design conventions.
6. Authentication and authorization strategy.
7. Multi-tenant isolation strategy.
8. Security threat model.
9. Performance measurement strategy.
10. UI design system specification.
11. Docker deployment architecture.
12. A realistic phased implementation roadmap.

Identify anything in this specification that is unnecessarily complex, technically incompatible or risky.

Challenge weak architectural decisions rather than blindly following instructions.

Prioritize a reliable, maintainable MVP that can evolve into a commercial product.

Do not start implementation until the architecture has been reviewed and approved.
