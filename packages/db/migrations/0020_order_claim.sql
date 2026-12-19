-- Hand-written. Runs as app_owner (src/migrate.ts does SET ROLE app_owner).
-- Claiming guest orders at sign-in (roadmap task 22): the checkout module's sign-in hook sets
-- customer_id on this store's orders that have no customer and the shopper's email. Only that
-- column is added; updated_at was granted in 0019. Nothing else of an order can change.
GRANT UPDATE (customer_id) ON app."order" TO app_user;
