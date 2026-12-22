import { autoPostFormHtml, escapeHtmlAttribute, httpsUrl } from './form-html';

describe('autoPostFormHtml', () => {
  it('escapes every field name and value for an HTML attribute', () => {
    const html = autoPostFormHtml('https://rc-epay.esewa.com.np/api/epay/main/v2/form', {
      amount: '2550',
      'bad"name><script>': `"><script>alert('x')</script>&`,
      signature: 'abc+/=',
    })!;
    expect(html).toContain('<input type="hidden" name="amount" value="2550">');
    expect(html).toContain(
      'name="bad&quot;name&gt;&lt;script&gt;" value="&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;"',
    );
    expect(html).not.toContain("<script>alert('x')</script>");
    // The only script is the page's own submit.
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).toContain(
      '<form id="pay" method="post" action="https://rc-epay.esewa.com.np/api/epay/main/v2/form">',
    );
  });

  it('refuses an action that is not https', () => {
    expect(autoPostFormHtml('http://esewa.com.np/pay', { a: '1' })).toBeNull();
    expect(autoPostFormHtml('javascript:alert(1)', { a: '1' })).toBeNull();
    expect(autoPostFormHtml('not a url', {})).toBeNull();
  });

  it('escapes a quote in the action URL too', () => {
    const html = autoPostFormHtml('https://pay.example.com/a?b="x"', {})!;
    expect(html).toContain('action="https://pay.example.com/a?b=%22x%22"');
  });
});

describe('escapeHtmlAttribute and httpsUrl', () => {
  it('escapes the characters that end or open markup', () => {
    expect(escapeHtmlAttribute(`&<>"'\``)).toBe('&amp;&lt;&gt;&quot;&#39;&#96;');
  });
  it('accepts only https URLs', () => {
    expect(httpsUrl('https://khalti.com/pay?pidx=1')).toBe('https://khalti.com/pay?pidx=1');
    expect(httpsUrl('http://khalti.com')).toBeNull();
    expect(httpsUrl('khalti://pay')).toBeNull();
  });
});
