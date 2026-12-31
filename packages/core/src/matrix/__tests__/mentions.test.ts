import { describe, expect, it } from 'vitest';

import {
  contentMentionsMatrixUser,
  extractMentionUserIdsFromPlainBody,
  isLikelyMatrixUserId,
  matrixUserIdFromMatrixToHref,
  mentionsContentFromUserIds,
  normalizeMentionPlainBody,
  parseMentionUserIdsFromWireContent,
  replacePlainTextMatrixMxidsWithLabels,
  splitPlainTextMatrixMentions,
} from '../mentions';

function reconstructPlainTextMentions(text: string): string {
  return splitPlainTextMatrixMentions(text)
    .map((seg) => (seg.kind === 'text' ? seg.value : seg.raw))
    .join('');
}

describe('extractMentionUserIdsFromPlainBody', () => {
  it('extracts MXIDs', () => {
    expect(extractMentionUserIdsFromPlainBody('Hi @alice:matrix.org')).toEqual([
      '@alice:matrix.org',
    ]);
  });

  it('extracts MXIDs when localpart contains colons (bridged / Privy-style)', () => {
    const body = 'hey @prev_privy_did_privy_foo:bar:baz:matrix.org welcome';
    expect(extractMentionUserIdsFromPlainBody(body)).toEqual([
      '@prev_privy_did_privy_foo:bar:baz:matrix.org',
    ]);
  });

  it('does not treat a sentence-punctuation colon after the homeserver as part of the MXID', () => {
    expect(
      extractMentionUserIdsFromPlainBody('ping @alice:matrix.org: hello'),
    ).toEqual(['@alice:matrix.org']);
    expect(
      extractMentionUserIdsFromPlainBody('ping @alice:matrix.org, hello'),
    ).toEqual(['@alice:matrix.org']);
  });

  it('strips a trailing sentence period captured inside the homeserver segment', () => {
    expect(
      extractMentionUserIdsFromPlainBody('ping @alice:matrix.org. hello'),
    ).toEqual(['@alice:matrix.org']);
  });

  it('strips only sentence punctuation after host:port (not the port colon)', () => {
    expect(
      extractMentionUserIdsFromPlainBody('ping @alice:matrix.org:8448: hello'),
    ).toEqual(['@alice:matrix.org:8448']);
  });

  it('dedupes', () => {
    expect(
      extractMentionUserIdsFromPlainBody(
        '@alice:matrix.org ping @alice:matrix.org',
      ),
    ).toEqual(['@alice:matrix.org']);
  });

  it('returns empty when no mentions', () => {
    expect(extractMentionUserIdsFromPlainBody('hello')).toEqual([]);
  });

  it('reads an id the editor wrapped as <@user:server>', () => {
    expect(
      extractMentionUserIdsFromPlainBody('<@ada:example.org> said hi'),
    ).toEqual(['@ada:example.org']);
  });

  it('reads a bridged id whose underscores the editor escaped', () => {
    expect(
      extractMentionUserIdsFromPlainBody(
        'hi @prod\\_privy\\_did\\_privy\\_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud please',
      ),
    ).toEqual([
      '@prod_privy_did_privy_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud',
    ]);
  });

  it('still finds an mxid after an unclosed <', () => {
    expect(
      extractMentionUserIdsFromPlainBody('<@alice:matrix.org hello'),
    ).toEqual(['@alice:matrix.org']);
  });

  it('strips one trailing colon after a host:port mxid', () => {
    expect(extractMentionUserIdsFromPlainBody('@alice:hs:8448:')).toEqual([
      '@alice:hs:8448',
    ]);
  });

  it('keeps a homeserver that is only dots', () => {
    expect(extractMentionUserIdsFromPlainBody('@a:...')).toEqual(['@a:.']);
  });
});

describe('normalizeMentionPlainBody', () => {
  it('unwraps <@id> and drops markdown backslashes', () => {
    expect(
      normalizeMentionPlainBody(
        '<@ada:example.org> and @prod\\_privy\\_did:hs',
      ),
    ).toBe('@ada:example.org and @prod_privy_did:hs');
  });

  it('scans a long <@<@ run without hanging', () => {
    const noise = '<@'.repeat(20_000);
    expect(normalizeMentionPlainBody(noise)).toBe(noise);
    expect(extractMentionUserIdsFromPlainBody(noise)).toEqual([]);
  });
});

describe('matrixUserIdFromMatrixToHref', () => {
  it('reads a matrix.to user permalink', () => {
    expect(matrixUserIdFromMatrixToHref('https://matrix.to/#/@bob:hs')).toBe(
      '@bob:hs',
    );
  });

  it('reads a percent-encoded matrix.to user permalink', () => {
    expect(
      matrixUserIdFromMatrixToHref('https://matrix.to/#/%40carol%3Ahs'),
    ).toBe('@carol:hs');
  });

  it('rejects a non-user matrix.to link', () => {
    expect(
      matrixUserIdFromMatrixToHref('https://matrix.to/#/!room:hs'),
    ).toBeNull();
    expect(
      matrixUserIdFromMatrixToHref('https://matrix.to/#/#alias:hs'),
    ).toBeNull();
    expect(
      matrixUserIdFromMatrixToHref('https://example.com/#/@bob:hs'),
    ).toBeNull();
  });
});

describe('isLikelyMatrixUserId', () => {
  it('rejects values with junk after the homeserver (not a single MXID string)', () => {
    expect(isLikelyMatrixUserId('@alice:matrix.org extra')).toBe(false);
  });
  it('accepts a normal MXID', () => {
    expect(isLikelyMatrixUserId('@alice:matrix.org')).toBe(true);
  });
});

describe('parseMentionUserIdsFromWireContent', () => {
  it('drops invalid wire ids', () => {
    expect(
      parseMentionUserIdsFromWireContent({
        'm.mentions': {
          user_ids: ['@good:matrix.org', '@bad junk', 'nope'],
        },
      }),
    ).toEqual(['@good:matrix.org']);
  });
});

describe('contentMentionsMatrixUser', () => {
  const u = '@viewer:example.org';
  it('is true for MSC3952 m.mentions', () => {
    expect(
      contentMentionsMatrixUser(
        { 'm.mentions': { user_ids: [u] }, body: 'hi' },
        u,
      ),
    ).toBe(true);
  });
  it('is true when only body has @mxid (no m.mentions)', () => {
    expect(
      contentMentionsMatrixUser(
        { body: `hello ${u} there`, msgtype: 'm.text' },
        u,
      ),
    ).toBe(true);
  });
  it('ignores mxids only inside rich-reply quoted prefix', () => {
    const quoted = `> <@other:example.org> parent\n\nhello`;
    expect(contentMentionsMatrixUser({ body: quoted }, u)).toBe(false);
  });
  it('is false when neither field mentions user', () => {
    expect(
      contentMentionsMatrixUser(
        {
          body: 'no mention',
          'm.mentions': { user_ids: ['@other:example.org'] },
        },
        u,
      ),
    ).toBe(false);
  });
});

describe('mentionsContentFromUserIds', () => {
  it('returns undefined for empty input', () => {
    expect(mentionsContentFromUserIds([])).toBeUndefined();
  });

  it('filters invalid ids', () => {
    expect(
      mentionsContentFromUserIds(['alice', '@bad', '@ok:matrix.org']),
    ).toEqual({
      'm.mentions': {
        user_ids: ['@ok:matrix.org'],
      },
    });
  });
});

describe('replacePlainTextMatrixMxidsWithLabels', () => {
  it('replaces @mxid tokens with resolved labels', () => {
    const plain = 'Hi @prod_privy_did_privy_foo:bar:matrix.org please review';
    const out = replacePlainTextMatrixMxidsWithLabels(plain, (id) =>
      id.includes('prod_privy') ? 'Alex Prate' : id,
    );
    expect(out).toBe('Hi Alex Prate please review');
  });

  it('names an escaped bridged id', () => {
    const id =
      '@prod_privy_did_privy_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud';
    expect(
      replacePlainTextMatrixMxidsWithLabels(
        'hi @prod\\_privy\\_did\\_privy\\_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud ok',
        (found) => (found === id ? '@Ada Lovelace' : found),
      ),
    ).toBe('hi @Ada Lovelace ok');
  });

  it('leaves literal backslashes and invalid angle-bracket text unchanged', () => {
    const plain =
      'keep \\\\ and file\\.txt and <@foo> in <span>path\\\\to</span>';
    expect(replacePlainTextMatrixMxidsWithLabels(plain, () => 'Ada')).toBe(
      plain,
    );
  });
});

describe('splitPlainTextMatrixMentions', () => {
  it('keeps every non-mention byte, including literal backslashes and HTML', () => {
    const samples = [
      'keep \\\\ and file\\.txt please',
      '<p>keep \\\\ here</p>',
      'see <@foo> please',
      'reply excerpt: path\\\\to\\\\file and <@not-an-id>',
      'hi @prod\\_privy\\_did:hs and keep \\\\',
      '<@ada:example.org> said hi',
      '<@alice:matrix.org hello',
      '<@'.repeat(20_000),
    ];
    for (const sample of samples) {
      expect(reconstructPlainTextMentions(sample)).toBe(sample);
    }
  });

  it('unwraps only a valid <@user:server> token', () => {
    const segs = splitPlainTextMatrixMentions('<@ada:example.org> said hi');
    expect(segs).toEqual([
      { kind: 'mxid', full: '@ada:example.org', raw: '<@ada:example.org>' },
      { kind: 'text', value: ' said hi' },
    ]);
  });

  it('reads an mxid after an unclosed <, leaving the < as text', () => {
    expect(splitPlainTextMatrixMentions('<@alice:matrix.org hello')).toEqual([
      { kind: 'text', value: '<' },
      {
        kind: 'mxid',
        full: '@alice:matrix.org',
        raw: '@alice:matrix.org',
      },
      { kind: 'text', value: ' hello' },
    ]);
  });

  it('leaves invalid <@foo> as ordinary text, including the brackets', () => {
    expect(splitPlainTextMatrixMentions('see <@foo> please')).toEqual([
      { kind: 'text', value: 'see <@foo> please' },
    ]);
    expect(extractMentionUserIdsFromPlainBody('see <@foo> please')).toEqual([]);
  });

  it('reads an escaped bridged id without rewriting surrounding text', () => {
    const escaped =
      '@prod\\_privy\\_did\\_privy\\_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud';
    const body = `hi ${escaped} keep \\\\`;
    expect(splitPlainTextMatrixMentions(body)).toEqual([
      { kind: 'text', value: 'hi ' },
      {
        kind: 'mxid',
        full: '@prod_privy_did_privy_cmpmzzljv00f80cl13hww1t8r:srv1294735.hstgr.cloud',
        raw: escaped,
      },
      { kind: 'text', value: ' keep \\\\' },
    ]);
  });

  it('trims a long run of escaped trailing dots without hanging', () => {
    const body = `@alice:hs${'\\.'.repeat(16_000)} hello`;
    const started = Date.now();
    const segs = splitPlainTextMatrixMentions(body);
    expect(Date.now() - started).toBeLessThan(500);
    expect(reconstructPlainTextMentions(body)).toBe(body);
    expect(segs).toEqual([
      { kind: 'mxid', full: '@alice:hs', raw: '@alice:hs' },
      { kind: 'text', value: `${'\\.'.repeat(16_000)} hello` },
    ]);
    expect(extractMentionUserIdsFromPlainBody(body)).toEqual(['@alice:hs']);
  });

  it('still finds a mention after an invalid unclosed opener', () => {
    const body = '<@oops,@alice:matrix.org hello';
    expect(reconstructPlainTextMentions(body)).toBe(body);
    expect(splitPlainTextMatrixMentions(body)).toEqual([
      { kind: 'text', value: '<@oops,' },
      {
        kind: 'mxid',
        full: '@alice:matrix.org',
        raw: '@alice:matrix.org',
      },
      { kind: 'text', value: ' hello' },
    ]);
    expect(extractMentionUserIdsFromPlainBody(body)).toEqual([
      '@alice:matrix.org',
    ]);
  });

  it('finds a wrapped mention after a long nested <@ run without hanging', () => {
    const body = `${'<@'.repeat(16_000)}@alice:matrix.org>`;
    const started = Date.now();
    const segs = splitPlainTextMatrixMentions(body);
    expect(Date.now() - started).toBeLessThan(500);
    expect(reconstructPlainTextMentions(body)).toBe(body);
    expect(segs.filter((seg) => seg.kind === 'mxid')).toEqual([
      {
        kind: 'mxid',
        full: '@alice:matrix.org',
        raw: '@alice:matrix.org',
      },
    ]);
    expect(extractMentionUserIdsFromPlainBody(body)).toEqual([
      '@alice:matrix.org',
    ]);
  });

  it('scans a long nested <@> run without hanging', () => {
    const body = `${'<@'.repeat(16_000)}>`;
    const started = Date.now();
    expect(splitPlainTextMatrixMentions(body)).toEqual([
      { kind: 'text', value: body },
    ]);
    expect(Date.now() - started).toBeLessThan(500);
    expect(reconstructPlainTextMentions(body)).toBe(body);
    expect(extractMentionUserIdsFromPlainBody(body)).toEqual([]);
  });
});
