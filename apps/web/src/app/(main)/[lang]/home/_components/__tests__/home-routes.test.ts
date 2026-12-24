import { describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ redirect: vi.fn() }));

vi.mock('next/navigation', () => ({ redirect: navigation.redirect }));

import QuestsPage from '../../quests/page';

describe('Home routes', () => {
  it('sends the old My quests address to My adventures', async () => {
    await QuestsPage({ params: Promise.resolve({ lang: 'pt' }) });
    expect(navigation.redirect).toHaveBeenCalledWith('/pt/home/adventures');
  });
});
