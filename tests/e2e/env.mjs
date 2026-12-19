export const ADMIN_HOST = 'admin.storeforge.test';
export const STORE_HOST = 'shop.storeforge.test';
export const ADMIN = `https://${ADMIN_HOST}`;
export const SHOP = `https://${STORE_HOST}`;
export const HTTP_PORT = Number(process.env.E2E_HTTP_PORT ?? 3180);
export const HTTPS_PORT = Number(process.env.E2E_HTTPS_PORT ?? 3143);
export const MAIL_PORT = Number(process.env.E2E_MAIL_PORT ?? 3125);
export const OWNER_EMAIL = 'owner@storeforge.test';
