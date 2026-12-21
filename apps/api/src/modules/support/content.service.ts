import { Inject, Injectable } from '@nestjs/common';
import {
  FAQ_MAX,
  type AdminQuestion,
  type AdminQuestionListQuery,
  type FaqEntry,
  type FaqList,
  type FaqWrite,
  type Page,
  type QuestionModeration,
  type QuestionWrite,
  type StoreQuestionList,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  faqEntry,
  product,
  productQuestion,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import type { Shopper } from '../customers/index.js';
import * as problems from './problems.js';

/** Unanswered questions one shopper may have waiting on one product. */
const MAX_WAITING = 3;
const SHOWN = 50;

const cursors = cursorCodec('admin.support.questions', z.tuple([z.iso.datetime(), z.uuid()]));

const questionColumns = {
  id: productQuestion.id,
  productTitle: product.title,
  productSlug: product.slug,
  authorName: productQuestion.authorName,
  body: productQuestion.body,
  answer: productQuestion.answer,
  status: productQuestion.status,
  createdAt: productQuestion.createdAt,
};

const faqColumns = {
  id: faqEntry.id,
  question: faqEntry.question,
  answer: faqEntry.answer,
  position: faqEntry.position,
  published: faqEntry.published,
};

async function publishedProduct(tx: TenantTx, slug: string): Promise<string> {
  const [found] = await tx
    .select({ id: product.id })
    .from(product)
    .where(and(eq(product.slug, slug), eq(product.status, 'published')));
  if (!found) throw problems.notFound();
  return found.id;
}

/** Product questions and answers, and the FAQ. */
@Injectable()
export class SupportContentService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  questions(tenantId: string, slug: string): Promise<StoreQuestionList> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const productId = await publishedProduct(tx, slug);
      const rows = await tx
        .select({
          authorName: productQuestion.authorName,
          body: productQuestion.body,
          answer: productQuestion.answer,
          createdAt: productQuestion.createdAt,
        })
        .from(productQuestion)
        .where(
          and(eq(productQuestion.productId, productId), eq(productQuestion.status, 'published')),
        )
        .orderBy(desc(productQuestion.createdAt), desc(productQuestion.id))
        .limit(SHOWN);
      return {
        items: rows.map((r) => ({
          ...r,
          answer: r.answer!,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    });
  }

  async ask(shopper: Shopper, slug: string, input: QuestionWrite): Promise<void> {
    const { tenantId, customerId } = shopper;
    await this.tenantDb.run({ tenantId }, async (tx) => {
      const productId = await publishedProduct(tx, slug);
      const waiting = await tx
        .select({ id: productQuestion.id })
        .from(productQuestion)
        .where(
          and(
            eq(productQuestion.productId, productId),
            eq(productQuestion.customerId, customerId),
            eq(productQuestion.status, 'pending'),
          ),
        );
      if (waiting.length >= MAX_WAITING) throw problems.tooManyQuestions();
      await tx.insert(productQuestion).values({ tenantId, productId, customerId, ...input });
    });
  }

  listQuestions(ctx: TenantContextOf, query: AdminQuestionListQuery): Promise<Page<AdminQuestion>> {
    const after = cursors.decode(query.cursor);
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await this.adminQuestions(
        tx,
        and(
          after
            ? sql`(${productQuestion.createdAt}, ${productQuestion.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
            : undefined,
          query.status && eq(productQuestion.status, query.status),
        ),
      ).limit(query.limit + 1);
      const built = buildPage(rows, query.limit, (r) => [r.createdAt.toISOString(), r.id], cursors);
      return {
        data: built.data.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        page: built.page,
      };
    });
  }

  moderate(ctx: TenantContextOf, id: string, input: QuestionModeration): Promise<AdminQuestion> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx
        .select()
        .from(productQuestion)
        .where(eq(productQuestion.id, id))
        .for('update');
      if (!current) throw problems.notFound();
      const answer = input.answer ?? current.answer;
      const status = input.status ?? current.status;
      if (status === 'published' && !answer) throw problems.answerRequired();
      await tx
        .update(productQuestion)
        .set({
          status,
          answer,
          ...(input.answer ? { answeredAt: new Date(), answeredByUserId: ctx.userId } : {}),
        })
        .where(eq(productQuestion.id, id));
      await this.audit(tx, ctx, 'support.question', 'product_question', id, { status });
      const [row] = await this.adminQuestions(tx, eq(productQuestion.id, id));
      return { ...row!, createdAt: row!.createdAt.toISOString() };
    });
  }

  async removeQuestion(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const gone = await tx
        .delete(productQuestion)
        .where(eq(productQuestion.id, id))
        .returning({ id: productQuestion.id });
      if (gone.length === 0) throw problems.notFound();
      await this.audit(tx, ctx, 'support.question_delete', 'product_question', id, {});
    });
  }

  faq(tenantId: string, publishedOnly: boolean): Promise<FaqList> {
    return this.tenantDb.run({ tenantId }, async (tx) => ({
      items: await tx
        .select(faqColumns)
        .from(faqEntry)
        .where(publishedOnly ? eq(faqEntry.published, true) : undefined)
        .orderBy(asc(faqEntry.position), asc(faqEntry.id)),
    }));
  }

  createFaq(ctx: TenantContextOf, input: FaqWrite): Promise<FaqEntry> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [{ count }] = (await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(faqEntry)) as [{ count: number }];
      if (count >= FAQ_MAX) throw problems.faqFull();
      const [row] = await tx
        .insert(faqEntry)
        .values({ tenantId: ctx.tenantId, ...input })
        .returning(faqColumns);
      await this.audit(tx, ctx, 'support.faq_create', 'faq_entry', row!.id, {});
      return row!;
    });
  }

  updateFaq(ctx: TenantContextOf, id: string, input: FaqWrite): Promise<FaqEntry> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .update(faqEntry)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(faqEntry.id, id))
        .returning(faqColumns);
      if (!row) throw problems.notFound();
      await this.audit(tx, ctx, 'support.faq_update', 'faq_entry', id, {});
      return row;
    });
  }

  async removeFaq(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const gone = await tx
        .delete(faqEntry)
        .where(eq(faqEntry.id, id))
        .returning({ id: faqEntry.id });
      if (gone.length === 0) throw problems.notFound();
      await this.audit(tx, ctx, 'support.faq_delete', 'faq_entry', id, {});
    });
  }

  private adminQuestions(tx: TenantTx, where: SQL | undefined) {
    return tx
      .select(questionColumns)
      .from(productQuestion)
      .innerJoin(product, eq(product.id, productQuestion.productId))
      .where(where)
      .orderBy(desc(productQuestion.createdAt), desc(productQuestion.id))
      .$dynamic();
  }

  private async audit(
    tx: TenantTx,
    ctx: TenantContextOf,
    action: string,
    entityType: string,
    entityId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    await tx.insert(auditLog).values({
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entityType,
      entityId,
      data,
    });
  }
}
