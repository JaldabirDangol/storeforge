import { Inject, Injectable } from '@nestjs/common';
import type {
  CustomerDetail,
  CustomerListQuery,
  CustomerOrder,
  CustomerSummary,
  Page,
  PageQuery,
} from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  order,
  payment,
  tenantSettings,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, count, desc, eq, ilike, inArray, lt, max, or, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec, ProblemException } from '../../platform/http/index.js';
import { ordersOfCustomer } from './order-facts.js';

/** Ids are UUIDv7, so ordering by id is newest first. */
const customerCursors = cursorCodec('admin.customers', z.tuple([z.uuid()]));
/** Order numbers are unique and only grow within a store. */
const orderCursors = cursorCodec('admin.customer-orders', z.tuple([z.int32()]));

type Row = typeof customer.$inferSelect;

/** `%` and `_` in user text must match themselves in LIKE patterns. */
const likeContains = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const notFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not found',
    detail: 'No such customer in this store.',
  });

/** The staff's view of the store's customers (roadmap task 25). Read only. */
@Injectable()
export class CustomerDirectoryService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: CustomerListQuery): Promise<Page<CustomerSummary>> {
    const after = customerCursors.decode(query.cursor);
    const pattern = query.q ? likeContains(query.q) : undefined;
    const data = await this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(customer)
        .where(
          and(
            after ? lt(customer.id, after[0]) : undefined,
            pattern
              ? or(
                  ilike(customer.email, pattern),
                  ilike(customer.name, pattern),
                  ilike(customer.phone, pattern),
                  ilike(customer.loginPhone, pattern),
                  // Most shoppers give their phone number only at checkout.
                  sql`EXISTS (SELECT 1 FROM ${order} WHERE ${ordersOfCustomer} AND ${ilike(order.phone, pattern)})`,
                )
              : undefined,
          ),
        )
        .orderBy(desc(customer.id))
        .limit(query.limit + 1);
      return this.summaries(tx, rows);
    });
    return buildPage(
      data.map(({ summary }) => summary),
      query.limit,
      (c): [string] => [c.id],
      customerCursors,
    );
  }

  async get(ctx: TenantContextOf, id: string): Promise<CustomerDetail> {
    const [found] = await this.tenantDb.run(ctx, async (tx) =>
      this.summaries(tx, await tx.select().from(customer).where(eq(customer.id, id))),
    );
    if (!found) throw notFound();
    return { ...found.summary, lastAddress: found.lastAddress };
  }

  async orders(ctx: TenantContextOf, id: string, query: PageQuery): Promise<Page<CustomerOrder>> {
    const after = orderCursors.decode(query.cursor);
    const rows = await this.tenantDb.run(ctx, async (tx) => {
      const [found] = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(eq(customer.id, id));
      if (!found) throw notFound();
      return tx
        .select({
          id: order.id,
          number: order.number,
          status: order.status,
          paymentStatus: payment.status,
          total: order.total,
          currency: order.currency,
          customerId: order.customerId,
          createdAt: order.createdAt,
        })
        .from(customer)
        .innerJoin(order, ordersOfCustomer)
        .leftJoin(payment, and(eq(payment.tenantId, order.tenantId), eq(payment.orderId, order.id)))
        .where(and(eq(customer.id, id), after ? lt(order.number, after[0]) : undefined))
        .orderBy(desc(order.number))
        .limit(query.limit + 1);
    });
    return buildPage(
      rows.map((row): CustomerOrder => ({
        id: row.id,
        number: row.number,
        status: row.status,
        paymentStatus: row.paymentStatus,
        total: { amount: row.total, currency: row.currency },
        guest: row.customerId === null,
        createdAt: row.createdAt.toISOString(),
      })),
      query.limit,
      (o): [number] => [o.number],
      orderCursors,
    );
  }

  /** Adds order totals and the latest delivery address to customer rows, in their order. */
  private async summaries(tx: TenantTx, rows: Row[]) {
    if (rows.length === 0) return [];
    const ids = inArray(
      customer.id,
      rows.map((r) => r.id),
    );
    const counted = sql`${order.status} <> 'cancelled'`;
    const totals = await tx
      .select({
        id: customer.id,
        orderCount: sql<number>`${count()} FILTER (WHERE ${counted})`.mapWith(Number),
        totalSpent: sql<number>`coalesce(sum(${order.total}) FILTER (WHERE ${counted}), 0)`.mapWith(
          Number,
        ),
        lastOrderAt: max(order.createdAt),
      })
      .from(customer)
      .innerJoin(order, ordersOfCustomer)
      .where(ids)
      .groupBy(customer.id);
    const latest = await tx
      .selectDistinctOn([customer.id], {
        id: customer.id,
        currency: order.currency,
        name: order.name,
        phone: order.phone,
        province: order.province,
        district: order.district,
        municipality: order.municipality,
        street: order.street,
        landmark: order.landmark,
      })
      .from(customer)
      .innerJoin(order, ordersOfCustomer)
      .where(ids)
      .orderBy(customer.id, desc(order.number));
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);

    return rows.map((row) => {
      const total = totals.find((t) => t.id === row.id);
      const last = latest.find((l) => l.id === row.id);
      const lastAddress = last
        ? {
            name: last.name,
            phone: last.phone,
            province: last.province,
            district: last.district,
            municipality: last.municipality,
            street: last.street,
            landmark: last.landmark,
          }
        : null;
      const summary: CustomerSummary = {
        id: row.id,
        email: row.email,
        name: row.name,
        phone: row.loginPhone ?? row.phone ?? last?.phone ?? null,
        district: last?.district ?? null,
        orderCount: total?.orderCount ?? 0,
        totalSpent: {
          amount: total?.totalSpent ?? 0,
          currency: last?.currency ?? settings?.currency ?? 'NPR',
        },
        lastOrderAt: total?.lastOrderAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
      return { summary, lastAddress };
    });
  }
}
