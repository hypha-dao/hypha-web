import { describe, expect, it } from 'vitest';
import { readEventPage } from '@web/event-pages';
import { prepareHostedPage, scopeHostedPageCss } from '../prepare-hosted-page';

describe('scopeHostedPageCss', () => {
  it.each([
    [':root{--a:1}', ':host{--a:1}'],
    ['html{color:red}', ':host{color:red}'],
    [
      ':root[data-theme=dark] .x{color:red}',
      ':host([data-theme=dark]) .x{color:red}',
    ],
    ['body{margin:0}', 'hosted-page-body{margin:0}'],
    [
      'body>.x,html body .y{top:0}',
      'hosted-page-body>.x,:host hosted-page-body .y{top:0}',
    ],
    [
      '@media(max-width:9px){.x{top:0}body{margin:0}}',
      '@media(max-width:9px){.x{top:0}hosted-page-body{margin:0}}',
    ],
  ])('moves the rules for the document: %s', (css, expected) => {
    expect(scopeHostedPageCss(css)).toBe(expected);
  });

  it.each([
    '.body,.html-x,#body .bodyish{color:red}',
    '.x{content:"body";font-family:body}',
    '@keyframes body{0%{top:0}}',
  ])('leaves the rest alone: %s', (css) => {
    expect(scopeHostedPageCss(css)).toBe(css);
  });
});

describe('prepareHostedPage', () => {
  it('puts the slot at the marker and starts from a clean host', () => {
    const { shadowHtml } = prepareHostedPage(
      '<html><head><title>T</title><style>body{margin:0}</style></head><body><p>Hi</p><div class="a" data-hypha-rsvp></div></body></html>',
    );
    expect(shadowHtml).toContain(
      '<p>Hi</p><div class="a" data-hypha-rsvp><slot name="hypha-rsvp"></slot></div>',
    );
    expect(shadowHtml).toMatch(/^<style>:host\{all:initial/);
    expect(shadowHtml).not.toContain('<title>');
  });

  it('has a place for the export only where the page wants it, before the form too', () => {
    const { shadowHtml } = prepareHostedPage(
      '<body><div data-hypha-rsvp-export=""></div><div data-hypha-rsvp=""></div></body>',
    );
    expect(shadowHtml).toContain(
      '<div data-hypha-rsvp-export=""><slot name="hypha-rsvp-export"></slot></div><div data-hypha-rsvp=""><slot name="hypha-rsvp"></slot></div>',
    );
    expect(() =>
      prepareHostedPage('<body><div data-hypha-rsvp-export></div></body>'),
    ).toThrow('data-hypha-rsvp');
  });

  it('refuses a page without a place for the form', () => {
    expect(() => prepareHostedPage('<body><p>Hi</p></body>')).toThrow(
      'data-hypha-rsvp',
    );
  });
});

describe('the pages in the repo', () => {
  it('serves the first language when the wanted one is missing', async () => {
    const page = await readEventPage('test-hypha-episode-0', 'pt');
    expect(page?.lang).toBe('en');
    expect(() => prepareHostedPage(page!.html)).not.toThrow();
    expect(page!.html).not.toMatch(/<script/i);
  });

  it.each(['no-such-page', '../test-hypha-episode-0', 'constructor'])(
    'has no page for %s',
    async (slug) => {
      expect(await readEventPage(slug, 'en')).toBeNull();
    },
  );
});
