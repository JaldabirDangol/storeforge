import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  MAX_SYNONYM_GROUPS,
  STORE_SUGGEST_QUERIES,
  type SearchReport,
  type Synonym,
  type SynonymInput,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  searchSynonym,
  searchTerm,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { asc, desc, eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { recordableTerm } from './terms.js';

/** Counts older than this are deleted; the report reaches back this far at most. */
const KEEP_DAYS = 90;
/** New words kept per day, so made-up searches cannot grow the table without end. */
const TERMS_PER_DAY = 2000;
/** A search is popular once it was made this often, so one person's words are never shown. */
export const POPULAR_AFTER = 3;
const REPORT_LIMIT = 50;

/** The store's synonyms, and counts of what was searched for. */
@Injectable()
export class SearchService {
  private readonly tenantDb: TenantDb;
  private readonly logger = new Logger('Search');

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Every group of words that mean the same. */
  async synonymGroups(tenantId: string): Promise<string[][]> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) => synonymRows(tx));
    return rows.map((r) => r.terms);
  }

  async synonyms(ctx: TenantContextOf): Promise<Synonym[]> {
    return this.tenantDb.run(ctx, (tx) => synonymRows(tx));
  }

  async addSynonym(ctx: TenantContextOf, { terms }: SynonymInput): Promise<Synonym> {
    return this.tenantDb.run(ctx, async (tx) => {
      const all = await synonymRows(tx);
      if (all.length >= MAX_SYNONYM_GROUPS) {
        throw new ProblemException({
          status: 409,
          code: 'SYNONYM_LIMIT',
          title: `A store has at most ${MAX_SYNONYM_GROUPS} synonym groups`,
        });
      }
      const id = uuidv7();
      await tx.insert(searchSynonym).values({ tenantId: ctx.tenantId, id, terms });
      await audit(tx, ctx, 'search.synonym.create', id, { terms });
      return { id, terms };
    });
  }

  async removeSynonym(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [gone] = await tx
        .delete(searchSynonym)
        .where(eq(searchSynonym.id, id))
        .returning({ terms: searchSynonym.terms });
      if (!gone) {
        throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
      }
      await audit(tx, ctx, 'search.synonym.delete', id, { terms: gone.terms });
    });
  }

  /**
   * Counts one search. Only the words and the day are kept. A failure is logged and swallowed:
   * the shopper still gets the results.
   */
  async record(tenantId: string, query: string, found: number): Promise<void> {
    const term = recordableTerm(query);
    if (!term) return;
    const zero = found === 0 ? 1 : 0;
    try {
      await this.tenantDb.run({ tenantId }, async (tx) => {
        await tx.execute(sql`
          insert into ${searchTerm} as t (tenant_id, day, term, searches, zero_results)
          select ${tenantId}::uuid, current_date, ${term}, 1, ${zero}::int
           where exists (select 1 from ${searchTerm} where ${searchTerm.day} = current_date
                           and ${searchTerm.term} = ${term})
              or (select count(*) from ${searchTerm} where ${searchTerm.day} = current_date)
                   < ${TERMS_PER_DAY}
          on conflict (tenant_id, day, term) do update
            set searches = t.searches + 1, zero_results = t.zero_results + excluded.zero_results`);
        // Now and then, rather than on a schedule of its own.
        if (Math.random() < 0.01) {
          await tx
            .delete(searchTerm)
            .where(sql`${searchTerm.day} < current_date - ${KEEP_DAYS}::int`);
        }
      });
    } catch (err) {
      const error = err instanceof Error ? err.name : 'unknown';
      this.logger.error({ msg: 'search not counted', tenantId, error });
    }
  }

  /** Frequent searches that found something, those starting with `prefix` if given. */
  async popular(tenantId: string, prefix: string): Promise<string[]> {
    const start = prefix.toLowerCase().replace(/\s+/g, ' ').trim();
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ term: searchTerm.term })
        .from(searchTerm)
        .where(
          sql`${searchTerm.day} > current_date - 30 and starts_with(${searchTerm.term}, ${start})`,
        )
        .groupBy(searchTerm.term)
        // The newest day decides whether it still finds something.
        .having(
          sql`sum(${searchTerm.searches} - ${searchTerm.zeroResults}) >= ${POPULAR_AFTER}
            and (array_agg(${searchTerm.searches} > ${searchTerm.zeroResults}
                           order by ${searchTerm.day} desc))[1]`,
        )
        .orderBy(desc(sql`sum(${searchTerm.searches})`), asc(searchTerm.term))
        .limit(STORE_SUGGEST_QUERIES),
    );
    return rows.map((r) => r.term);
  }

  async report(ctx: TenantContextOf, days: number): Promise<SearchReport> {
    return this.tenantDb.run(ctx, async (tx) => {
      const top = (column: typeof searchTerm.searches | typeof searchTerm.zeroResults) =>
        tx
          .select({
            term: searchTerm.term,
            searches: sql<number>`sum(${column})::int`,
            lastSearched: sql<string>`to_char(max(${searchTerm.day})
              filter (where ${column} > 0), 'YYYY-MM-DD')`,
          })
          .from(searchTerm)
          .where(sql`${searchTerm.day} > current_date - ${days}::int`)
          .groupBy(searchTerm.term)
          .having(sql`sum(${column}) > 0`)
          .orderBy(desc(sql`sum(${column})`), asc(searchTerm.term))
          .limit(REPORT_LIMIT);
      return {
        popular: await top(searchTerm.searches),
        zeroResults: await top(searchTerm.zeroResults),
      };
    });
  }
}

const synonymRows = (tx: TenantTx) =>
  tx
    .select({ id: searchSynonym.id, terms: searchSynonym.terms })
    .from(searchSynonym)
    .orderBy(asc(searchSynonym.createdAt), asc(searchSynonym.id));

const audit = (
  tx: TenantTx,
  ctx: TenantContextOf,
  action: string,
  entityId: string,
  data: Record<string, unknown>,
) =>
  tx.insert(auditLog).values({
    tenantId: ctx.tenantId,
    actorUserId: ctx.userId,
    action,
    entityType: 'search_synonym',
    entityId,
    data,
  });
