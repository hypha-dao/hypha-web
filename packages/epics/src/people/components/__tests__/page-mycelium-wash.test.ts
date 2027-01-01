import { describe, expect, it } from 'vitest';

import { isTopLevelMyceliumPath } from '../page-mycelium-wash';

describe('isTopLevelMyceliumPath', () => {
  it('keeps the mycelium field on the Home feed only, not SEE ALL lists', () => {
    expect(isTopLevelMyceliumPath('/en/home')).toBe(true);
    expect(isTopLevelMyceliumPath('/en/home/')).toBe(true);
    expect(isTopLevelMyceliumPath('/pt/my-dashboard')).toBe(true);
    expect(isTopLevelMyceliumPath('/en/home/proposals')).toBe(false);
    expect(isTopLevelMyceliumPath('/en/home/calls')).toBe(false);
    expect(isTopLevelMyceliumPath('/en/home/signals')).toBe(false);
    expect(isTopLevelMyceliumPath('/en/messages')).toBe(false);
  });

  it('still paints mycelium on Space Overview', () => {
    expect(isTopLevelMyceliumPath('/en/dho/hypha/overview')).toBe(true);
    expect(isTopLevelMyceliumPath('/en/dho/hypha/agreements')).toBe(false);
  });
});
