// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cn } from './cn.js';

describe('cn', () => {
  it('keeps a token font size and a token text color side by side', () => {
    expect(cn('text-md', 'text-text-primary')).toBe('text-md text-text-primary');
  });

  it('lets the later utility win a real conflict', () => {
    expect(cn('h-8 px-3', 'h-12')).toBe('px-3 h-12');
    expect(cn('text-sm', 'text-md')).toBe('text-md');
    expect(cn('bg-accent', undefined, 'bg-surface')).toBe('bg-surface');
    expect(cn('shadow-popover', 'shadow-dialog')).toBe('shadow-dialog');
  });
});
