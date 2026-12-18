/**
 * Fills psql-style `:'name'` variables in a SQL file with quoted literals, the way
 * `psql -v name=value` does, so the same file runs through psql or through node-postgres.
 *
 * Like psql, it leaves comments, quoted strings, quoted identifiers and dollar-quoted bodies
 * alone. A variable that is referenced but not given is an error.
 */
export function fillPsqlVariables(sqlText: string, vars: Readonly<Record<string, string>>): string {
  let out = '';
  let i = 0;
  const n = sqlText.length;

  while (i < n) {
    const ch = sqlText[i]!;
    const next = sqlText[i + 1];

    // -- line comment
    if (ch === '-' && next === '-') {
      const end = sqlText.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += sqlText.slice(i, stop);
      i = stop;
      continue;
    }
    // /* block comment */
    if (ch === '/' && next === '*') {
      const end = sqlText.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += sqlText.slice(i, stop);
      i = stop;
      continue;
    }
    // 'string' or "identifier" ('' and "" escape themselves, so the scan just continues)
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (sqlText[j] === ch) {
          if (sqlText[j + 1] === ch) {
            j += 2;
            continue;
          }
          break;
        }
        j += 1;
      }
      out += sqlText.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // $tag$ ... $tag$
    if (ch === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sqlText.slice(i));
      if (m) {
        const tag = m[0];
        const end = sqlText.indexOf(tag, i + tag.length);
        const stop = end === -1 ? n : end + tag.length;
        out += sqlText.slice(i, stop);
        i = stop;
        continue;
      }
    }
    // :'name'
    if (ch === ':' && next === "'") {
      const m = /^:'([A-Za-z_][A-Za-z0-9_]*)'/.exec(sqlText.slice(i));
      if (m) {
        const name = m[1]!;
        const value = vars[name];
        if (value === undefined) {
          throw new Error(`SQL variable :'${name}' was not given`);
        }
        out += quoteLiteral(value);
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** A standard-conforming SQL string literal. */
export function quoteLiteral(value: string): string {
  if (value.includes('\0')) {
    throw new Error('SQL literal must not contain NUL');
  }
  return `'${value.replace(/'/g, "''")}'`;
}
