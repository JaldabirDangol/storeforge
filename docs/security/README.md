# Security documentation

This folder holds the security design of the platform as approved in Phase 0 on 17 December 2026, and the plan for proving it with tests. Nothing described here is built yet; where a Phase 0 proof of concept tested part of a control, the documents say so and point to it under `phase0-review/`.

| Document | What it covers |
| --- | --- |
| [authentication.md](./authentication.md) | How staff sign in (Better Auth behind our own auth layer), how shoppers sign in (our own tenant-scoped email-code module, guest checkout, account claiming), roles and permissions, and the Phase 0 proofs of concept for both |
| [threat-model.md](./threat-model.md) | The threats to the platform by STRIDE category, with the mitigation for each and the OWASP API Security Top 10 item it answers |
| [controls-checklist.md](./controls-checklist.md) | Every security control the master specification asks for, how the design implements it, the ASVS and API Top 10 reference, the test that proves it and its current status |
| [security-tests.md](./security-tests.md) | The security test plan: concrete test cases with IDs for unauthorized access, cross-tenant access, privilege escalation, IDOR, invalid input, auth abuse, webhook spoofing, file uploads and row-level security, with tool and location for each |

Suggested reading order: threat model, then authentication, then the controls checklist, then the test plan. Tenant isolation is described in [multi-tenant isolation](../architecture/multi-tenancy.md), and the general testing approach and CI gates in the [testing strategy](../testing/strategy.md).
