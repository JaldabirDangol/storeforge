/**
 * The Phase 1b gate with real mail: the owner signs in and invites a teammate; the invitation and
 * the teammate's verification mail go through the outbox, the worker (as app_worker) delivers
 * them over SMTP to a fake server on 127.0.0.1, and the teammate joins using only the links in
 * the delivered mail. No mail leaves this machine.
 */
import { Logger } from '@nestjs/common';
import { createDb } from '@storeforge/db';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  OutboxWorker,
  createSmtpTransport,
  type MailTransport,
} from '../../src/platform/mail/index.js';
import { AuthTestEnv, PASSWORD, type Actor } from '../support/auth.js';
import { FakeSmtpServer } from '../support/fake-smtp.js';

const env = new AuthTestEnv();
const smtp = new FakeSmtpServer();
let transport: MailTransport;
let workerPool: pg.Pool;
let worker: OutboxWorker;
let owner: Actor & { businessId: string };

beforeAll(async () => {
  Logger.overrideLogger(false);
  await env.start('single', [], { outboxMail: true });
  owner = await env.createOwner('owner@shop.test', 'Corner Shop');
  const port = await smtp.start();
  transport = createSmtpTransport({
    host: '127.0.0.1',
    port,
    auth: undefined,
    from: 'Corner Shop <no-reply@shop.test>',
    requireTls: false,
  });
  workerPool = new pg.Pool({ connectionString: env.workerUrl, max: 2 });
  worker = new OutboxWorker(createDb(workerPool), transport, { logger: Logger });
}, 120_000);

afterAll(async () => {
  transport?.close();
  await smtp.stop();
  await workerPool?.end();
  await env.stop();
});

/** The one link in the body of the latest mail to `to`. */
function linkIn(to: string, subject: RegExp): string {
  const mail = [...smtp.received]
    .reverse()
    .find((m) => m.to[0] === to && subject.test(FakeSmtpServer.headerOf(m, 'Subject') ?? ''));
  if (!mail) throw new Error(`no mail to ${to} matching ${subject}`);
  const link = /https:\/\/\S+/.exec(FakeSmtpServer.textOf(mail))?.[0];
  if (!link) throw new Error('no link in the mail');
  return link;
}

describe('invite a teammate with mail delivered by the worker', () => {
  it('queues the invitation under the business, and the worker delivers it', async () => {
    const inv = await env.invite(owner, 'teammate@shop.test', 'staff', owner.businessId);
    expect(inv.status).toBe(200);
    // Nothing went to the in-memory mailer: the api wrote to the outbox.
    expect(env.mailer.sent.filter((m) => m.kind === 'invitation')).toEqual([]);
    expect(
      await env.sql('select kind, tenant_id, status from app.outbox where kind = $1', [
        'invitation',
      ]),
    ).toEqual([{ kind: 'invitation', tenant_id: owner.businessId, status: 'pending' }]);

    expect(await worker.runOnce()).toBe(1);
    expect(linkIn('teammate@shop.test', /Corner Shop/)).toBe(
      `${env.config.adminOrigin}/admin/accept-invitation/${inv.body.id}`,
    );
  });

  it('the teammate signs up, verifies through the delivered link, signs in and joins', async () => {
    const invitationId = linkIn('teammate@shop.test', /Corner Shop/)
      .split('/')
      .pop();
    const up = await env.call('POST', '/api/v1/auth/sign-up/email', {
      body: { invitationId, email: 'teammate@shop.test', password: PASSWORD, name: 'Teammate' },
    });
    expect(up.status).toBe(200);
    expect(
      await env.sql('select tenant_id, status from app.outbox where kind = $1', ['verify-email']),
    ).toEqual([{ tenant_id: null, status: 'pending' }]);
    expect(await worker.runOnce()).toBe(1);

    const verified = await env.follow(linkIn('teammate@shop.test', /Confirm your email/));
    expect([200, 302]).toContain(verified.status);
    const teammate = await env.signIn('teammate@shop.test');

    const accepted = await env.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: teammate.cookie,
      body: { invitationId },
    });
    expect(accepted.status).toBe(200);
    expect(
      await env.sql('select role from app.member where user_id = $1 and organization_id = $2', [
        teammate.userId,
        owner.businessId,
      ]),
    ).toEqual([{ role: 'staff' }]);

    // Every row was delivered, and none keeps an address or a link.
    expect(await env.sql('select status, payload from app.outbox order by created_at')).toEqual([
      { status: 'sent', payload: null },
      { status: 'sent', payload: null },
    ]);
  });
});
