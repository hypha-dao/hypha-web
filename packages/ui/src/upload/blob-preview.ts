import React from 'react';

/** Preview a local file without reading it into a base64 string. */
export function useBlobPreview() {
  const url = React.useRef<string | null>(null);
  const revoke = React.useCallback(() => {
    if (!url.current) return;
    URL.revokeObjectURL(url.current);
    url.current = null;
  }, []);
  const replace = React.useCallback((file: File) => {
    if (url.current) URL.revokeObjectURL(url.current);
    const next = URL.createObjectURL(file);
    url.current = next;
    return next;
  }, []);
  React.useEffect(() => revoke, [revoke]);
  return { replace, revoke, url };
}
