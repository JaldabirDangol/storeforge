-- StoreForge CI audit. Every query must return zero rows; src/audit.ts fails on any row.
-- Run after the migrations, as the superuser or app_migrate (it reads catalogs only).
-- From the Phase 0 RLS spike (03-audit.sql), which caught all four faults planted on purpose.

-- 1. Only these roles may bypass RLS.
SELECT 'unexpected BYPASSRLS or superuser role' AS problem, rolname
  FROM pg_roles
 WHERE (rolbypassrls OR rolsuper)
   AND rolname NOT IN ('postgres', 'app_xtenant', 'app_backup');

-- 2. app_owner and app_xtenant cannot log in, and only the migration login is a member of either.
SELECT 'role that must not log in can log in' AS problem, rolname
  FROM pg_roles
 WHERE rolname IN ('app_owner', 'app_xtenant') AND rolcanlogin
UNION ALL
SELECT 'unexpected member of ' || r.rolname, m.rolname
  FROM pg_auth_members am
  JOIN pg_roles r ON r.oid = am.roleid
  JOIN pg_roles m ON m.oid = am.member
 WHERE r.rolname IN ('app_owner', 'app_xtenant') AND m.rolname <> 'app_migrate';

-- 3. Every table with a tenant_id column has RLS enabled AND forced, is owned by app_owner,
--    and has at least one PERMISSIVE policy (restrictive policies alone hide every row).
SELECT 'tenant table not protected' AS problem, c.relname,
       c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
       pg_get_userbyid(c.relowner) AS owner,
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid AND p.polpermissive) AS permissive_policies
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p')
   AND EXISTS (SELECT 1 FROM pg_attribute a
                WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
   AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
        OR pg_get_userbyid(c.relowner) <> 'app_owner'
        OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polpermissive));

-- 4. Views run with the caller's rights.
SELECT 'view without security_invoker' AS problem, c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'app' AND c.relkind = 'v'
   AND NOT coalesce('security_invoker=true' = ANY (c.reloptions)
                    OR 'security_invoker=on' = ANY (c.reloptions), false);

-- 5. SECURITY DEFINER functions: pinned search_path, not executable by PUBLIC or app_user.
SELECT 'unsafe SECURITY DEFINER function' AS problem, p.proname, pg_get_userbyid(p.proowner) AS owner
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'app' AND p.prosecdef
   AND (NOT coalesce(EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'), false)
        OR has_function_privilege('public', p.oid, 'EXECUTE')
        OR has_function_privilege('app_user', p.oid, 'EXECUTE'));

-- 6. Runtime roles own nothing and cannot create objects.
SELECT 'runtime role owns or creates' AS problem, r.rolname
  FROM pg_roles r
 WHERE r.rolname IN ('app_user', 'app_worker', 'app_backup')
   AND (EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid)
        OR has_schema_privilege(r.rolname, 'app', 'CREATE')
        OR has_schema_privilege(r.rolname, 'public', 'CREATE'));
