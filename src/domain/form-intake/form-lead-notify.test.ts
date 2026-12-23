import { describe, expect, it, vi } from 'vitest';

import {
  buildContactLeadEmail,
  buildReservationLeadEmail,
  formatNotifyErrorCode,
  isFormNotifySmtpConfigured,
  notifyFormLead,
  parseFormNotifyRecipients,
  resolveFormNotifyRecipients,
  sanitizeSubjectFragment,
  toContactLeadNotifyPayload,
} from './form-lead-notify';

const restaurant = { brandName: 'Salanca Brazil', logoUrl: 'https://cdn.example.com/logo.png' };

describe('parseFormNotifyRecipients', () => {
  it('parses, lowercases, dedupes, and drops invalid', () => {
    expect(
      parseFormNotifyRecipients(
        ' Booking@Salanca.com , other@example.com; booking@salanca.com, nope',
      ),
    ).toEqual(['booking@salanca.com', 'other@example.com']);
    expect(parseFormNotifyRecipients('')).toEqual([]);
    expect(parseFormNotifyRecipients(undefined)).toEqual([]);
  });
});

describe('resolveFormNotifyRecipients', () => {
  it('warns when raw is set but every address is invalid', () => {
    const warn = vi.fn();
    expect(resolveFormNotifyRecipients('not-an-email, also-bad', { warn })).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('does not warn when raw is empty', () => {
    const warn = vi.fn();
    expect(resolveFormNotifyRecipients('  ', { warn })).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('sanitizeSubjectFragment / isFormNotifySmtpConfigured', () => {
  it('strips control characters from subject fragments', () => {
    expect(sanitizeSubjectFragment('A\r\nB\0C')).toBe('A B C');
  });

  it('requires EMAIL_SMTP_HOST for intentional SMTP', () => {
    expect(isFormNotifySmtpConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isFormNotifySmtpConfigured({ EMAIL_SMTP_HOST: '  ' } as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(
      isFormNotifySmtpConfigured({
        EMAIL_SMTP_HOST: 'smtp.resend.com',
      } as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it('formats error codes without dumping bodies', () => {
    expect(formatNotifyErrorCode(Object.assign(new Error('x'), { code: 'EAUTH' }))).toBe(
      'Error:EAUTH',
    );
    expect(formatNotifyErrorCode(new Error('x'))).toBe('Error:unknown');
  });
});

describe('buildFormLeadEmail', () => {
  it('builds contact subject and escapes html body', () => {
    const message = buildContactLeadEmail({
      kind: 'contact-message',
      documentId: 'doc1',
      fullName: 'A <B>',
      email: 'a@example.com',
      message: 'Hello <script>\nLine 2',
      topic: 'event',
      sourceLocale: 'vi',
    }, restaurant);

    expect(message.subject).toContain('A <B>');
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.html).toContain('A &lt;B&gt;');
    expect(message.html).toContain('Hello &lt;script&gt;<br>Line 2');
    expect(message.html).toContain('href="mailto:a@example.com"');
    expect(message.html).toContain('Trả lời khách');
    expect(message.html).toContain('src="https://cdn.example.com/logo.png"');
    expect(message.text).toContain('Chủ đề: Sự kiện');
    expect(message.text).toContain('Hello <script>');
  });

  it('strips newlines from subject name fragments', () => {
    const message = buildContactLeadEmail({
      kind: 'contact-message',
      documentId: 'doc1',
      fullName: 'Evil\r\nBcc: attacker@example.com',
      message: 'hi',
      sourceLocale: 'vi',
    }, restaurant);
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.subject).toContain('Evil');
  });

  it('flags reservation overlap in subject from overlapCount', () => {
    const message = buildReservationLeadEmail({
      kind: 'reservation-request',
      documentId: 'doc2',
      fullName: 'Guest',
      phone: '090',
      preferredDate: '2026-08-20',
      preferredTime: '19:00',
      guestCount: 4,
      menuSelectionMode: 'later',
      sourceLocale: 'vi',
      overlapCount: 2,
    }, restaurant);

    expect(message.subject).toBe('[Salanca] Đặt bàn mới — Guest (trùng khung giờ: 2)');
    expect(message.text).toContain('Trùng khung giờ với 2 đơn khác');
    expect(message.html).toContain('Trùng khung giờ với 2 đơn khác');
  });

  const booking = {
    kind: 'reservation-request' as const,
    documentId: 'doc-internal-id',
    fullName: 'Guest',
    phone: '0900 555 0123',
    email: 'guest@example.com',
    preferredDate: '2026-12-26',
    preferredTime: '19:00',
    guestCount: 4,
    occasion: 'birthday',
    note: 'Near the window',
    menuSelectionMode: 'later',
    sourceLocale: 'en',
    overlapCount: 0,
  };

  it('writes the booking for staff without internal ids or slugs', () => {
    const { html, subject, text } = buildReservationLeadEmail(booking, restaurant);
    expect(subject).toBe('[Salanca] Đặt bàn mới — Guest');
    for (const part of ['19:00, 26/12/2026', '4 khách', 'Sinh nhật', 'Tiếng Anh', 'Near the window']) {
      expect(html).toContain(part);
      expect(text).toContain(part);
    }
    expect(html).toContain('href="tel:09005550123"');
    expect(html).not.toMatch(/doc-internal-id|birthday|Trùng khung giờ|đã chọn món/);
  });

  it('tells staff when the guest already picked dishes', () => {
    const email = buildReservationLeadEmail({ ...booking, menuSelectionMode: 'now' }, restaurant);
    expect(email.html).toContain('Khách đã chọn món');
  });

  it('keeps an unknown occasion as typed and drops an unusable phone link', () => {
    const { html } = buildReservationLeadEmail(
      { ...booking, occasion: 'Farewell', phone: '"><b>call me' },
      restaurant,
    );
    expect(html).toContain('Farewell');
    expect(html).not.toContain('tel:');
    expect(html).not.toContain('<b>call me');
  });

  it('builds contact notify payload without undefined keys', () => {
    expect(
      toContactLeadNotifyPayload('id1', {
        fullName: 'A',
        message: 'm',
        sourceLocale: 'vi',
        email: 'a@example.com',
      }),
    ).toEqual({
      kind: 'contact-message',
      documentId: 'id1',
      fullName: 'A',
      email: 'a@example.com',
      message: 'm',
      sourceLocale: 'vi',
    });
  });
});

describe('notifyFormLead', () => {
  it('skips when no recipients', async () => {
    const send = vi.fn();
    const result = await notifyFormLead({
      payload: {
        kind: 'contact-message',
        documentId: 'x',
        fullName: 'A',
        message: 'm',
        sourceLocale: 'vi',
      },
      recipients: [],
      restaurant,
      send,
      log: { info: vi.fn(), error: vi.fn() },
    });
    expect(result).toEqual({ sent: false });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends and absorbs delivery errors', async () => {
    const log = { info: vi.fn(), error: vi.fn() };
    const sendOk = vi.fn().mockResolvedValue(undefined);
    await expect(
      notifyFormLead({
        payload: {
          kind: 'contact-message',
          documentId: 'x',
          fullName: 'A',
          message: 'm',
          sourceLocale: 'vi',
        },
        recipients: ['ops@example.com'],
        restaurant,
        send: sendOk,
        log,
      }),
    ).resolves.toEqual({ sent: true });
    expect(log.info).toHaveBeenCalled();

    const sendFail = vi.fn().mockRejectedValue(Object.assign(new Error('smtp'), { code: 'EAUTH' }));
    await expect(
      notifyFormLead({
        payload: {
          kind: 'contact-message',
          documentId: 'x',
          fullName: 'A',
          message: 'm',
          sourceLocale: 'vi',
        },
        recipients: ['ops@example.com'],
        restaurant,
        send: sendFail,
        log,
      }),
    ).resolves.toEqual({ sent: false });
    expect(log.error).toHaveBeenCalledWith(
      'form lead notify failed',
      expect.objectContaining({ code: 'Error:EAUTH' }),
    );
  });
});
