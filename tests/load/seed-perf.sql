-- Performance data for one store: 10,000 products (3 variants each), 20,000 customers and
-- 100,000 orders. Run once on a fresh install, as the database superuser (bypasses RLS).
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE store ON COMMIT DROP AS SELECT id FROM app.organization LIMIT 1;

CREATE TEMP TABLE cat ON COMMIT DROP AS
  SELECT g AS n, gen_random_uuid() AS id FROM generate_series(0, 7) g;
INSERT INTO app.category (tenant_id, id, name, slug, position, published)
  SELECT store.id, cat.id, 'Category ' || (n + 1), 'category-' || (n + 1), n, true FROM store, cat;

CREATE TEMP TABLE prod ON COMMIT DROP AS
  SELECT g AS n, gen_random_uuid() AS id, gen_random_uuid() AS option_id FROM generate_series(1, 10000) g;
INSERT INTO app.product (tenant_id, id, title, slug, description, status, published_at, created_at)
  SELECT store.id, prod.id,
    (ARRAY['Cotton','Wool','Linen','Hemp','Silk'])[1 + n % 5] || ' ' ||
    (ARRAY['shawl','kurta','bag','scarf','jacket','cap','socks'])[1 + n % 7] || ' ' || n,
    'product-' || n,
    repeat('Hand made in Nepal from natural fibre. Wash gently and dry in shade. ', 4),
    'published', now() - n * interval '1 minute', now() - n * interval '1 minute'
  FROM store, prod;
INSERT INTO app.product_category (tenant_id, product_id, category_id)
  SELECT store.id, prod.id, cat.id FROM store, prod JOIN cat ON cat.n = prod.n % 8;
INSERT INTO app.product_option (tenant_id, id, product_id, name)
  SELECT store.id, option_id, prod.id, 'Size' FROM store, prod;

CREATE TEMP TABLE var ON COMMIT DROP AS
  SELECT prod.n, prod.id AS product_id, prod.option_id, s AS pos,
    gen_random_uuid() AS id, gen_random_uuid() AS value_id,
    (50000 + (prod.n % 400) * 500)::bigint AS price
  FROM prod, generate_series(0, 2) s;
INSERT INTO app.product_option_value (tenant_id, id, option_id, value, position)
  SELECT store.id, value_id, option_id, (ARRAY['S','M','L'])[pos + 1], pos FROM store, var;
INSERT INTO app.product_variant (tenant_id, id, product_id, sku, price_amount, currency, position)
  SELECT store.id, var.id, product_id, 'SKU-' || n || '-' || pos, price, 'NPR', pos FROM store, var;
INSERT INTO app.variant_option_value (tenant_id, product_id, variant_id, option_id, option_value_id)
  SELECT store.id, product_id, var.id, option_id, value_id FROM store, var;
-- Deep stock so the load test never sells out; one product in twenty is out of stock.
INSERT INTO app.inventory_level (tenant_id, variant_id, available)
  SELECT store.id, var.id, CASE WHEN n % 20 = 7 THEN 0 ELSE 100000 END FROM store, var;

CREATE TEMP TABLE zone ON COMMIT DROP AS SELECT gen_random_uuid() AS id;
INSERT INTO app.shipping_zone (tenant_id, id, name) SELECT store.id, zone.id, 'All Nepal' FROM store, zone;
INSERT INTO app.shipping_rate (tenant_id, id, zone_id, name, amount)
  SELECT store.id, gen_random_uuid(), zone.id, 'Standard', 15000 FROM store, zone;

CREATE TEMP TABLE cust ON COMMIT DROP AS
  SELECT g AS n, gen_random_uuid() AS id FROM generate_series(0, 19999) g;
INSERT INTO app.customer (tenant_id, id, email, name, phone, email_verified_at)
  SELECT store.id, cust.id, 'customer' || n || '@example.test', 'Customer ' || n,
    '98' || lpad(n::text, 8, '0'), now() FROM store, cust;

CREATE TEMP TABLE ord ON COMMIT DROP AS
  SELECT g AS n, gen_random_uuid() AS id, (g % 3)::int AS pos, 1 + g % 10000 AS product_n,
    CASE WHEN g > 99500 THEN 'pending' WHEN g % 25 = 0 THEN 'cancelled' ELSE 'fulfilled' END AS status
  FROM generate_series(1, 100000) g;
CREATE TEMP TABLE line ON COMMIT DROP AS
  SELECT ord.*, var.id AS variant_id, var.price FROM ord JOIN var ON var.n = ord.product_n AND var.pos = ord.pos;
INSERT INTO app."order" (tenant_id, id, number, status, customer_id, email, name, phone, province,
    district, municipality, street, delivery_zone_name, delivery_rate_name, currency, subtotal,
    discount_amount, delivery_amount, total, access_token_hash, created_at, updated_at)
  SELECT store.id, l.id, l.n, l.status, cust.id, 'customer' || cust.n || '@example.test',
    'Customer ' || cust.n, '98' || lpad(cust.n::text, 8, '0'), 'Bagmati', 'Kathmandu',
    'Kathmandu', 'Ward 4', 'All Nepal', 'Standard', 'NPR', l.price, 0, 15000, l.price + 15000,
    encode(sha256(convert_to(l.id::text, 'UTF8')), 'hex'),
    now() - (100000 - l.n) * interval '5 minutes', now() - (100000 - l.n) * interval '5 minutes'
  FROM store, line l JOIN cust ON cust.n = l.n % 20000;
INSERT INTO app.order_line (tenant_id, id, order_id, variant_id, product_title, unit_price,
    quantity, line_total, position)
  SELECT store.id, gen_random_uuid(), l.id, l.variant_id, 'Product ' || l.product_n, l.price, 1,
    l.price, 0 FROM store, line l;
INSERT INTO app.payment (tenant_id, id, order_id, method, status, amount, currency)
  SELECT store.id, gen_random_uuid(), l.id, 'cod',
    CASE WHEN l.status = 'fulfilled' THEN 'paid' ELSE 'pending' END, l.price + 15000, 'NPR'
  FROM store, line l;
INSERT INTO app.order_counter (tenant_id, last_number) SELECT store.id, 100000 FROM store
  ON CONFLICT (tenant_id) DO UPDATE SET last_number = 100000;
COMMIT;
ANALYZE;
