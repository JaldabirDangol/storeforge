import { describe, expect, it } from 'vitest';
import { appearanceProps, BODY_TEXT, hexContrast, isColor, textOn } from './appearance';

describe('shop appearance', () => {
  it('measures WCAG contrast', () => {
    expect(hexContrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(hexContrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(hexContrast(BODY_TEXT, '#f8f9fb')).toBeGreaterThan(4.5);
  });

  it('picks black or white text that passes on any background', () => {
    expect(textOn('#ffd400')).toBe('#000000');
    expect(textOn('#041534')).toBe('#ffffff');
    for (const color of ['#777777', '#ff0000', '#0000ff', '#00ff00']) {
      expect(hexContrast(textOn(color), color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('sets nothing for the standard look', () => {
    for (const appearance of [
      undefined,
      { layout: 'standard', sections: 'plain', pageColor: null, highlightColor: null } as const,
    ]) {
      const { style, ...attributes } = appearanceProps(appearance);
      expect(style).toEqual({});
      expect(Object.values(attributes).filter(Boolean)).toEqual([]);
    }
  });

  it('turns choices into attributes and variables', () => {
    expect(
      appearanceProps({
        layout: 'compact',
        sections: 'lined',
        pageColor: '#f4ede4',
        highlightColor: '#ffd400',
      }),
    ).toEqual({
      'data-layout': 'compact',
      'data-sections': 'lined',
      'data-page-color': true,
      'data-highlight': true,
      style: {
        '--store-page': '#f4ede4',
        '--store-highlight': '#ffd400',
        '--store-on-highlight': '#000000',
      },
    });
  });

  it('never passes an unchecked string to CSS', () => {
    expect(isColor('#fff;}body{display:none')).toBe(false);
    const props = appearanceProps({
      layout: 'standard',
      sections: 'plain',
      pageColor: 'url(//evil)',
      highlightColor: 'red',
    });
    expect(props.style).toEqual({});
  });
});
