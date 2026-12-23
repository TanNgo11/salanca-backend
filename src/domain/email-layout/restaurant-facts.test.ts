import { describe, expect, it, vi } from 'vitest';

import { loadRestaurantFacts } from './restaurant-facts';

const buildStrapi = (row: object | null) =>
  ({
    documents: () => ({ findFirst: vi.fn(async () => row) }),
    log: { warn: vi.fn() },
  }) as never;

describe('loadRestaurantFacts', () => {
  it('uses the small logo size and trims the facts', async () => {
    const facts = await loadRestaurantFacts(
      buildStrapi({
        brandName: ' Salanca Brazil ',
        hotline: '0989 561 159',
        address: ' ',
        mapUrl: 'https://www.google.com/maps?q=x',
        logo: {
          media: {
            url: 'https://cdn.example.com/logo.png',
            formats: { small: { url: 'https://cdn.example.com/small_logo.png' } },
          },
        },
      }),
      'vi',
    );
    expect(facts).toEqual({
      brandName: 'Salanca Brazil',
      hotline: '0989 561 159',
      address: undefined,
      mapUrl: 'https://www.google.com/maps?q=x',
      logoUrl: 'https://cdn.example.com/small_logo.png',
    });
  });

  it('falls back to the original logo and ignores local or non-https URLs', async () => {
    const original = await loadRestaurantFacts(
      buildStrapi({ logo: { media: { url: 'https://cdn.example.com/logo.svg', formats: null } } }),
      'vi',
    );
    expect(original.logoUrl).toBe('https://cdn.example.com/logo.svg');

    const local = await loadRestaurantFacts(
      buildStrapi({ mapUrl: 'javascript:alert(1)', logo: { media: { url: '/uploads/logo.png' } } }),
      'vi',
    );
    expect(local.logoUrl).toBeUndefined();
    expect(local.mapUrl).toBeUndefined();
  });

  it('uses the fallback brand when nothing is published', async () => {
    expect((await loadRestaurantFacts(buildStrapi(null), 'en')).brandName).toBe('Salanca');
  });
});
