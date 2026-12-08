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

  beforeEach(() => {
    popup = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
    open = vi.fn<unknown[], FakeWindow | null>(() => popup);
    vi.stubGlobal('window', { open });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the tab synchronously, before the request resolves', async () => {
    let resolve!: (url: string) => void;
    const request = vi.fn(() => new Promise<string>((r) => (resolve = r)));

    const pending = openRequestedKycLink(request);
    expect(open).toHaveBeenCalledTimes(1);
    expect(popup.location.href).toBe('about:blank');

    resolve('https://bridge.example/hosted/link/Ab_1?x=%2F');
    await expect(pending).resolves.toBe(
      'https://bridge.example/hosted/link/Ab_1?x=%2F',
    );
    expect(popup.location.href).toBe(
      'https://bridge.example/hosted/link/Ab_1?x=%2F',
    );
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

  it('closes the tab and returns empty for an empty url', async () => {
    await expect(openRequestedKycLink(async () => '')).resolves.toBe('');
    expect(popup.close).toHaveBeenCalled();
    expect(popup.location.href).toBe('about:blank');
  });

  it('falls back to window.open when the popup was blocked', async () => {
    open.mockReturnValueOnce(null);
    await openRequestedKycLink(async () => 'https://bridge.example/x');
    expect(open).toHaveBeenLastCalledWith(
      'https://bridge.example/x',
      '_blank',
      'noopener,noreferrer',
    );
  });
});
