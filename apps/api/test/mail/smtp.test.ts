import { afterEach, describe, expect, it } from 'vitest';
import type { SmtpConfig } from '../../src/platform/config/index.js';
import { createSmtpTransport, isPermanentFailure } from '../../src/platform/mail/index.js';
import { FakeSmtpServer, type FakeSmtpOptions } from '../support/fake-smtp.js';

// Every test talks to a fake server on 127.0.0.1: no mail leaves this machine.
let server: FakeSmtpServer | undefined;
afterEach(async () => {
  await server?.stop();
  server = undefined;
});

async function serve(options: FakeSmtpOptions = {}, smtp: Partial<SmtpConfig> = {}) {
  server = new FakeSmtpServer(options);
  const port = await server.start();
  const transport = createSmtpTransport({
    host: '127.0.0.1',
    port,
    auth: undefined,
    from: 'Test Shop <no-reply@shop.test>',
    requireTls: false,
    ...smtp,
  });
  return { server, transport };
}

const message = {
  to: 'erin@shop.test',
  subject: 'Confirm your email address',
  text: `Open this link:\n\nhttps://admin.test/api/v1/auth/verify-email?token=${'t'.repeat(120)}\n`,
};

describe('SMTP transport', () => {
  it('delivers a text message with the configured sender', async () => {
    const { server, transport } = await serve();
    await transport.send(message);
    transport.close();
    expect(server.received).toHaveLength(1);
    const [mail] = server.received;
    expect(mail!.from).toBe('no-reply@shop.test');
    expect(mail!.to).toEqual(['erin@shop.test']);
    expect(FakeSmtpServer.headerOf(mail!, 'From')).toBe('Test Shop <no-reply@shop.test>');
    expect(FakeSmtpServer.headerOf(mail!, 'Subject')).toBe('Confirm your email address');
    // The long link survives line wrapping intact.
    expect(FakeSmtpServer.textOf(mail!)).toContain(`token=${'t'.repeat(120)}`);
  });

  it('logs in with SMTP_USER and SMTP_PASSWORD', async () => {
    const credentials = { user: 'mailer', pass: 'smtp-test-password' };
    const { server, transport } = await serve({ credentials }, { auth: credentials });
    await transport.send(message);
    transport.close();
    expect(server.received[0]?.auth).toEqual(credentials);
  });

  it('reports a refused recipient as a permanent failure', async () => {
    const { server, transport } = await serve({ rejectRecipients: ['erin@shop.test'] });
    const err = await transport.send(message).then(
      () => null,
      (e: unknown) => e,
    );
    transport.close();
    expect(err).not.toBeNull();
    expect(isPermanentFailure(err)).toBe(true);
    expect(server.received).toHaveLength(0);
  });

  it('reports a 4xx reply as a failure worth retrying', async () => {
    const { server, transport } = await serve({ failDataTimes: 1 });
    const err = await transport.send(message).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).not.toBeNull();
    expect(isPermanentFailure(err)).toBe(false);
    await transport.send(message);
    transport.close();
    expect(server.received).toHaveLength(1);
  });

  it('refuses to send without STARTTLS when TLS is required', async () => {
    const { server, transport } = await serve(
      { credentials: { user: 'mailer', pass: 'pw-must-not-leak' } },
      { requireTls: true, auth: { user: 'mailer', pass: 'pw-must-not-leak' } },
    );
    const err = await transport.send(message).then(
      () => null,
      (e: unknown) => e,
    );
    transport.close();
    expect(err).not.toBeNull();
    expect(isPermanentFailure(err)).toBe(false);
    expect(server.received).toHaveLength(0);
  });

  it('fails, retryably, when nothing listens', async () => {
    const { server, transport } = await serve();
    await server.stop();
    const err = await transport.send(message).then(
      () => null,
      (e: unknown) => e,
    );
    transport.close();
    expect(err).not.toBeNull();
    expect(isPermanentFailure(err)).toBe(false);
  });
});
