import { describe, expect, it } from 'vitest';
import { changeByPercent } from '../../src/modules/bulk/bulk-variants.service.js';
import {
  CsvError,
  decimalAmount,
  guardCell,
  parseAmount,
  parseCsv,
  toCsv,
  unguardCell,
} from '../../src/platform/http/csv.js';

describe('CSV', () => {
  it.each([
    '=HYPERLINK("http://evil")',
    '+9779800000000',
    '-2+3',
    '@SUM(A1)',
    '\tx',
    '\rx',
    '＝1',
  ])('guards %j against formula injection and gives it back on import', (value) => {
    expect(guardCell(value)).toBe(`'${value}`);
    expect(unguardCell(guardCell(value))).toBe(value);
    expect(parseCsv(toCsv([[value]]))).toEqual([[`'${value}`]]);
  });

  it('leaves ordinary text and apostrophes alone', () => {
    for (const value of ['Sita', "'quoted'", 'a=b', '12']) {
      expect(guardCell(value)).toBe(value);
      expect(unguardCell(value)).toBe(value);
    }
  });

  it('writes and reads quotes, commas and line breaks', () => {
    const rows = [
      ['a,b', 'say "hi"', 'two\nlines', ''],
      ['1', '2', '3', '4'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(() => parseCsv('a\n"open')).toThrow(CsvError);
  });

  it('reads and writes amounts without floating point', () => {
    expect(parseAmount('1,250.5', 'NPR')).toBe(125050);
    expect(parseAmount('0.07', 'NPR')).toBe(7);
    for (const bad of ['-1', '1.234', 'abc', '']) expect(parseAmount(bad, 'NPR')).toBeNull();
    expect(decimalAmount(125050, 'NPR')).toBe('1250.50');
    expect(decimalAmount(7, 'NPR')).toBe('0.07');
  });

  it('rounds a percentage change half up', () => {
    expect(changeByPercent(1000, -1000)).toBe(900);
    expect(changeByPercent(5, 1000)).toBe(6); // 5.5
    expect(changeByPercent(999, -3333)).toBe(666); // 666.03
  });
});
