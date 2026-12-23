# Resend transactional email (form lead notify)

Scope: SMTP transport for **staff notifications** when a public form lead is
created (`contact-message`, `reservation-request`). Pattern lifted from
Nhà Thật / BDS (`config/transactional-email.helper.ts` + Nodemailer provider).

Resend transports mail only. It is not a second CMS or booking system.

## Opt-in

| Condition | Behaviour |
| --- | --- |
| `EMAIL_SMTP_HOST` unset | Email plugin not configured; forms work; no mail. The Admin screen shows a red notice. |
| Host set, Admin settings never saved | Every kind notifies `FORM_NOTIFY_TO` (empty = no notify). |
| Host set, Admin settings saved | Each kind notifies its own list from **Email thông báo**. An empty list turns that kind off. `FORM_NOTIFY_TO` is used only for a kind added after the last save, or when the settings row cannot be read (logged as a warn). |

Delivery is **scheduled after** the public `201` response is prepared so SMTP
latency does not block the client. Failure is **logged**
(`form lead notify failed`) and **never** turns a create into an error.
Temporary failures are retried from the mail log (below). Invalid `FORM_NOTIFY_TO` (set but no valid
addresses) logs a warn and skips send.

## Production Resend profile

| Setting | Value |
| --- | --- |
| Host | `smtp.resend.com` only |
| Port | `587` or `2587` (STARTTLS) or `465` (implicit TLS) |
| User | always `resend` |
| Password | Resend API key (`re_...`) → `EMAIL_SMTP_KEY` |
| From / Reply-To | Must belong to `EMAIL_SENDER_DOMAIN` (verified in Resend). The verified domain is `salancarest.com.vn` (checked 2026-12-22); `salanca.com.vn` is rejected with `550 … domain is not verified` |

References: [Resend SMTP](https://resend.com/docs/send-with-smtp),
[API keys](https://resend.com/api-keys), [Domains](https://resend.com/domains).

## Local capture

```env
EMAIL_SMTP_HOST=localhost
EMAIL_SMTP_PORT=1025
EMAIL_FROM_NAME=Salanca
EMAIL_FROM_ADDRESS=no-reply@salanca.local
EMAIL_REPLY_TO=booking@salanca.local
FORM_NOTIFY_TO=you@example.com
```

Use Mailpit or similar on port 1025. Auth optional for capture.

## Dev against real Resend

Outside production, non-loopback hosts require:

```env
EMAIL_ALLOW_EXTERNAL_DELIVERY=true
EMAIL_SMTP_HOST=smtp.resend.com
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USER=resend
EMAIL_SMTP_KEY=re_...
EMAIL_SMTP_REQUIRE_TLS=true
EMAIL_SMTP_SECURE=false
```

## Guest reservation receipt

Always on once the SMTP settings above are configured (owner decision 2026-10-08, no
separate flag). When a guest leaves an email on the reservation form, they get a short
receipt in the language of the page they booked from (`sourceLocale`).

- The receipt says the request was **received, not confirmed**. Staff still call to confirm.
- From / Reply-To are `EMAIL_FROM_*` / `EMAIL_REPLY_TO`, so a guest reply reaches the booking inbox.
- Brand name, hotline and address come from the published `global-setting` in the guest's locale;
  missing values are left out.
- Sent after the 201 response; failures are logged with `documentId` and an error code only.
- Anyone can type another person's address into the form. Turnstile and the per-IP rate limit
  bound the volume; the only links are the restaurant's own phone and map, and there is no marketing copy.

## Email design

All emails share one frame (`src/domain/email-layout/email-layout.ts`): logo, blue title block, body,
footer. Guest emails also get call and directions buttons.

- Logo, brand name, hotline, address and map link come from the published `global-setting`. Missing
  values are left out. If the read fails, the email still goes out with the brand name only.
- The logo is linked, not attached, so it needs a public `https` URL (S3). A local upload is
  replaced by the brand name. The 500 px `small` size is used when it exists.
- Tables and inline styles only. Check Gmail and Outlook after a layout change.
- Callers pass plain text; the layout escapes it. Every email also has a plain text version.

## Staff recipients in Admin

Admin → **Cài đặt → Salanca → Email thông báo** (permission `admin::notification-settings.manage`) holds one list per
form kind: Đặt bàn (`reservation-request`) and Liên hệ (`contact-message`, newsletter included).
Max 10 addresses per kind. Stored in Strapi's core store (`plugin_salanca_notification-settings`),
not in content, so it is per environment and not part of the content release.

"Gửi thử" sends a sample to the **saved** list of that kind, at most once per 30 s (a failed send
does not start the wait). Before the first save the button is off; Lưu is always on so the env
default can be taken over unchanged. If `FORM_NOTIFY_TO` holds more than 10 addresses, the screen
warns and keeps the first 10. Each save writes one `notification_settings_update` audit row (no
addresses in the row).

## Mail log

Admin → **Nhật ký email**. `installMailLog` wraps the email provider's `send` at bootstrap, so
every email is recorded, whoever sends it. A failing log never blocks an email, and the caller
still gets the original error.

- **Content:** emails sent inside `withMailContext({ mailKind, … })` keep subject and body so they
  can be resent. Any other email is logged as `system` without subject or body and cannot be
  resent, because it may hold a reset link or a one-time code. Label every new email type.
- **Not sent:** a guest without an email, missing SMTP settings and an empty staff list are logged
  as `skipped` with the reason.
- **Automatic retry:** network errors, timeouts and SMTP 4xx, after 1, 5 and 25 minutes. SMTP 5xx
  and login errors are not retried. "Gửi thử" emails are never retried automatically. Automatic
  attempts share one `Resend-Idempotency-Key`.
- **"Gửi lại":** sends the stored content again. A corrected address creates a new row linked by
  `retryOf`. An email that may have arrived needs a confirmation first. Each resend writes a
  `mail_resend` audit row without addresses.
- **`unknown`:** the server stopped during a send. Not retried, because the email may have left.
- **Retention:** rows older than 90 days are deleted daily at 03:30 server time.
- Server logs carry log ids and error codes only, never addresses.

### Delivery results (Resend webhook)

Without it, "Đã gửi" only means Resend accepted the email. To see delivered / bounced / spam:

1. Resend → Webhooks → add `https://<backend-domain>/api/v1/webhooks/resend` with the events
   `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`,
   `email.failed`, `email.suppressed`.
2. Set `RESEND_WEBHOOK_SECRET` (`whsec_…`) on the backend and restart. Unset = the route returns 404.

Requests need a valid Svix signature at most 5 minutes old. Events are matched on the Resend email
id, then on `Message-ID`; an event that matches nothing logs a warning. Checked against real Resend
on 2026-12-22: the SMTP reply `250 <id>` is the Resend email id, so the log stores it at send time.
Resend replaces our `Message-ID`, so that fallback rarely matches. The Resend account also serves
other domains: events whose sender is not on the `EMAIL_FROM_ADDRESS` domain are ignored. A secret
shorter than 16 bytes (for example a bare `whsec_`) is refused. Receiving the webhook itself can
only be checked on a public URL.

`pnpm run smoke:mail-log` checks all of this against a non-production database and a fake SMTP
server on 127.0.0.1.

## Ownership (fill before launch)

| Area | Owner |
| --- | --- |
| Resend account / plan | TBD |
| Sender domain DKIM | TBD |
| Staff notification mailboxes (Admin → Email thông báo) | TBD |
| API key rotation | TBD |

## Code map

| Piece | Path |
| --- | --- |
| SMTP config | `config/transactional-email.helper.ts` |
| Plugin wire | `config/plugins.ts` (when host set) |
| Email frame, brand facts | `src/domain/email-layout/` |
| Message + parse recipients | `src/domain/form-intake/form-lead-notify.ts` |
| Strapi send adapter | `src/domain/form-intake/send-form-lead-notify.ts` |
| Guest messages | `src/domain/form-intake/reservation-confirmation-email.ts`, `reservation-confirmed-email.ts`, `reservation-guest-email.ts` |
| Guest receipt sender | `src/domain/form-intake/send-reservation-confirmation.ts` |
| Recipient settings (pure) | `src/domain/notification-settings/notification-settings.ts` |
| Recipient settings store | `src/domain/notification-settings/notification-settings.store.ts` |
| Mail log (send wrapper, retry, webhook rules) | `src/domain/mail-log/` |
| Mail log routes and webhook | `src/api/mail-log/` |
| Mail log screen | `src/admin/mail-log/` |
| Admin routes | `src/api/notification-settings/` |
| Admin screen | `src/admin/notification-settings/` |
