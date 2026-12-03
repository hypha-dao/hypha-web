'use client';

type OneSignalSdk = typeof import('react-onesignal').default;

let sdk: OneSignalSdk | null = null;

/** Loads the SDK on demand so the shell does not parse it on first paint. */
export async function loadOneSignalSdk() {
  sdk ??= (await import('react-onesignal')).default;
  return sdk;
}

export function getOneSignalSdk() {
  return sdk;
}
