import { z } from 'zod';
import { ERRORS } from '../descriptions';

// A profile slug is the nickname lowercased, with no character rule of its own: any text without
// whitespace or control characters. The space roster is the real check.
const HANDLE = /^[^\s\p{C}]+$/u;

/**
 * One handle of `mention`. The character check is a `refine`, not a `regex`: a `regex` is published
 * in the tool's schema as `pattern`, and `\p{...}` is JavaScript-only, which makes ChatGPT refuse
 * the whole tool list (#3132).
 */
export const mentionHandleSchema = z
  .string()
  .min(1)
  .max(120)
  .refine((handle) => HANDLE.test(handle), { message: ERRORS.mentionHandle });
