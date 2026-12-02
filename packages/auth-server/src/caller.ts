/**
 * The `caller` claim: who a token acts for (#2781). `person` on every token issued to a signed-in
 * person (authorization code and refresh); `service` is reserved for a client's own machine
 * token (`client_credentials`, off for now). The list is closed: the resource side treats a
 * missing or unknown value as no caller at all.
 */
export const CALLER_CLAIM = 'caller';
export const CALLER_KINDS = ['person', 'service'] as const;
export type CallerKind = (typeof CALLER_KINDS)[number];

/** Reads the claim from a verified token. Strict: anything outside the closed list is `null`. */
export function parseCallerClaim(raw: unknown): CallerKind | null {
  return (CALLER_KINDS as readonly unknown[]).includes(raw)
    ? (raw as CallerKind)
    : null;
}
