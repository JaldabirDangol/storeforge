import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  httpsOrigin,
  loadConfig,
  loadWorkerConfig,
} from '../src/platform/config/index.js';

const minimal = {
  DATABASE_URL: 'postgres://app_user:secret@postgres:5432/app',
  ADMIN_HOST: 'admin.example.com',
  STORE_HOST: 'shop.example.com',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies defaults and derives the admin origin', () => {
    expect(loadConfig(minimal)).toEqual({
      nodeEnv: 'development',
      port: 3000,
      deploymentMode: 'single',
      databaseUrl: minimal.DATABASE_URL,
      adminHost: 'admin.example.com',
      storeHost: 'shop.example.com',
      apiHost: undefined,
      adminOrigin: 'https://admin.example.com',
      authSecret: 'x'.repeat(32),
      storage: { driver: 'disk', mediaDir: resolve('.media') },
      rateLimits: { storePerMinute: 600, adminPerMinute: 600 },
      payments: { holdMinutes: 60 },
    });
  });

  it('reads the S3 settings, and names what is missing', () => {
    const s3 = {
      ...minimal,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'shop-media',
      S3_ACCESS_KEY: 'key',
      S3_SECRET_KEY: 'secret',
    };
    expect(loadConfig({ ...s3, S3_ENDPOINT: 'https://s3.example.com' }).storage).toMatchObject({
      driver: 's3',
      s3: { bucket: 'shop-media', region: 'auto', forcePathStyle: false },
    });
    // AWS has no endpoint, so it needs a region.
    expect(() => loadConfig(s3)).toThrow(/S3_REGION/);
    expect(loadConfig({ ...s3, S3_REGION: 'ap-south-1' }).storage.s3?.endpoint).toBeUndefined();
    expect(() => loadConfig({ ...minimal, STORAGE_DRIVER: 's3' })).toThrow(
      /S3_BUCKET[\s\S]*S3_ACCESS_KEY[\s\S]*S3_SECRET_KEY/,
    );
  });

  it('reads every variable', () => {
    const config = loadConfig({
      ...minimal,
      NODE_ENV: 'production',
      PORT: '8080',
      DEPLOYMENT_MODE: 'multi',
      ADMIN_HOST: 'App.Localhost:8443',
      API_HOST: 'api.example.com',
    });
    expect(config).toMatchObject({
      nodeEnv: 'production',
      port: 8080,
      deploymentMode: 'multi',
      apiHost: 'api.example.com',
      adminOrigin: 'https://app.localhost:8443',
    });
  });

  it('leaves the origin without a port when PUBLIC_HTTPS_PORT is unset or empty', () => {
    for (const value of [undefined, '']) {
      const config = loadConfig({ ...minimal, PUBLIC_HTTPS_PORT: value });
      expect(config.publicHttpsPort).toBeUndefined();
      expect(config.adminOrigin).toBe('https://admin.example.com');
    }
  });

  it('puts PUBLIC_HTTPS_PORT in the origin in development', () => {
    const config = loadConfig({
      ...minimal,
      ADMIN_HOST: 'app.localhost',
      PUBLIC_HTTPS_PORT: '8443',
    });
    expect(config.publicHttpsPort).toBe(8443);
    expect(config.adminOrigin).toBe('https://app.localhost:8443');
    expect(config.adminHost).toBe('app.localhost');
    expect(httpsOrigin(config.storeHost, config.publicHttpsPort)).toBe(
      'https://shop.example.com:8443',
    );
  });

  it('refuses PUBLIC_HTTPS_PORT in production, naming it and nothing else', () => {
    expect(() =>
      loadConfig({ ...minimal, NODE_ENV: 'production', PUBLIC_HTTPS_PORT: '8443' }),
    ).toThrow(/PUBLIC_HTTPS_PORT: .*NODE_ENV=production/);
    expect(() => loadConfig({ ...minimal, NODE_ENV: 'production' })).not.toThrow();
  });

  it('refuses a bad PUBLIC_HTTPS_PORT: out of range, 443, or a port already in a host', () => {
    for (const bad of ['0', '65536', 'abc', '443', '84.43']) {
      expect(() => loadConfig({ ...minimal, PUBLIC_HTTPS_PORT: bad })).toThrow(/PUBLIC_HTTPS_PORT/);
    }
    expect(() =>
      loadConfig({ ...minimal, ADMIN_HOST: 'app.localhost:8443', PUBLIC_HTTPS_PORT: '8443' }),
    ).toThrow(/PUBLIC_HTTPS_PORT: cannot be combined/);
  });

  it('treats an empty API_HOST as unset', () => {
    expect(loadConfig({ ...minimal, API_HOST: '' }).apiHost).toBeUndefined();
  });

  it('fails fast with every bad variable named and no values echoed', () => {
    let error: unknown;
    try {
      loadConfig({
        DATABASE_URL: 'mysql://root:hunter2@db/app',
        ADMIN_HOST: 'https://admin.example.com/',
        PORT: 'eighty',
        DEPLOYMENT_MODE: 'cluster',
        BETTER_AUTH_SECRET: 'too-short-secret',
      });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as Error).message;
    for (const name of [
      'DATABASE_URL',
      'ADMIN_HOST',
      'STORE_HOST',
      'PORT',
      'DEPLOYMENT_MODE',
      'BETTER_AUTH_SECRET',
    ]) {
      expect(message).toContain(name);
    }
    expect(message).toContain('STORE_HOST: is required');
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('too-short-secret');
  });
});

describe('loadWorkerConfig', () => {
  const worker = { DATABASE_URL: 'postgres://app_worker:secret@postgres:5432/app' };
  const production = {
    ...worker,
    NODE_ENV: 'production',
    SMTP_HOST: 'smtp.example.com',
    SMTP_FROM: 'Example Shop <no-reply@example.com>',
  };

  it('sends to Mailpit in development when no SMTP server is set', () => {
    expect(loadWorkerConfig(worker)).toEqual({
      nodeEnv: 'development',
      databaseUrl: worker.DATABASE_URL,
      apiInternalUrl: 'http://127.0.0.1:3000',
      smtp: {
        host: '127.0.0.1',
        port: 1025,
        auth: undefined,
        from: 'Storeforge <no-reply@storeforge.localhost>',
        requireTls: false,
      },
    });
  });

  it('needs no auth secret or host settings', () => {
    expect(() => loadWorkerConfig(production)).not.toThrow();
  });

  it('reads every SMTP variable and requires TLS in production', () => {
    const config = loadWorkerConfig({
      ...production,
      SMTP_PORT: '465',
      SMTP_USER: 'mailer',
      SMTP_PASSWORD: 'smtp-pass',
    });
    expect(config.smtp).toEqual({
      host: 'smtp.example.com',
      port: 465,
      auth: { user: 'mailer', pass: 'smtp-pass' },
      from: 'Example Shop <no-reply@example.com>',
      requireTls: true,
    });
  });

  it('SMTP_REQUIRE_TLS overrides the default, and accepts only true or false', () => {
    expect(loadWorkerConfig({ ...production, SMTP_REQUIRE_TLS: 'false' }).smtp.requireTls).toBe(
      false,
    );
    expect(loadWorkerConfig({ ...worker, SMTP_REQUIRE_TLS: 'true' }).smtp.requireTls).toBe(true);
    expect(loadWorkerConfig({ ...production, SMTP_REQUIRE_TLS: '' }).smtp.requireTls).toBe(true);
    expect(() => loadWorkerConfig({ ...production, SMTP_REQUIRE_TLS: 'no' })).toThrow(
      /SMTP_REQUIRE_TLS/,
    );
  });

  it('defaults to port 587 for a named server, and treats empty values as unset', () => {
    const config = loadWorkerConfig({
      ...production,
      SMTP_PORT: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
    });
    expect(config.smtp.port).toBe(587);
    expect(config.smtp.auth).toBeUndefined();
  });

  it('requires the SMTP server and sender outside development', () => {
    expect(() => loadWorkerConfig({ ...worker, NODE_ENV: 'production', SMTP_HOST: '' })).toThrow(
      /SMTP_HOST: is required[\s\S]*SMTP_FROM: is required/,
    );
  });

  it('refuses a password without a user, a header-breaking sender and a host with a port', () => {
    let error: unknown;
    try {
      loadWorkerConfig({
        ...production,
        SMTP_HOST: 'smtp.example.com:587',
        SMTP_FROM: 'Shop <a@b.test>\r\nBcc: x@y.test',
        SMTP_PASSWORD: 'hunter2-smtp',
      });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as Error).message;
    expect(message).toContain('SMTP_HOST');
    expect(message).toContain('SMTP_FROM');
    expect(message).toContain('SMTP_USER');
    expect(message).not.toContain('hunter2-smtp');
  });
});
