import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/platform/config/index.js';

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
    });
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
