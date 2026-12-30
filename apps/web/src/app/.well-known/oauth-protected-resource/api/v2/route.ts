import { apiV2Metadata } from '../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Protected-resource metadata (RFC 9728) of the integration API v2: the issuer and the scopes.
export const GET = apiV2Metadata;
