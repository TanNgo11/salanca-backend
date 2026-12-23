/**
 * Brand facts shown in emails, read from the published global setting. A failed
 * read must never stop an email, so it falls back to the brand name only.
 */
import type { Core } from '@strapi/strapi';

import { formatNotifyErrorCode } from '../form-intake/form-lead-notify';

export type RestaurantFacts = {
  brandName: string;
  hotline?: string;
  address?: string;
  mapUrl?: string;
  /** Absolute https URL: mail apps cannot load relative or local images. */
  logoUrl?: string;
};

type LogoMedia = {
  url?: string | null;
  formats?: { small?: { url?: string | null } | null } | null;
};

type GlobalSettingRow = {
  brandName?: string | null;
  hotline?: string | null;
  address?: string | null;
  mapUrl?: string | null;
  logo?: { media?: LogoMedia | null } | null;
};

const GLOBAL_SETTING_UID = 'api::global-setting.global-setting' as const;

export const FALLBACK_RESTAURANT: RestaurantFacts = { brandName: 'Salanca' };

const text = (value: string | null | undefined): string | undefined => value?.trim() || undefined;

const httpsUrl = (value: string | null | undefined): string | undefined => {
  const url = text(value);
  return url?.startsWith('https://') ? url : undefined;
};

export async function loadRestaurantFacts(
  strapi: Core.Strapi,
  locale: 'vi' | 'en',
): Promise<RestaurantFacts> {
  try {
    const row = (await strapi.documents(GLOBAL_SETTING_UID).findFirst({
      locale,
      status: 'published',
      fields: ['brandName', 'hotline', 'address', 'mapUrl'],
      populate: { logo: { populate: { media: { fields: ['url', 'formats'] } } } },
    })) as GlobalSettingRow | null;
    const media = row?.logo?.media;

    return {
      brandName: text(row?.brandName) ?? FALLBACK_RESTAURANT.brandName,
      hotline: text(row?.hotline),
      address: text(row?.address),
      mapUrl: httpsUrl(row?.mapUrl),
      // The 500 px size stays sharp on phones without the weight of the original.
      logoUrl: httpsUrl(media?.formats?.small?.url) ?? httpsUrl(media?.url),
    };
  } catch (error) {
    strapi.log.warn('restaurant facts unavailable, email uses the brand name only', {
      locale,
      code: formatNotifyErrorCode(error),
    });
    return FALLBACK_RESTAURANT;
  }
}
