-- Throwaway spike schema: tenant-scoped shopper auth. Not Phase 1 code.
DROP SCHEMA IF EXISTS shop CASCADE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_owner') THEN CREATE ROLE app_owner NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_user') THEN CREATE ROLE app_user LOGIN PASSWORD 'app_user' NOBYPASSRLS; END IF;
END $$;
CREATE SCHEMA shop AUTHORIZATION app_owner;
SET ROLE app_owner;

CREATE TABLE shop.tenant (
  id uuid PRIMARY KEY,
  host text NOT NULL UNIQUE,
  name text NOT NULL
);

CREATE TABLE shop.customer (
  tenant_id uuid NOT NULL REFERENCES shop.tenant(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL,
  email_verified_at timestamptz,
  password_hash text,               -- optional later (Argon2id); unused in the spike
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX customer_tenant_email ON shop.customer (tenant_id, lower(email));

-- One live challenge per (tenant, email): issuing a new code replaces the old one.
CREATE TABLE shop.login_challenge (
  tenant_id uuid NOT NULL REFERENCES shop.tenant(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email_norm text NOT NULL,
  code_mac text NOT NULL,           -- HMAC-SHA256(pepper, id || code); never the code
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX login_challenge_live ON shop.login_challenge (tenant_id, email_norm) WHERE consumed_at IS NULL;

CREATE TABLE shop.customer_session (
  tenant_id uuid NOT NULL,
  token_hash bytea NOT NULL,        -- SHA-256 of a 32-byte random token
  customer_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,  -- absolute cap
  revoked_at timestamptz,
  PRIMARY KEY (token_hash),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES shop.customer(tenant_id, id)
);

CREATE TABLE shop.cart (
  tenant_id uuid NOT NULL REFERENCES shop.tenant(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE,
  customer_id uuid,
  items jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE shop.orders (
  tenant_id uuid NOT NULL REFERENCES shop.tenant(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL,
  customer_id uuid,
  total_minor bigint NOT NULL,
  status_token_hash bytea NOT NULL, -- guest order-status link
  status_token_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES shop.customer(tenant_id, id)
);
CREATE INDEX orders_guest_email ON shop.orders (tenant_id, lower(email)) WHERE customer_id IS NULL;

-- RLS: one PERMISSIVE policy per table on the transaction-local tenant id.
-- Missing or empty setting -> NULL -> no rows, and WITH CHECK refuses writes.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['customer','login_challenge','customer_session','cart','orders'] LOOP
    EXECUTE format('ALTER TABLE shop.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE shop.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON shop.%I AS PERMISSIVE FOR ALL TO app_user
      USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA shop TO app_user;
GRANT SELECT ON shop.tenant TO app_user;   -- host lookup happens before tenant context exists
GRANT SELECT, INSERT, UPDATE ON shop.customer, shop.login_challenge, shop.customer_session, shop.cart, shop.orders TO app_user;
GRANT DELETE ON shop.login_challenge, shop.customer_session TO app_user;
RESET ROLE;
