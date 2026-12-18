import { describe, expect, it, vi } from 'vitest';
import { logger as matrixGlobalLogger } from 'matrix-js-sdk/lib/logger';
import { configureMatrixGlobalLogger } from '../client/matrix-client-logger';

describe('configureMatrixGlobalLogger', () => {
  it('drops known benign warnings and passes the rest to the SDK logger', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    configureMatrixGlobalLogger();

    matrixGlobalLogger.warn(
      'GroupCallEventHandler onRoomStateChanged() currently does not support multiple calls',
    );
    expect(warn).not.toHaveBeenCalled();

    expect(() => matrixGlobalLogger.warn('something else')).not.toThrow();
    expect(warn).toHaveBeenCalledWith('something else');
    warn.mockRestore();
  });
});
