import { z } from 'zod';

/** `/api/v1/admin/search`: the merchant's synonyms and what shoppers searched for. */

export const MAX_SYNONYM_GROUPS = 200;

const term = z
  .string()
  .transform((v) => v.toLowerCase().replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(2).max(40));

export const SynonymInput = z
  .strictObject({
    /** Words or short phrases that mean the same. */
    terms: z
      .array(term)
      .max(10)
      .transform((all) => [...new Set(all)])
      .pipe(z.array(z.string()).min(2, 'Enter at least two different words')),
  })
  .meta({ id: 'SynonymInput' });
export type SynonymInput = z.infer<typeof SynonymInput>;

export const Synonym = z
  .object({ id: z.uuid(), terms: z.array(z.string()) })
  .meta({ id: 'Synonym' });
export type Synonym = z.infer<typeof Synonym>;

export const SynonymList = z.object({ items: z.array(Synonym) }).meta({ id: 'SynonymList' });
export type SynonymList = z.infer<typeof SynonymList>;

export const SearchReportQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});
export type SearchReportQuery = z.infer<typeof SearchReportQuery>;

const reported = z.object({
  term: z.string(),
  searches: z.number().int(),
  lastSearched: z.iso.date(),
});

export const SearchReport = z
  .object({
    /** The most frequent searches, whatever they found. */
    popular: z.array(reported),
    /** Searches that found nothing, most frequent first; `searches` counts only those times. */
    zeroResults: z.array(reported),
  })
  .meta({ id: 'SearchReport' });
export type SearchReport = z.infer<typeof SearchReport>;
