// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  readSpaceThemeDraft,
  writeSpaceThemeDraft,
} from '../space-theme-draft';

const SPACE = 'localscale-draft-test';

afterEach(() => {
  window.sessionStorage.clear();
  writeSpaceThemeDraft(SPACE, {
    link: '',
    note: '',
    videoUrl: '',
    showVideo: false,
    choice: null,
    brandDraft: null,
    files: [],
    documents: [],
  });
});

describe('space theme draft', () => {
  it('restores the link and note after the panel remounts', () => {
    writeSpaceThemeDraft(SPACE, {
      link: 'https://localscale.org/',
      note: 'Accent orange: #F58B39',
      videoUrl: '',
      showVideo: false,
      choice: 'brand',
      brandDraft: null,
      files: [],
      documents: [],
    });

    expect(readSpaceThemeDraft(SPACE)).toMatchObject({
      link: 'https://localscale.org/',
      note: 'Accent orange: #F58B39',
      choice: 'brand',
    });
  });

  it('keeps selected screenshots in memory for the same space', () => {
    const screenshot = new File(['shot'], 'brand.png', {
      type: 'image/png',
      lastModified: 1,
    });
    writeSpaceThemeDraft(SPACE, {
      link: '',
      note: '',
      videoUrl: '',
      showVideo: false,
      choice: null,
      brandDraft: null,
      files: [screenshot],
      documents: [],
    });

    expect(readSpaceThemeDraft(SPACE).files).toEqual([screenshot]);
  });

  it('restores a pill button on a saved brand draft', () => {
    writeSpaceThemeDraft(SPACE, {
      link: '',
      note: '',
      videoUrl: '',
      showVideo: false,
      choice: 'brand',
      brandDraft: {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#c45e12',
        paper: '#fbfaf8',
        ink: '#1a1a1a',
        button: 'pill',
      },
      files: [],
      documents: [],
    });

    expect(readSpaceThemeDraft(SPACE).brandDraft?.button).toBe('pill');
  });

  it('restores brand fonts on a saved brand draft', () => {
    writeSpaceThemeDraft(SPACE, {
      link: '',
      note: '',
      videoUrl: '',
      showVideo: false,
      choice: 'brand',
      brandDraft: {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#367650',
        paper: '#fafbf5',
        ink: '#153b32',
        button: 'pill',
        fontHeading: 'Manrope',
        fontBody: 'DM Sans',
        card: 'soft',
        labelCase: 'sentence',
        paperDark: '#0e221d',
        selection: '#7fbf94',
      },
      files: [],
      documents: [],
    });

    expect(readSpaceThemeDraft(SPACE).brandDraft?.fontBody).toBe('DM Sans');
    expect(readSpaceThemeDraft(SPACE).brandDraft?.card).toBe('soft');
    expect(readSpaceThemeDraft(SPACE).brandDraft?.paperDark).toBe('#0e221d');
    expect(readSpaceThemeDraft(SPACE).brandDraft?.selection).toBe('#7fbf94');
  });

  it('does not restore a draft stored for another space', () => {
    writeSpaceThemeDraft(SPACE, {
      link: 'https://localscale.org/',
      note: 'keep me',
      videoUrl: '',
      showVideo: false,
      choice: null,
      brandDraft: null,
      files: [],
      documents: [],
    });

    expect(readSpaceThemeDraft('other-space-sentinel')).toMatchObject({
      link: '',
      note: '',
    });
  });
});
