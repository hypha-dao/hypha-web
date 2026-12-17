import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger as matrixGlobalLogger } from 'matrix-js-sdk/lib/logger';
import { configureMatrixGlobalLogger } from '../matrix-client-logger';

describe('configureMatrixGlobalLogger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops info from the global logger and loggers created after it', () => {
    vi.stubEnv('NEXT_PUBLIC_MATRIX_SDK_VERBOSE', '');
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    configureMatrixGlobalLogger();

    matrixGlobalLogger.info(
      'Decrypted event $evt is not in room !room:example: ignoring',
    );
    matrixGlobalLogger
      .getChild('sync')
      .info('Stopping queue sync as it is now empty');
    matrixGlobalLogger.warn(
      'GroupCallEventHandler onRoomStateChanged() currently does not support multiple calls',
    );
    matrixGlobalLogger.warn('Call setup failed for an unexpected reason');
    matrixGlobalLogger.error('Sync failed');

    expect(info).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('unexpected reason');
    expect(error).toHaveBeenCalledTimes(1);
  });
});
