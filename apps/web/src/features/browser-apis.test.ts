// @vitest-environment node
/**
 * The dashboard pages also render on the server, where there is no `window`. Building an API
 * client during render must not throw there (React error #419).
 */
import { describe, expect, it } from 'vitest';
import { browserCatalogApi } from './catalog/api';
import { browserCustomersApi } from './customers/api';
import { browserDiscountsApi } from './discounts/api';
import { browserInvoiceApi, browserOrdersApi } from './orders/api';
import { browserOverviewApi } from './overview/api';
import { browserTeamApi } from './team/api';

describe('browser API clients on the server', () => {
  it('can be built without a window', () => {
    expect(typeof window).toBe('undefined');
    for (const build of [
      browserCatalogApi,
      browserCustomersApi,
      browserDiscountsApi,
      browserInvoiceApi,
      browserOrdersApi,
      browserOverviewApi,
      browserTeamApi,
    ]) {
      expect(build).not.toThrow();
    }
  });
});
