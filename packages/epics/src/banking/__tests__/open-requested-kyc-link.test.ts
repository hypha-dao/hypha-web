import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openRequestedKycLink } from '../open-requested-kyc-link';

type FakeWindow = {
  opener: unknown;
  location: { href: string };
  close: () => void;
};

describe('openRequestedKycLink', () => {
  let popup: FakeWindow;
  let open: ReturnType<typeof vi.fn<unknown[], FakeWindow | null>>;
  let assign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    popup = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
    open = vi.fn<unknown[], FakeWindow | null>(() => popup);
    assign = vi.fn();
    vi.stubGlobal('window', { open, location: { assign } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the tab synchronously, then navigates it to the url as returned', async () => {
    let resolve!: (url: string) => void;
    const request = vi.fn(() => new Promise<string>((r) => (resolve = r)));

    const pending = openRequestedKycLink(request);
    expect(open).toHaveBeenCalledTimes(1);
    expect(popup.location.href).toBe('about:blank');

    const url = 'https://bridge.example/hosted/link/Ab_1?x=%2F';
    resolve(url);
    await expect(pending).resolves.toBe('opened');
    expect(popup.location.href).toBe(url);
    expect(popup.opener).toBeNull();
  });

  it('closes the tab on error and rethrows', async () => {
    await expect(
      openRequestedKycLink(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(popup.close).toHaveBeenCalled();
  });

  it('closes the tab for an empty url (nothing outstanding)', async () => {
    await expect(openRequestedKycLink(async () => '')).resolves.toBe(
      'nothing_outstanding',
    );
    expect(popup.close).toHaveBeenCalled();
    expect(popup.location.href).toBe('about:blank');
  });

  it('navigates the current tab when the popup was blocked', async () => {
    open.mockReturnValueOnce(null);
    await expect(
      openRequestedKycLink(async () => 'https://bridge.example/x'),
    ).resolves.toBe('opened_in_same_tab');
    expect(open).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('https://bridge.example/x');
  });
});
