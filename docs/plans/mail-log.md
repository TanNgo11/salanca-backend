# Mail log

Owner request 2026-12-22: know which emails were sent, which were not and why, with a retry button.

Status: implemented on `feat/mail-log`; automated checks and local smoke passed. Not deployed.

## Owner decisions

- Resend webhook included, so the log can show delivered and bounced emails.
- Automatic retry for temporary failures, plus a manual button.
- Rows are kept for 90 days.
- Super Admin only by default; both permissions can be granted to other roles.

How it works and how to operate it: [`../resend-email-operations.md`](../resend-email-operations.md#mail-log).

## Remaining

- [x] Real Resend, 2026-12-22: the confirmation email was delivered to the owner and the
      `bounced@resend.dev` email bounced; both ids in the log match Resend.
- [ ] After deploy: create the Resend webhook and check that a row turns to delivered / bounced.
- [ ] Owner UAT of the Admin screen.
- [x] Release rehearsal in production mode on a copy of the 2026-12-22 production data: upgrade,
      rollback and upgrade again. Public API and existing rows unchanged.
- [ ] Deploy (additive table, no data migration). Rollback = previous code; Strapi then drops
      `mail_logs`, so the log history is lost but nothing else.
