import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { ActivityBatch, ActivityEvent } from '@storeforge/contracts';
import {
  createTenantDb,
  shopperEvent,
  shopperProfile,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { eq, or } from 'drizzle-orm';
import type { Request } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { CatalogService } from '../catalog/index.js';
import { ShopperSessions, ShopperSignInHooks, type VerifiedShopper } from '../customers/index.js';
import { linesOfOrder } from '../orders/index.js';
import {
  isSameView,
  learn,
  merge,
  noInterests,
  wordsOf,
  type Activity,
  type Interests,
} from './interests.js';
import { StoreIndexes, type StoreIndex } from './store-index.js';

/** Host-only and out of reach of scripts, like the cart's. Its SHA-256 is stored, never itself. */
export const PROFILE_COOKIE = '__Host-store_visitor';
/** Present with the value `off` when the shopper turned personal suggestions off. */
export const ACTIVITY_COOKIE = '__Host-store_activity';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Who a request's activity belongs to. */
export interface Visitor {
  customerId: string | null;
  tokenHash: string | null;
  /** Set when nothing may be kept or used: by the shopper's choice, or their browser's setting. */
  off: 'shopper' | 'browser' | null;
}

export interface Profile {
  id: string;
  version: number;
  interests: Interests;
}

export const NOBODY: Visitor = { customerId: null, tokenHash: null, off: null };

function cookieOf(req: Pick<Request, 'headers'>, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/**
 * Keeps what shoppers do, and the interests worked out from it. Guests are known by a random
 * cookie; signing in hands the guest's profile to the account.
 */
@Injectable()
export class ActivityService implements OnModuleInit {
  private readonly tenantDb: TenantDb;
  private readonly logger = new Logger('Activity');

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly indexes: StoreIndexes,
    private readonly sessions: ShopperSessions,
    private readonly signIns: ShopperSignInHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  onModuleInit(): void {
    this.signIns.register(async (tx, shopper) => {
      try {
        // A savepoint: whatever goes wrong here must not stop the shopper from signing in.
        await tx.transaction((inner) => this.adopt(inner, shopper));
      } catch (err) {
        this.failed('guest activity was not merged at sign-in', shopper.tenantId, err);
      }
    });
  }

  async visitorOf(tenantId: string, req: Pick<Request, 'headers'>): Promise<Visitor> {
    if (req.headers['sec-gpc'] === '1' || req.headers.dnt === '1') {
      return { ...NOBODY, off: 'browser' };
    }
    if (cookieOf(req, ACTIVITY_COOKIE) === 'off') return { ...NOBODY, off: 'shopper' };
    const token = cookieOf(req, PROFILE_COOKIE);
    const shopper = await this.sessions.identify(tenantId, req);
    return {
      customerId: shopper?.customerId ?? null,
      tokenHash: token && TOKEN_RE.test(token) ? hashOf(token) : null,
      off: null,
    };
  }

  async profileOf(tenantId: string, visitor: Visitor): Promise<Profile | null> {
    if (visitor.off) return null;
    return this.tenantDb.run({ tenantId }, (tx) => this.find(tx, visitor, false));
  }

  /**
   * Stores new events and updates the profile, all or nothing. Events already stored are skipped,
   * so a batch can be sent again. Returns the token for the cookie of a profile made here.
   */
  async record(tenantId: string, visitor: Visitor, batch: ActivityBatch): Promise<string | null> {
    if (visitor.off) return null;
    const index = await this.indexes.of(tenantId);
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const { profile, token } = await this.findOrCreate(tx, tenantId, visitor);
      const variants = batch.events.flatMap((e) => ('variantId' in e ? [e.variantId] : []));
      const options = await this.catalog.variantOptions(tx, variants);
      const now = Date.now();
      const seen = new Set<string>();
      const known = batch.events.flatMap((event) => {
        const found = understand(event, index, options);
        if (!found) return [];
        const { activity } = found;
        if (activity.type === 'product_view') {
          const { id } = activity.product;
          if (seen.has(id) || isSameView(profile.interests, id, now)) return [];
          seen.add(id);
        }
        return [{ id: event.id, ...found }];
      });
      await this.keep(tx, tenantId, profile, known, batch.sessionId, now);
      return token;
    });
  }

  /**
   * An order was placed. Never throws and is not waited for: checkout must not depend on it. The
   * lines are read from the order, so a browser cannot claim a purchase.
   */
  async purchased(tenantId: string, req: Pick<Request, 'headers'>, orderId: string): Promise<void> {
    try {
      const visitor = await this.visitorOf(tenantId, req);
      if (visitor.off || (!visitor.customerId && !visitor.tokenHash)) return;
      const index = await this.indexes.of(tenantId);
      await this.tenantDb.run({ tenantId }, async (tx) => {
        const profile = visitor.customerId
          ? (await this.findOrCreate(tx, tenantId, visitor)).profile
          : await this.find(tx, visitor, true);
        if (!profile) return;
        const lines = await linesOfOrder(tx, orderId);
        const options = await this.catalog.variantOptions(
          tx,
          lines.map((l) => l.variantId),
        );
        const known = lines.flatMap(({ id, variantId }) => {
          const product = index.byVariant.get(variantId);
          if (!product) return [];
          const chosen = lowered(options.get(variantId));
          return [
            {
              id,
              row: { productId: product.id },
              activity: { type: 'purchase', product, options: chosen } as const,
            },
          ];
        });
        await this.keep(tx, tenantId, profile, known, null, Date.now());
      });
    } catch (err) {
      this.failed('a purchase was not added to the activity', tenantId, err);
    }
  }

  /** Forgets everything kept about this shopper. */
  async forget(tenantId: string, { customerId, tokenHash }: Visitor): Promise<void> {
    const mine = [
      customerId ? eq(shopperProfile.customerId, customerId) : undefined,
      tokenHash ? eq(shopperProfile.tokenHash, tokenHash) : undefined,
    ].filter((c) => c !== undefined);
    if (mine.length === 0) return;
    // Their events go with them.
    await this.tenantDb.run({ tenantId }, (tx) => tx.delete(shopperProfile).where(or(...mine)));
  }

  // ---- internals -----------------------------------------------------------------------------

  private async keep(
    tx: TenantTx,
    tenantId: string,
    profile: Profile,
    events: readonly { id: string; row: EventRow; activity: Activity }[],
    sessionId: string | null,
    now: number,
  ): Promise<void> {
    if (events.length === 0) return;
    const stored = await tx
      .insert(shopperEvent)
      .values(
        events.map(({ id, row, activity }) => ({
          ...row,
          tenantId,
          id,
          profileId: profile.id,
          sessionId,
          type: activity.type,
          createdAt: new Date(now),
        })),
      )
      .onConflictDoNothing()
      .returning({ id: shopperEvent.id });
    const fresh = new Set(stored.map((s) => s.id));
    const activities = events.filter((e) => fresh.has(e.id)).map((e) => e.activity);
    if (activities.length === 0) return;
    // Being shown something changes no interest, so what is cached stays good.
    const changed = activities.some((a) => a.type !== 'recommendation_view');
    await tx
      .update(shopperProfile)
      .set({
        interests: learn(profile.interests, activities, now),
        version: profile.version + (changed ? 1 : 0),
        lastSeenAt: new Date(now),
      })
      .where(eq(shopperProfile.id, profile.id));
  }

  /** A signed-in shopper has one profile on every device; the browser's cookie is not looked at. */
  private async find(
    tx: TenantTx,
    { customerId, tokenHash }: Pick<Visitor, 'customerId' | 'tokenHash'>,
    lock: boolean,
  ): Promise<Profile | null> {
    const mine = customerId
      ? eq(shopperProfile.customerId, customerId)
      : tokenHash
        ? eq(shopperProfile.tokenHash, tokenHash)
        : null;
    if (!mine) return null;
    const query = tx
      .select({
        id: shopperProfile.id,
        version: shopperProfile.version,
        interests: shopperProfile.interests,
      })
      .from(shopperProfile)
      .where(mine);
    const [row] = await (lock ? query.for('update') : query);
    return row ? { ...row, interests: row.interests as Interests } : null;
  }

  private async findOrCreate(
    tx: TenantTx,
    tenantId: string,
    visitor: Visitor,
  ): Promise<{ profile: Profile; token: string | null }> {
    const found = await this.find(tx, visitor, true);
    if (found) return { profile: found, token: null };
    const { customerId } = visitor;
    // Never the token that was sent: a planted cookie must not become a real profile.
    const token = customerId ? null : randomBytes(32).toString('base64url');
    const tokenHash = token && hashOf(token);
    await tx
      .insert(shopperProfile)
      .values({
        tenantId,
        id: uuidv7(),
        customerId,
        tokenHash,
        interests: noInterests(Date.now()),
      })
      // Two tabs of one account may both get here.
      .onConflictDoNothing();
    const profile = await this.find(tx, { customerId, tokenHash }, true);
    return { profile: profile!, token };
  }

  /** The guest's profile becomes the account's, or is added to the one it has. */
  private async adopt(tx: TenantTx, shopper: VerifiedShopper): Promise<void> {
    const token = shopper.cookie(PROFILE_COOKIE);
    if (!token || !TOKEN_RE.test(token)) return;
    const { customerId } = shopper;
    const guest = await this.find(tx, { customerId: null, tokenHash: hashOf(token) }, true);
    if (!guest) return;
    const account = await this.find(tx, { customerId, tokenHash: null }, true);
    if (!account) {
      await tx
        .update(shopperProfile)
        .set({ customerId, tokenHash: null, version: guest.version + 1 })
        .where(eq(shopperProfile.id, guest.id));
      return;
    }
    await tx
      .update(shopperEvent)
      .set({ profileId: account.id })
      .where(eq(shopperEvent.profileId, guest.id));
    await tx.delete(shopperProfile).where(eq(shopperProfile.id, guest.id));
    await tx
      .update(shopperProfile)
      .set({
        interests: merge(account.interests, guest.interests, Date.now()),
        version: account.version + 1,
        lastSeenAt: new Date(),
      })
      .where(eq(shopperProfile.id, account.id));
  }

  private failed(msg: string, tenantId: string, err: unknown): void {
    // The name only: a database error's text can hold the values of the query.
    this.logger.warn({ msg, tenantId, error: err instanceof Error ? err.name : 'unknown' });
  }
}

interface EventRow {
  productId?: string;
  categoryId?: string;
  terms?: string[];
  placement?: string;
  strategy?: string;
  shown?: string[];
}

const lowered = (options: readonly string[] | undefined) =>
  (options ?? []).map((o) => o.toLowerCase());

/** An event with its product, category or words found in this store; undefined when there are none. */
function understand(
  event: ActivityEvent,
  index: StoreIndex,
  options: ReadonlyMap<string, readonly string[]>,
): { row: EventRow; activity: Activity } | undefined {
  switch (event.type) {
    case 'search': {
      const words = wordsOf(event.term);
      if (words.length === 0) return undefined;
      return { row: { terms: words }, activity: { type: 'search', words } };
    }
    case 'category_view': {
      const categoryId = index.categoryBySlug.get(event.category);
      if (!categoryId) return undefined;
      return { row: { categoryId }, activity: { type: 'category_view', categoryId } };
    }
    case 'filter': {
      const brands = event.brands.map((b) => b.toLowerCase()).filter((b) => index.byBrand.has(b));
      const chosen = lowered(event.options);
      if (brands.length + chosen.length === 0) return undefined;
      return {
        row: { terms: [...brands, ...chosen] },
        activity: { type: 'filter', brands, options: chosen },
      };
    }
    case 'recommendation_view': {
      const shown = event.products.flatMap((slug) => index.bySlug.get(slug)?.id ?? []);
      if (shown.length === 0) return undefined;
      return {
        row: { placement: event.placement, strategy: event.strategy, shown },
        activity: { type: 'recommendation_view', productIds: shown },
      };
    }
    case 'variant_select':
    case 'cart_add':
    case 'cart_remove': {
      const product = index.byVariant.get(event.variantId);
      if (!product) return undefined;
      return {
        row: { productId: product.id },
        activity: { type: event.type, product, options: lowered(options.get(event.variantId)) },
      };
    }
    default: {
      const product = index.bySlug.get(event.product);
      if (!product) return undefined;
      const from =
        event.type === 'recommendation_click'
          ? { placement: event.placement, strategy: event.strategy }
          : {};
      return { row: { productId: product.id, ...from }, activity: { type: event.type, product } };
    }
  }
}
