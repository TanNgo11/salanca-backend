/**
 * Staff notification emails for public form leads (contact + reservation).
 *
 * Opt-in: requires EMAIL_SMTP_HOST (email plugin). Recipients per kind come from
 * Admin → Email thông báo, or FORM_NOTIFY_TO until that screen is saved.
 * Delivery failures are absorbed after the lead is stored — never fail the
 * public create response because mail is down (BDS password-reset pattern).
 */

import { isValidEmailAddress } from '../../shared/email/email';
import {
  buttons,
  detailRows,
  emailHref,
  formatEmailDate,
  notice,
  phoneHref,
  quote,
  renderEmailFrame,
  type EmailLink,
  type EmailRow,
} from '../email-layout/email-layout';
import type { RestaurantFacts } from '../email-layout/restaurant-facts';

export type ContactLeadNotifyPayload = {
  kind: 'contact-message';
  documentId: string;
  fullName: string;
  email?: string;
  phone?: string;
  topic?: string;
  message: string;
  sourceLocale: string;
  sourcePath?: string;
};

export type ReservationLeadNotifyPayload = {
  kind: 'reservation-request';
  documentId: string;
  fullName: string;
  phone: string;
  email?: string;
  preferredDate: string;
  preferredTime: string;
  guestCount: number;
  occasion?: string;
  note?: string;
  menuSelectionMode: string;
  sourceLocale: string;
  sourcePath?: string;
  overlapCount: number;
};

export type FormLeadNotifyPayload =
  | ContactLeadNotifyPayload
  | ReservationLeadNotifyPayload;

export type FormLeadEmailMessage = {
  subject: string;
  text: string;
  html: string;
};

/** Minimal logger surface used by notify (Strapi log). */
export type FormLeadNotifyLog = {
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn?: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
};

export type FormLeadEmailSender = (input: {
  to: string[];
  subject: string;
  text: string;
  html: string;
}) => Promise<void>;

/** Stable error code for logs (never includes recipients or SMTP bodies). */
export function formatNotifyErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return `Error:${String((error as { code?: unknown }).code ?? 'unknown')}`;
  }
  return 'Error:unknown';
}

/**
 * True when SMTP transport was intentionally configured (not Strapi sendmail default).
 */
export function isFormNotifySmtpConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.EMAIL_SMTP_HOST?.trim());
}

/**
 * Parses FORM_NOTIFY_TO (comma/semicolon separated). Invalid entries are dropped.
 */
export function parseFormNotifyRecipients(
  raw: string | undefined | null,
): string[] {
  if (!raw?.trim()) {
    return [];
  }

  const seen = new Set<string>();
  const recipients: string[] = [];

  for (const part of raw.split(/[,;]/)) {
    const address = part.trim().toLowerCase();
    if (!address || seen.has(address)) {
      continue;
    }
    if (!isValidEmailAddress(address)) {
      continue;
    }
    seen.add(address);
    recipients.push(address);
  }

  return recipients;
}

/**
 * Like parseFormNotifyRecipients, but warns when raw env is non-empty and
 * every entry was invalid (silent drop footgun).
 */
export function resolveFormNotifyRecipients(
  raw: string | undefined | null,
  log?: Pick<FormLeadNotifyLog, 'warn'>,
): string[] {
  const recipients = parseFormNotifyRecipients(raw);
  if (raw?.trim() && recipients.length === 0) {
    log?.warn?.('FORM_NOTIFY_TO is set but contains no valid email addresses');
  }
  return recipients;
}

/** Strip CR/LF/NUL and collapse whitespace for safe email subject fragments. */
export function sanitizeSubjectFragment(value: string): string {
  return value
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type StaffEmailInput = {
  subject: string;
  title: string;
  restaurant: RestaurantFacts;
  highlight?: string;
  subtitle?: string;
  preview: string;
  warning?: string;
  rows: readonly EmailRow[];
  message?: { label: string; value?: string };
  action?: EmailLink;
};

const LOCALE_LABELS = new Map([
  ['vi', 'Tiếng Việt'],
  ['en', 'Tiếng Anh'],
]);

/** Slugs offered by the website form; any other value is shown as typed. */
const OCCASION_LABELS = new Map([
  ['birthday', 'Sinh nhật'],
  ['anniversary', 'Kỷ niệm'],
  ['business', 'Tiệc công ty'],
  ['family', 'Gia đình'],
]);

const TOPIC_LABELS = new Map([
  ['reservation', 'Đặt bàn'],
  ['event', 'Sự kiện'],
  ['feedback', 'Góp ý'],
  ['newsletter', 'Đăng ký nhận tin'],
]);

const PREVIEW_LENGTH = 120;

const renderStaffEmail = (input: StaffEmailInput): FormLeadEmailMessage => {
  const body = input.message?.value;
  const bodyLabel = input.message?.label ?? '';
  const visit = [input.highlight, input.subtitle].filter(Boolean).join(' · ');
  const textLines = [
    input.title,
    ...(visit ? [visit] : []),
    ...(input.warning ? [input.warning] : []),
    '',
    ...input.rows.filter((row) => row.value).map((row) => `${row.label}: ${row.value}`),
    ...(body ? ['', `${bodyLabel}:`, body] : []),
  ];

  return {
    subject: input.subject,
    text: `${textLines.join('\n')}\n`,
    html: renderEmailFrame({
      locale: 'vi',
      audience: 'staff',
      restaurant: input.restaurant,
      title: input.title,
      highlight: input.highlight,
      subtitle: input.subtitle,
      preview: input.preview,
      body:
        (input.warning ? notice(input.warning) : '') +
        detailRows(input.rows) +
        (body ? quote(bodyLabel, body) : '') +
        (input.action ? buttons([input.action]) : ''),
    }),
  };
};

export function toContactLeadNotifyPayload(
  documentId: string,
  data: {
    fullName: string;
    email?: string;
    phone?: string;
    topic?: string;
    message: string;
    sourceLocale: string;
    sourcePath?: string;
  },
): ContactLeadNotifyPayload {
  return {
    kind: 'contact-message',
    documentId,
    fullName: data.fullName,
    ...(data.email ? { email: data.email } : {}),
    ...(data.phone ? { phone: data.phone } : {}),
    ...(data.topic ? { topic: data.topic } : {}),
    message: data.message,
    sourceLocale: data.sourceLocale,
    ...(data.sourcePath ? { sourcePath: data.sourcePath } : {}),
  };
}

export function toReservationLeadNotifyPayload(
  documentId: string,
  data: {
    fullName: string;
    phone: string;
    email?: string;
    preferredDate: string;
    preferredTime: string;
    guestCount: number;
    occasion?: string;
    note?: string;
    menuSelectionMode: string;
    sourceLocale: string;
    sourcePath?: string;
    overlapCount: number;
  },
): ReservationLeadNotifyPayload {
  return {
    kind: 'reservation-request',
    documentId,
    fullName: data.fullName,
    phone: data.phone,
    ...(data.email ? { email: data.email } : {}),
    preferredDate: data.preferredDate,
    preferredTime: data.preferredTime,
    guestCount: data.guestCount,
    ...(data.occasion ? { occasion: data.occasion } : {}),
    ...(data.note ? { note: data.note } : {}),
    menuSelectionMode: data.menuSelectionMode,
    sourceLocale: data.sourceLocale,
    ...(data.sourcePath ? { sourcePath: data.sourcePath } : {}),
    overlapCount: data.overlapCount,
  };
}

export function buildContactLeadEmail(
  payload: ContactLeadNotifyPayload,
  restaurant: RestaurantFacts,
): FormLeadEmailMessage {
  const name = sanitizeSubjectFragment(payload.fullName) || 'guest';
  const mailLink = emailHref(payload.email);
  const callLink = phoneHref(payload.phone);
  const callAction = callLink ? { label: 'Gọi khách', href: callLink } : undefined;

  return renderStaffEmail({
    subject: `[Salanca] Liên hệ mới — ${name}`,
    title: 'Liên hệ mới từ website',
    restaurant,
    preview: payload.message.slice(0, PREVIEW_LENGTH),
    rows: [
      { label: 'Khách hàng', value: payload.fullName },
      { label: 'Điện thoại', value: payload.phone, href: callLink },
      { label: 'Email', value: payload.email, href: mailLink },
      { label: 'Chủ đề', value: TOPIC_LABELS.get(payload.topic ?? '') ?? payload.topic },
      { label: 'Ngôn ngữ', value: LOCALE_LABELS.get(payload.sourceLocale) ?? payload.sourceLocale },
    ],
    message: { label: 'Nội dung', value: payload.message },
    action: mailLink ? { label: 'Trả lời khách', href: mailLink } : callAction,
  });
}

export function buildReservationLeadEmail(
  payload: ReservationLeadNotifyPayload,
  restaurant: RestaurantFacts,
): FormLeadEmailMessage {
  const name = sanitizeSubjectFragment(payload.fullName) || 'guest';
  const overlap = payload.overlapCount;
  const callLink = phoneHref(payload.phone);
  const visit = `${payload.preferredTime}, ${formatEmailDate(payload.preferredDate)}`;
  const guests = `${payload.guestCount} khách`;

  return renderStaffEmail({
    subject: `[Salanca] Đặt bàn mới — ${name}${overlap > 0 ? ` (trùng khung giờ: ${overlap})` : ''}`,
    title: 'Đơn đặt bàn mới',
    restaurant,
    highlight: visit,
    subtitle: guests,
    preview: `${visit} · ${guests} · ${payload.phone}`,
    warning: overlap > 0 ? `Trùng khung giờ với ${overlap} đơn khác` : undefined,
    rows: [
      { label: 'Khách hàng', value: payload.fullName },
      { label: 'Điện thoại', value: payload.phone, href: callLink },
      { label: 'Email', value: payload.email, href: emailHref(payload.email) },
      { label: 'Dịp', value: OCCASION_LABELS.get(payload.occasion ?? '') ?? payload.occasion },
      {
        label: 'Thực đơn',
        value:
          payload.menuSelectionMode === 'now'
            ? 'Khách đã chọn món, xem trong Hộp thư đặt bàn'
            : undefined,
      },
      { label: 'Ngôn ngữ', value: LOCALE_LABELS.get(payload.sourceLocale) ?? payload.sourceLocale },
    ],
    message: { label: 'Ghi chú của khách', value: payload.note },
    action: callLink ? { label: 'Gọi khách', href: callLink } : undefined,
  });
}

export function buildFormLeadEmail(
  payload: FormLeadNotifyPayload,
  restaurant: RestaurantFacts,
): FormLeadEmailMessage {
  return payload.kind === 'contact-message'
    ? buildContactLeadEmail(payload, restaurant)
    : buildReservationLeadEmail(payload, restaurant);
}

/**
 * Sends staff notify if recipients exist. Never throws to callers.
 */
export async function notifyFormLead(options: {
  payload: FormLeadNotifyPayload;
  recipients: string[];
  restaurant: RestaurantFacts;
  send: FormLeadEmailSender;
  log: FormLeadNotifyLog;
}): Promise<{ sent: boolean }> {
  if (options.recipients.length === 0) {
    return { sent: false };
  }

  const message = buildFormLeadEmail(options.payload, options.restaurant);

  try {
    await options.send({
      to: options.recipients,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    options.log.info('form lead notify sent', {
      kind: options.payload.kind,
      documentId: options.payload.documentId,
      recipientCount: options.recipients.length,
    });
    return { sent: true };
  } catch (error) {
    // Do not log recipient addresses or SMTP response bodies (may echo emails).
    options.log.error('form lead notify failed', {
      kind: options.payload.kind,
      documentId: options.payload.documentId,
      code: formatNotifyErrorCode(error),
    });
    return { sent: false };
  }
}
