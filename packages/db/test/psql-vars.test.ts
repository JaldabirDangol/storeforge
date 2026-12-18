import { describe, expect, it } from 'vitest';
import { fillPsqlVariables } from '../src/psql-vars.js';

describe('fillPsqlVariables', () => {
  it("replaces :'name' with a quoted literal", () => {
    expect(fillPsqlVariables("SELECT :'pw', x::text", { pw: "it's" })).toBe(
      "SELECT 'it''s', x::text",
    );
  });

  it('leaves comments, strings, identifiers and dollar-quoted bodies alone, like psql', () => {
    const text = [
      "-- run with -v pw=:'pw'",
      "/* :'pw' */ SELECT ':''pw''', \":'pw'\";",
      "DO $x$ BEGIN PERFORM :'pw'; END $x$;",
      "SELECT $$ :'pw' $$, :'pw';",
    ].join('\n');
    const out = fillPsqlVariables(text, { pw: 'secret' });
    expect(out.match(/'secret'/g)).toHaveLength(1);
    expect(out.endsWith("$$ :'pw' $$, 'secret';")).toBe(true);
  });

  it('fails when a variable is not given', () => {
    expect(() => fillPsqlVariables("SELECT :'missing'", {})).toThrow(/missing/);
  });
});
