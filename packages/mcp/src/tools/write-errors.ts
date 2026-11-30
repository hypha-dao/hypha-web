import type { Failure } from '@hypha-platform/core/server';
import { ERRORS } from '../descriptions';
import { failureText } from './run-tool';

/**
 * The text of a write refusal (#2744, #2775). Every text is static and lives in `descriptions`;
 * a refusal reads differently from a read's "not found" only where that leaks nothing (the person
 * can already see the space and the signal).
 */
export function writeFailureText(
  failure: Failure,
  rateLimited: string = ERRORS.writeRateLimited,
): string {
  switch (failure.code) {
    case 'forbidden':
      return ERRORS.writeNotAllowed;
    case 'invalid_identity':
      return ERRORS.noWallet;
    case 'invalid_input':
      return failure.field === 'board'
        ? ERRORS.invalidBoard
        : ERRORS.invalidInput;
    case 'creator_only': {
      const field = failure.field as keyof typeof ERRORS.creatorOnly;
      return Object.hasOwn(ERRORS.creatorOnly, field)
        ? ERRORS.creatorOnly[field]
        : ERRORS.writeNotAllowed;
    }
    case 'archived':
      return ERRORS.signalArchived;
    case 'conflict':
      return ERRORS.signalConflict;
    case 'rate_limited':
      return failure.retryAfterSeconds
        ? `${rateLimited} Try again in ${failure.retryAfterSeconds} seconds.`
        : rateLimited;
    default:
      return failureText(failure);
  }
}
