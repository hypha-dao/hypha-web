import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SWRConfig, unstable_serialize } from 'swr';
import { describe, expect, it, vi } from 'vitest';

import { useDocumentBySlug } from '../use-document-by-slug';

vi.mock('@hypha-platform/core/client', () => ({
  fetchJson: vi.fn(() => new Promise(() => undefined)),
  POLL: { ACTIVE: 0 },
}));

function Probe() {
  const { document, isLoading } = useDocumentBySlug('seeded-slug');
  return createElement(
    'output',
    null,
    `${document?.title ?? 'none'}|${isLoading ? 'loading' : 'ready'}`,
  );
}

describe('useDocumentBySlug with a document from the page', () => {
  it('has the document at the first render, not a loading state', () => {
    const html = renderToStaticMarkup(
      createElement(
        SWRConfig,
        {
          value: {
            fallback: {
              [unstable_serialize(['/api/v1/documents/seeded-slug/'])]: {
                title: 'Seeded title',
              },
            },
          },
        },
        createElement(Probe),
      ),
    );

    expect(html).toBe('<output>Seeded title|ready</output>');
  });

  it('has no document without one', () => {
    const html = renderToStaticMarkup(
      createElement(SWRConfig, { value: {} }, createElement(Probe)),
    );

    expect(html).toContain('none|');
  });
});
