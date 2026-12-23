/** Parts shared by the two guest reservation emails, in HTML and plain text. */
import {
  buttons,
  formatEmailDate,
  paragraph,
  phoneHref,
  renderEmailFrame,
  type EmailLink,
} from '../email-layout/email-layout';
import type { RestaurantFacts } from '../email-layout/restaurant-facts';
import { sanitizeSubjectFragment, type FormLeadEmailMessage } from './form-lead-notify';

export type ReservationGuestEmailInput = {
  locale: 'vi' | 'en';
  fullName: string;
  phone: string;
  /** YYYY-MM-DD */
  preferredDate: string;
  /** HH:mm */
  preferredTime: string;
  guestCount: number;
  restaurant: RestaurantFacts;
};

type GuestEmailContent = {
  subject: string;
  title: string;
  /** Plain text version of `html`. */
  lines: readonly string[];
  html: string;
};

const copy = {
  vi: {
    greeting: (name: string) => `Xin chào ${name},`,
    guests: (count: number) => `${count} khách`,
    change: 'Cần đổi hoặc huỷ, bạn chỉ cần trả lời email này hoặc gọi cho nhà hàng.',
    call: 'Gọi nhà hàng',
    directions: 'Chỉ đường',
    address: 'Địa chỉ',
  },
  en: {
    greeting: (name: string) => `Hello ${name},`,
    guests: (count: number) => `${count} ${count === 1 ? 'guest' : 'guests'}`,
    change: 'To change or cancel, reply to this email or call the restaurant.',
    call: 'Call the restaurant',
    directions: 'Get directions',
    address: 'Address',
  },
} as const;

export function renderGuestEmail(
  input: ReservationGuestEmailInput,
  content: GuestEmailContent,
): FormLeadEmailMessage {
  const t = copy[input.locale];
  const { restaurant } = input;
  const greeting = t.greeting(input.fullName);
  const visit = `${input.preferredTime}, ${formatEmailDate(input.preferredDate)}`;
  const guests = t.guests(input.guestCount);
  const callHref = phoneHref(restaurant.hotline);
  const links: EmailLink[] = [
    ...(callHref ? [{ label: t.call, href: callHref }] : []),
    ...(restaurant.mapUrl ? [{ label: t.directions, href: restaurant.mapUrl }] : []),
  ];
  const textLines = [
    greeting,
    '',
    `${content.title}: ${visit} · ${guests}`,
    '',
    ...content.lines,
    t.change,
    '',
    restaurant.brandName,
    ...(restaurant.address ? [`${t.address}: ${restaurant.address}`] : []),
    ...(restaurant.hotline ? [`Hotline: ${restaurant.hotline}`] : []),
    ...(restaurant.mapUrl ? [`${t.directions}: ${restaurant.mapUrl}`] : []),
  ];

  return {
    subject: sanitizeSubjectFragment(content.subject),
    text: `${textLines.join('\n')}\n`,
    html: renderEmailFrame({
      locale: input.locale,
      audience: 'guest',
      restaurant,
      title: content.title,
      highlight: visit,
      subtitle: guests,
      preview: `${visit} · ${guests}`,
      body: paragraph(greeting) + content.html + paragraph(t.change) + buttons(links),
    }),
  };
}
