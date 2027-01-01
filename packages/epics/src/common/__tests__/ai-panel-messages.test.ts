import { describe, expect, it, vi } from 'vitest';

import { getAiPanelMessagesSync } from '@hypha-platform/i18n/ai-panel-messages';
import { routing } from '@hypha-platform/i18n/routing';

/** Not a locale the app has, and not a prefix of one. */
const UNKNOWN_LOCALE = 'zz-unknown-locale';

describe('getAiPanelMessagesSync', () => {
  it.each(routing.locales)(
    'gives the AiPanel namespace of the full %s catalog',
    async (locale) => {
      const { getLocaleMessagesSync } = await import(
        '@hypha-platform/i18n/messages'
      );

      expect(getAiPanelMessagesSync(locale)).toEqual(
        getLocaleMessagesSync(locale).messages.AiPanel,
      );
    },
  );

  it('reads English for a locale the app does not have', () => {
    expect(getAiPanelMessagesSync(UNKNOWN_LOCALE)).toEqual(
      getAiPanelMessagesSync('en'),
    );
    expect(getAiPanelMessagesSync(null)).toEqual(getAiPanelMessagesSync('en'));
  });
});

describe('browser helpers that read AiPanel messages', () => {
  it('work without loading the full catalog of every locale', async () => {
    vi.resetModules();
    // The full catalogs are about 3 MB of script. A browser module that
    // imports them puts all of it on the first load of every page.
    vi.doMock('@hypha-platform/i18n/messages', () => {
      throw new Error('the full message catalogs were loaded');
    });
    try {
      const picker = await import('../onboarding-picker-message-i18n');
      const mockData = await import('../ai-panel/mock-data');

      expect(picker.getOnboardingSetupJourneySubmitLabels('pt')).toEqual({
        singleSpace: 'Espaço único',
        ecosystem: 'Ecossistema completo (vários espaços)',
      });
      expect(
        picker.matchOnboardingSetupJourneyUserMessage('Single space'),
      ).toBe('single_space');
      expect(mockData.getMockSuggestions('en').length).toBe(6);
    } finally {
      vi.doUnmock('@hypha-platform/i18n/messages');
      vi.resetModules();
    }
  });
});
