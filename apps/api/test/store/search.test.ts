/**
 * Storefront search: relevance, full-text, typos, synonyms, suggestions, popular and
 * zero-result searches, permissions and isolation between two stores.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { searchConcepts, swapped } from '../../src/modules/catalog/search-match.js';
import { recordableTerm } from '../../src/modules/search/terms.js';
import { AuthTestEnv, type Actor } from '../support/auth.js';
import { api, createTeam, must, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
const hostA = 'search-a.test.example';
const hostB = 'search-b.test.example';
let a: Team;
let b: Team;

const get = async (path: string, host = hostA) =>
  must(await env.call('GET', `/api/v1/store${path}`, { host, origin: null }), 200).body as {
    total: number;
    closeMatches: boolean;
    data: { title: string }[];
    page: { nextCursor: string | null };
    queries: string[];
    products: { title: string }[];
    categories: { name: string }[];
  };
const found = async (q: string, extra = '') =>
  (await get(`/search?q=${encodeURIComponent(q)}${extra}`)).data.map((p) => p.title);
const admin = (actor: Actor, method: string, path: string, body?: unknown) =>
  api(env, actor, method, `/search${path}`, body);

async function make(team: Team, body: Record<string, unknown>) {
  const p = must(await api(env, team.owner, 'POST', '/products', simpleProduct(body)), 201)
    .body as {
    id: string;
  };
  must(await api(env, team.owner, 'POST', `/products/${p.id}/publish`), 200);
}

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'srca');
  b = await createTeam(env, 'srcb');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, hostA, b.owner.businessId, hostB],
  );
  await make(a, { title: 'Pashmina Shawl', description: 'Warm in winter.' });
  await make(a, { title: 'Wool Jacket', description: 'Goes well with a shawl.' });
  await make(a, { title: 'Cotton Kurta', brand: 'Everest', description: 'Light for summers.' });
  await make(a, { title: 'Steel Bottle' });
  await make(b, { title: 'Other Store Shawl' });
});

afterAll(async () => {
  await env.stop();
});

describe('the pieces', () => {
  it('turns a synonym phrase into one thing with alternatives', () => {
    const groups = [['t shirt', 'tee']];
    expect(searchConcepts('Red T  Shirt', groups)).toEqual([['t shirt', 'tee'], ['red']]);
    expect(searchConcepts('teeth', groups)).toEqual([['teeth']]);
    expect(swapped('shwal')).toContain('shawl');
  });

  it('counts nothing that could name a person', () => {
    expect(recordableTerm('  Wool  SHAWL ')).toBe('wool shawl');
    expect(recordableTerm('ram@example.com')).toBeNull();
    expect(recordableTerm('98 4123 4567')).toBeNull();
    expect(recordableTerm('९८४१२३४५६७')).toBeNull();
    expect(recordableTerm('x')).toBeNull();
  });
});

describe('matching', () => {
  it('puts a title match before a mention in the description', async () => {
    expect(await found('shawl')).toEqual(['Pashmina Shawl', 'Wool Jacket']);
    expect(await found('shawl', '&sort=title')).toEqual(['Pashmina Shawl', 'Wool Jacket']);
    expect(await found('shawl', '&sort=-title')).toEqual(['Wool Jacket', 'Pashmina Shawl']);
  });

  it('pages through the best matches without repeats', async () => {
    const first = await get('/search?q=shawl&limit=1');
    expect(first.total).toBe(2);
    const next = await get(`/search?q=shawl&limit=1&cursor=${first.page.nextCursor}`);
    expect([...first.data, ...next.data].map((p) => p.title)).toEqual([
      'Pashmina Shawl',
      'Wool Jacket',
    ]);
    expect(next.page.nextCursor).toBeNull();
  });

  it('finds words of the description in another form', async () => {
    expect(await found('summer')).toEqual(['Cotton Kurta']);
    expect(await found('shawls')).toEqual(['Pashmina Shawl', 'Wool Jacket']);
  });

  it('keeps reading a price out of the words', async () => {
    expect(await found('shawl under Rs 1')).toEqual([]);
    expect((await get('/search?q=under%20Rs%201000000')).total).toBe(4);
  });

  it('forgives typos, only when nothing matches as typed', async () => {
    for (const typo of ['pashmna', 'jakcet', 'botle', 'evrest']) {
      const page = await get(`/search?q=${typo}`);
      expect(page.closeMatches, typo).toBe(true);
      expect(page.total, typo).toBe(1);
    }
    expect((await get('/search?q=shawl')).closeMatches).toBe(false);
    const none = await get('/search?q=xylophone');
    expect(none).toMatchObject({ total: 0, closeMatches: false });
  });

  it("applies the merchant's synonyms to their own store", async () => {
    expect(await found('flask')).toEqual([]);
    const made = must(
      await admin(a.manager, 'POST', '/synonyms', { terms: ['  Flask', 'bottle'] }),
      201,
    ).body as { id: string; terms: string[] };
    expect(made.terms).toEqual(['flask', 'bottle']);
    expect(await found('flask')).toEqual(['Steel Bottle']);
    expect((await get('/search?q=flask', hostB)).total).toBe(0);
    must(await admin(b.owner, 'DELETE', `/synonyms/${made.id}`), 404);
    must(await admin(a.owner, 'DELETE', `/synonyms/${made.id}`), 204);
    expect(await found('flask')).toEqual([]);
  });

  it('refuses a group of one word and roles without the permission', async () => {
    must(await admin(a.owner, 'POST', '/synonyms', { terms: ['tee', 'TEE'] }), 422);
    must(await admin(a.staff, 'POST', '/synonyms', { terms: ['aa', 'bb'] }), 403);
    must(await admin(a.staff, 'GET', '/synonyms'), 403);
    must(await admin(a.staff, 'GET', '/report'), 403);
  });
});

describe('suggestions and what was searched', () => {
  it('suggests products while typing', async () => {
    const s = await get('/search/suggest?q=pash');
    expect(s.products.map((p) => p.title)).toEqual(['Pashmina Shawl']);
    expect((await get('/search/suggest?q=p')).products).toEqual([]);
  });

  it('counts searches without anything about who made them', async () => {
    await env.sql('delete from app.search_term', []);
    for (let i = 0; i < 3; i += 1) await get('/search?q=Kurta');
    await get('/search?q=umbrella');
    await get('/search?q=umbrella');
    await get('/search?q=me%40example.com');
    // Neither a filtered search nor a suggestion is counted.
    await get('/search?q=jacket&inStock=true');
    await get('/search/suggest?q=jacket');

    const report = must(await admin(a.manager, 'GET', '/report'), 200).body as {
      popular: { term: string; searches: number }[];
      zeroResults: { term: string; searches: number }[];
    };
    expect(report.popular.map((t) => [t.term, t.searches])).toEqual([
      ['kurta', 3],
      ['umbrella', 2],
    ]);
    expect(report.zeroResults.map((t) => [t.term, t.searches])).toEqual([['umbrella', 2]]);
    expect(must(await admin(b.owner, 'GET', '/report'), 200).body).toEqual({
      popular: [],
      zeroResults: [],
    });

    // Popular only once made often enough, and only if it finds something.
    expect((await get('/search/suggest')).queries).toEqual(['kurta']);
    expect((await get('/search/suggest?q=ku')).queries).toEqual(['kurta']);
    expect((await get('/search/suggest', hostB)).queries).toEqual([]);
  });
});
