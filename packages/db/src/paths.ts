import { fileURLToPath } from 'node:url';

// Resolved from this file, so they work from src/ (tests) and from dist/ (built package).
export const rolesSqlPath = fileURLToPath(new URL('../sql/000_roles.sql', import.meta.url));
export const auditSqlPath = fileURLToPath(new URL('../sql/audit.sql', import.meta.url));
export const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
