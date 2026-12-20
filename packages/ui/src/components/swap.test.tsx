import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Swap } from './swap.js';

afterEach(cleanup);

describe('Swap', () => {
  it('animates a change of value, not the first one or an unchanged render', () => {
    const { rerender } = render(<Swap value={1}>one</Swap>);
    expect(screen.getByText('one').className).not.toContain('animate-enter');
    rerender(<Swap value={1}>one</Swap>);
    expect(screen.getByText('one').className).not.toContain('animate-enter');
    rerender(<Swap value={2}>two</Swap>);
    expect(screen.getByText('two').className).toContain('animate-enter');
  });
});
