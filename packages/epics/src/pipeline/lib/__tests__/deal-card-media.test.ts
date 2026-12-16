import { describe, expect, it } from 'vitest';
import { packDealNote } from '@hypha-platform/core/client';
import { DEFAULT_SPACE_LEAD_IMAGE } from '@hypha-platform/core/network-directory';
import {
  DEAL_CARD_PLACEHOLDER_IMAGE,
  dealCardLeadMedia,
} from '../deal-card-media';

describe('dealCardLeadMedia', () => {
  it('prefers a playable video over an image', () => {
    const notes = packDealNote('Roof', {
      images: [{ name: 'roof.png', url: 'https://cdn.example/roof.png' }],
      documents: [],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(dealCardLeadMedia(notes, 'https://cdn.example/space.jpg')).toEqual({
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      imageUrl: 'https://cdn.example/roof.png',
    });
  });

  it('falls back to the first image when there is no video', () => {
    const notes = packDealNote('Roof', {
      images: [
        { name: 'a.png', url: 'https://cdn.example/a.png' },
        { name: 'b.png', url: 'https://cdn.example/b.png' },
      ],
      documents: [],
      videoUrl: null,
    });
    expect(dealCardLeadMedia(notes)).toEqual({
      videoUrl: null,
      imageUrl: 'https://cdn.example/a.png',
    });
  });

  it('uses the space banner when notes have no media', () => {
    expect(
      dealCardLeadMedia('plain note', 'https://cdn.example/space.jpg'),
    ).toEqual({
      videoUrl: null,
      imageUrl: 'https://cdn.example/space.jpg',
    });
  });

  it('uses the space placeholder when there is no banner either', () => {
    expect(dealCardLeadMedia(null)).toEqual({
      videoUrl: null,
      imageUrl: DEAL_CARD_PLACEHOLDER_IMAGE,
    });
    expect(DEAL_CARD_PLACEHOLDER_IMAGE).toBe(DEFAULT_SPACE_LEAD_IMAGE);
  });

  it('ignores a non-playable video link and shows the image', () => {
    const notes = packDealNote('Roof', {
      images: [{ name: 'roof.png', url: 'https://cdn.example/roof.png' }],
      documents: [],
      videoUrl: 'https://example.com/notes',
    });
    expect(dealCardLeadMedia(notes)).toEqual({
      videoUrl: null,
      imageUrl: 'https://cdn.example/roof.png',
    });
  });
});
