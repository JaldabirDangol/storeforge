/**
 * Reads color tokens out of tokens.css text. Used by tests (the contrast
 * check) and tooling; apps should use the CSS variables directly.
 */
export type TokenSet = Record<string, string>;

export interface ParsedTokens {
  light: TokenSet;
  dark: TokenSet;
  /** The dark block repeated under prefers-color-scheme: dark. */
  systemDark: TokenSet;
}

function declarations(block: string): TokenSet {
  const out: TokenSet = {};
  const re = /--([\w-]+)\s*:\s*([^;]+);/g;
  for (const match of block.matchAll(re)) {
    const [, name, value] = match;
    if (name && value) out[name] = value.trim().replace(/\s+/g, ' ');
  }
  return out;
}

function blockAfter(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`Selector not found in tokens.css: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

export function parseTokens(css: string): ParsedTokens {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return {
    light: declarations(blockAfter(withoutComments, ':root {')),
    dark: declarations(blockAfter(withoutComments, "[data-theme='dark'] {")),
    systemDark: declarations(blockAfter(withoutComments, ":root:not([data-theme='light']) {")),
  };
}
