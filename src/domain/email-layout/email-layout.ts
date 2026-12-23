/**
 * Shared frame and building blocks for every email Salanca sends (guest and
 * staff). Tables and inline styles only: Gmail and Outlook drop most other CSS.
 * All text goes through escapeHtml here, so callers pass plain strings.
 */
import type { RestaurantFacts } from './restaurant-facts';

export type EmailLocale = 'vi' | 'en';

export type EmailLink = { label: string; href: string };
export type EmailRow = { label: string; value?: string; href?: string };

export type EmailFrameInput = {
  locale: EmailLocale;
  /** Guest emails end with the restaurant's contact details, staff emails do not. */
  audience: 'guest' | 'staff';
  restaurant: RestaurantFacts;
  title: string;
  /** Large yellow line in the header, for example the visit time. */
  highlight?: string;
  subtitle?: string;
  /** Short line shown next to the subject in the inbox list. */
  preview: string;
  /** HTML made with the block helpers below. */
  body: string;
};

const BLUE = '#003b89';
const YELLOW = '#ffc800';
const INK = '#1d2530';
const MUTED = '#5a6270';
const LINE = '#e4e4de';
const PAGE = '#f5f5f0';
const FONT = "font-family:'Be Vietnam Pro',Arial,Helvetica,sans-serif";
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const toHtmlLines = (value: string): string => escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>');

/** ISO `YYYY-MM-DD` to `DD/MM/YYYY`. */
export const formatEmailDate = (isoDate: string): string => {
  const [year = '', month = '', day = ''] = isoDate.split('-');
  return `${day}/${month}/${year}`;
};

/** `tel:` link, or undefined when the text holds no usable number. */
export const phoneHref = (phone: string | undefined): string | undefined => {
  const digits = phone?.replace(/[^\d+]/g, '') ?? '';
  return /^\+?\d{6,15}$/.test(digits) ? `tel:${digits}` : undefined;
};

export const emailHref = (email: string | undefined): string | undefined =>
  email ? `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}` : undefined;

export const paragraph = (value: string): string =>
  `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:${INK}">${toHtmlLines(value)}</p>`;

export const notice = (value: string): string =>
  `<p style="margin:0 0 18px;padding:12px 16px;background:#fff1bf;border-radius:6px;font-size:16px;line-height:1.5;font-weight:bold;color:#5c4300">${toHtmlLines(value)}</p>`;

export const quote = (label: string, value: string): string =>
  `<p style="margin:0 0 6px;font-size:15px;color:${MUTED}">${escapeHtml(label)}</p>` +
  `<p style="margin:0 0 20px;padding:14px 16px;background:${PAGE};border-radius:6px;font-size:16px;line-height:1.6;color:${INK};word-break:break-word">${toHtmlLines(value)}</p>`;

/** Rows without a value are left out. */
export const detailRows = (rows: readonly EmailRow[]): string => {
  const cells = rows
    .filter((row) => row.value)
    .map((row) => {
      const value = escapeHtml(row.value ?? '');
      const content = row.href
        ? `<a href="${escapeHtml(row.href)}" style="color:${BLUE}">${value}</a>`
        : value;
      return (
        `<tr><td width="38%" style="padding:10px 12px 10px 0;border-bottom:1px solid ${LINE};font-size:15px;color:${MUTED};vertical-align:top">${escapeHtml(row.label)}</td>` +
        `<td style="padding:10px 0;border-bottom:1px solid ${LINE};font-size:16px;font-weight:bold;color:${INK};word-break:break-word">${content}</td></tr>`
      );
    })
    .join('');
  return `<table ${TABLE} width="100%" style="margin:0 0 20px;border-collapse:collapse">${cells}</table>`;
};

/** The first link is the main button. Padding sits on the cell for Outlook. */
export const buttons = (links: readonly EmailLink[]): string =>
  links
    .map((link, index) => {
      const main = index === 0;
      return (
        `<table ${TABLE} style="display:inline-block;margin:0 8px 10px 0"><tr>` +
        `<td bgcolor="${main ? YELLOW : '#ffffff'}" style="border:2px solid ${main ? YELLOW : BLUE};border-radius:6px;mso-padding-alt:12px 22px">` +
        `<a href="${escapeHtml(link.href)}" style="display:inline-block;padding:12px 22px;font-size:16px;line-height:1.3;font-weight:bold;text-decoration:none;color:${BLUE}">${escapeHtml(link.label)}</a>` +
        '</td></tr></table>'
      );
    })
    .join('');

const logo = ({ brandName, logoUrl }: RestaurantFacts, size: number): string =>
  logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" width="${size}" height="${size}" alt="${escapeHtml(brandName)}" style="display:block;border:0;width:${size}px;height:${size}px;object-fit:contain;font-size:20px;font-weight:bold;color:${BLUE}">`
    : `<strong style="font-size:22px;color:${BLUE}">${escapeHtml(brandName)}</strong>`;

const footer = ({ audience, restaurant }: EmailFrameInput): string => {
  if (audience === 'staff') {
    return `Email tự động từ website ${escapeHtml(restaurant.brandName)}`;
  }
  return [
    `<strong style="color:${BLUE}">${escapeHtml(restaurant.brandName)}</strong>`,
    ...(restaurant.address ? [toHtmlLines(restaurant.address)] : []),
    ...(restaurant.hotline ? [`Hotline: ${escapeHtml(restaurant.hotline)}`] : []),
  ].join('<br>');
};

export const renderEmailFrame = (input: EmailFrameInput): string => {
  const staff = input.audience === 'staff';
  const highlight = input.highlight
    ? `<div style="margin-top:14px;font-size:30px;line-height:1.25;font-weight:bold;color:${YELLOW}">${escapeHtml(input.highlight)}</div>`
    : '';
  const subtitle = input.subtitle
    ? `<div style="margin-top:6px;font-size:17px;color:#ffffff">${escapeHtml(input.subtitle)}</div>`
    : '';

  return (
    `<!DOCTYPE html><html lang="${input.locale}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">' +
    `<title>${escapeHtml(input.title)}</title></head>` +
    `<body style="margin:0;padding:0;background:${PAGE}">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(input.preview)}</div>` +
    `<table ${TABLE} width="100%" bgcolor="${PAGE}" style="background:${PAGE};${FONT}"><tr><td align="center" style="padding:20px 10px">` +
    `<table ${TABLE} width="600" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border-collapse:collapse;${FONT}">` +
    `<tr><td align="center" style="padding:${staff ? 14 : 22}px 24px">${logo(input.restaurant, staff ? 72 : 112)}</td></tr>` +
    `<tr><td align="center" bgcolor="${BLUE}" style="background:${BLUE};padding:28px 24px;color:#ffffff"><div style="font-size:24px;line-height:1.3;font-weight:bold;color:#ffffff">${escapeHtml(input.title)}</div>${highlight}${subtitle}</td></tr>` +
    `<tr><td bgcolor="${YELLOW}" style="background:${YELLOW};height:6px;line-height:6px;font-size:0">&nbsp;</td></tr>` +
    `<tr><td align="left" style="padding:28px 24px 18px">${input.body}</td></tr>` +
    `<tr><td align="center" style="padding:18px 24px 24px;border-top:1px solid ${LINE};font-size:14px;line-height:1.7;color:${MUTED}">${footer(input)}</td></tr>` +
    '</table></td></tr></table></body></html>'
  );
};
