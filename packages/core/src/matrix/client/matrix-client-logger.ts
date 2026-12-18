/**
 * matrix-js-sdk defaults internal loggers to DEBUG, which floods the browser console
 * during sync (push rules, sync queue, decrypted events that never land in a
 * timeline) and makes DevTools sluggish.
 *
 * Pass this as `createClient({ logger })` so trace/debug/info/warn are silent unless
 * `NEXT_PUBLIC_MATRIX_SDK_VERBOSE=true`. Errors always reach `console.error`.
 *
 * Some SDK paths still use the deprecated global logger (`logger.info` on every
 * decrypted event that is not in the room). {@link configureMatrixGlobalLogger}
 * applies the same silence there, including loggers created afterwards.
 */
import type { Logger } from 'matrix-js-sdk/lib/logger';
import { logger as matrixGlobalLogger } from 'matrix-js-sdk/lib/logger';

const BENIGN_MATRIX_GLOBAL_WARNINGS = [
  'GroupCallEventHandler onRoomStateChanged() currently does not support multiple calls',
  'GroupCallEventHandler onRoomStateChanged() currently does not support changing type',
] as const;

let matrixGlobalLoggerConfigured = false;

function matrixSdkVerboseFromEnv(): boolean {
  if (typeof process === 'undefined') return false;
  const raw = process.env['NEXT_PUBLIC_MATRIX_SDK_VERBOSE'];
  if (raw == null || raw.trim() === '') return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

type MatrixMethodFactory = (
  methodName: string,
  level: number,
  loggerName: string,
) => (...args: unknown[]) => void;

type MatrixLoggerWithFactory = {
  methodFactory: MatrixMethodFactory;
  rebuild: () => void;
};

/**
 * Silence the global matrix logger.
 *
 * The per-client logger does not cover it. Left at DEBUG, sync writes a
 * `console.info` for every decrypted event that is not in a timeline — large
 * accounts emit hundreds of thousands of lines and DevTools stops keeping up.
 * Warnings and errors still come through. `NEXT_PUBLIC_MATRIX_SDK_VERBOSE=true`
 * leaves the logger untouched apart from the known benign call warnings.
 */
export function configureMatrixGlobalLogger(): void {
  if (matrixGlobalLoggerConfigured) return;
  matrixGlobalLoggerConfigured = true;

  const verbose = matrixSdkVerboseFromEnv();
  if (!verbose) {
    const target = matrixGlobalLogger as unknown as MatrixLoggerWithFactory;
    const originalFactory = target.methodFactory.bind(target);
    target.methodFactory = (methodName, level, loggerName) => {
      const emit = originalFactory(methodName, level, loggerName);
      if (methodName === 'error' || methodName === 'warn') return emit;
      return () => undefined;
    };
    // Child loggers copy this factory when they are created, so sync and
    // call helpers started after this stay quiet too.
    target.rebuild();
  }

  const originalWarn = matrixGlobalLogger.warn;
  matrixGlobalLogger.warn = (...args: unknown[]) => {
    const message = args.map((arg) => String(arg)).join(' ');
    if (
      BENIGN_MATRIX_GLOBAL_WARNINGS.some((snippet) => message.includes(snippet))
    ) {
      return;
    }
    // The SDK types say `this: void`, but its log methods read `this.prefix`.
    Reflect.apply(originalWarn, matrixGlobalLogger, args);
  };
}

export function createHyphaMatrixClientLogger(): Logger {
  const verbose = matrixSdkVerboseFromEnv();

  const make = (prefix: string): Logger => {
    return {
      trace: (...args: unknown[]) => {
        if (verbose) {
          if (prefix) console.trace(prefix, ...args);
          else console.trace(...args);
        }
      },
      debug: (...args: unknown[]) => {
        if (verbose) {
          if (prefix) console.debug(prefix, ...args);
          else console.debug(...args);
        }
      },
      info: (...args: unknown[]) => {
        if (verbose) {
          if (prefix) console.info(prefix, ...args);
          else console.info(...args);
        }
      },
      warn: (...args: unknown[]) => {
        if (verbose) {
          if (prefix) console.warn(prefix, ...args);
          else console.warn(...args);
        }
      },
      error: (...args: unknown[]) => {
        if (prefix) console.error(prefix, ...args);
        else console.error(...args);
      },
      getChild(namespace: string): Logger {
        const next = prefix ? `${prefix}:${namespace}` : namespace;
        return make(next);
      },
    };
  };

  return make('');
}
