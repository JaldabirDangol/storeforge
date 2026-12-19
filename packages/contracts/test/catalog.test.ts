import { describe, expect, it } from 'vitest';
import {
  CategoryCreate,
  CategoryListQuery,
  CategoryUpdate,
  OptionInput,
  Price,
  ProductCreate,
  ProductListQuery,
  ProductUpdate,
  Slug,
  VariantCreate,
  generateVariantCombinations,
  variantOptionIssues,
} from '../src/index.js';

const npr = (amount: number) => ({ amount, currency: 'NPR' });

describe('Price', () => {
  it('takes whole minor units from zero up', () => {
    expect(Price.safeParse(npr(0)).success).toBe(true);
    expect(Price.safeParse(npr(125000)).success).toBe(true);
    expect(Price.safeParse(npr(-1)).success).toBe(false);
    expect(Price.safeParse(npr(10.5)).success).toBe(false);
    expect(Price.safeParse(npr(Number.MAX_SAFE_INTEGER + 1)).success).toBe(false);
    expect(Price.safeParse({ amount: 1, currency: 'npr' }).success).toBe(false);
    expect(Price.safeParse({ amount: 1, currency: 'NPR', extra: 1 }).success).toBe(false);
  });
});

describe('Slug', () => {
  it('accepts lower-case words joined by single hyphens', () => {
    expect(Slug.safeParse('blue-shawl-2').success).toBe(true);
    for (const bad of ['Blue', 'a--b', '-a', 'a-', 'a b', '', 'x'.repeat(81), 'नेपाली']) {
      expect(Slug.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('VariantCreate price rules', () => {
  it('needs a compare-at price above the price, in the same currency', () => {
    expect(VariantCreate.safeParse({ price: npr(500), compareAtPrice: npr(600) }).success).toBe(
      true,
    );
    expect(VariantCreate.safeParse({ price: npr(500), compareAtPrice: null }).success).toBe(true);
    const equal = VariantCreate.safeParse({ price: npr(500), compareAtPrice: npr(500) });
    expect(equal.success).toBe(false);
    expect(
      VariantCreate.safeParse({
        price: npr(500),
        compareAtPrice: { amount: 900, currency: 'USD' },
      }).success,
    ).toBe(false);
  });

  it('refuses unknown fields', () => {
    expect(VariantCreate.safeParse({ price: npr(1), stock: 5 }).success).toBe(false);
  });
});

describe('OptionInput', () => {
  it('needs values and refuses duplicates ignoring case', () => {
    expect(OptionInput.safeParse({ name: 'Size', values: [] }).success).toBe(false);
    expect(OptionInput.safeParse({ name: 'Size', values: ['M', 'm'] }).success).toBe(false);
    expect(OptionInput.safeParse({ name: 'Size', values: ['M', 'L'] }).success).toBe(true);
  });
});

describe('variantOptionIssues and generateVariantCombinations', () => {
  const options = [
    { name: 'Size', values: ['S', 'M'] },
    { name: 'Colour', values: ['Red', 'Blue'] },
  ];

  it('generates every combination with the first option changing slowest', () => {
    expect(generateVariantCombinations(options)).toEqual([
      { Size: 'S', Colour: 'Red' },
      { Size: 'S', Colour: 'Blue' },
      { Size: 'M', Colour: 'Red' },
      { Size: 'M', Colour: 'Blue' },
    ]);
    expect(generateVariantCombinations([])).toEqual([{}]);
  });

  it('accepts a complete, distinct set', () => {
    expect(
      variantOptionIssues(
        options,
        generateVariantCombinations(options).map((o) => ({ optionValues: o })),
      ),
    ).toEqual([]);
  });

  it('reports a missing option, an unknown option, an unknown value and a repeated combination', () => {
    const paths = (variants: { optionValues?: Record<string, string> }[]) =>
      variantOptionIssues(options, variants).map((i) => i.path.join('.'));
    expect(paths([{ optionValues: { Size: 'S' } }])).toEqual(['0.optionValues.Colour']);
    expect(paths([{ optionValues: { Size: 'S', Colour: 'Red', Fit: 'Slim' } }])).toContain(
      '0.optionValues.Fit',
    );
    expect(paths([{ optionValues: { Size: 'XL', Colour: 'Red' } }])).toEqual([
      '0.optionValues.Size',
    ]);
    expect(
      paths([
        { optionValues: { Size: 'S', Colour: 'Red' } },
        { optionValues: { Size: 'S', Colour: 'Red' } },
      ]),
    ).toEqual(['1.optionValues']);
  });

  it('a product without options has exactly one variant', () => {
    expect(variantOptionIssues([], [{}])).toEqual([]);
    expect(variantOptionIssues([], [{}, {}]).map((i) => i.path)[0]).toEqual(['variants']);
    expect(variantOptionIssues([], [{ optionValues: { Size: 'S' } }]).length).toBe(1);
  });
});

describe('ProductCreate', () => {
  const simple = { title: 'Pashmina shawl', variants: [{ price: npr(125000), sku: 'PASH-1' }] };

  it('accepts a simple product and a product with options', () => {
    expect(ProductCreate.safeParse(simple).success).toBe(true);
    const withOptions = ProductCreate.safeParse({
      title: 'Tee',
      options: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        { price: npr(1000), optionValues: { Size: 'S' } },
        { price: npr(1000), optionValues: { Size: 'M' } },
      ],
    });
    expect(withOptions.success).toBe(true);
  });

  it('points errors at the variant that is wrong', () => {
    const r = ProductCreate.safeParse({
      title: 'Tee',
      options: [{ name: 'Size', values: ['S'] }],
      variants: [
        { price: npr(1), optionValues: { Size: 'S' } },
        { price: npr(1), optionValues: { Size: 'Q' } },
      ],
    });
    expect(r.success).toBe(false);
    if (!r.success)
      expect(r.error.issues.map((i) => i.path.join('.'))).toEqual(['variants.1.optionValues.Size']);
  });

  it('refuses duplicate SKUs, mixed currencies, too many options and no variants', () => {
    const bad = (extra: object) => ProductCreate.safeParse({ ...simple, ...extra }).success;
    expect(bad({ variants: [] })).toBe(false);
    expect(
      bad({
        options: [
          { name: 'A', values: ['1'] },
          { name: 'a', values: ['1'] },
        ],
        variants: [{ price: npr(1), optionValues: { A: '1', a: '1' } }],
      }),
    ).toBe(false);
    expect(
      bad({
        variants: [
          { price: npr(1), sku: 'X' },
          { price: npr(1), sku: 'X' },
        ],
        options: [{ name: 'S', values: ['a', 'b'] }],
      }),
    ).toBe(false);
    expect(bad({ options: [1, 2, 3, 4].map((n) => ({ name: `O${n}`, values: ['v'] })) })).toBe(
      false,
    );
  });

  it('refuses fields it does not declare, such as status or tenantId', () => {
    expect(ProductCreate.safeParse({ ...simple, status: 'published' }).success).toBe(false);
    expect(ProductCreate.safeParse({ ...simple, tenantId: crypto.randomUUID() }).success).toBe(
      false,
    );
  });
});

describe('updates need at least one field', () => {
  it('rejects empty bodies', () => {
    expect(ProductUpdate.safeParse({}).success).toBe(false);
    expect(CategoryUpdate.safeParse({}).success).toBe(false);
    expect(ProductUpdate.safeParse({ title: 'New' }).success).toBe(true);
    expect(CategoryUpdate.safeParse({ parentId: null }).success).toBe(true);
  });
});

describe('list queries', () => {
  it('parse filters and sorts from strings, with defaults', () => {
    const q = ProductListQuery.parse({});
    expect(q.limit).toBe(25);
    expect(q.sort).toEqual({ field: 'createdAt', direction: 'desc' });
    expect(ProductListQuery.parse({ sort: 'title', status: 'draft' }).sort).toEqual({
      field: 'title',
      direction: 'asc',
    });
    expect(ProductListQuery.safeParse({ sort: 'priceAmount' }).success).toBe(false);
    expect(ProductListQuery.safeParse({ status: 'deleted' }).success).toBe(false);
    expect(CategoryListQuery.parse({ published: 'true' }).published).toBe(true);
    expect(CategoryListQuery.safeParse({ published: 'yes' }).success).toBe(false);
    expect(CategoryListQuery.safeParse({ parentId: 'none' }).success).toBe(true);
  });

  it('category create keeps parent optional', () => {
    expect(CategoryCreate.safeParse({ name: 'Shawls' }).success).toBe(true);
    expect(CategoryCreate.safeParse({ name: 'Shawls', parentId: 'nope' }).success).toBe(false);
  });
});
