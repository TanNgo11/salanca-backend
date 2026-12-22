/**
 * Mail log smoke: real Strapi + PostgreSQL, fake SMTP on 127.0.0.1 (nothing leaves
 * this machine). Creates and removes its own reservations, log rows and admin users.
 *
 * Usage: pnpm run smoke:mail-log   (use a non-production database)
 */
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';

const SMTP_PORT = 2525;
const WEBHOOK_KEY = randomBytes(24).toString('base64');
Object.assign(process.env, {
  PORT: process.env.MAIL_LOG_SMOKE_PORT ?? '1346',
  EMAIL_SMTP_HOST: '127.0.0.1',
  EMAIL_SMTP_PORT: String(SMTP_PORT),
  EMAIL_SMTP_SECURE: 'false',
  EMAIL_SMTP_REQUIRE_TLS: 'false',
  EMAIL_SMTP_USER: '',
  EMAIL_SMTP_KEY: '',
  EMAIL_FROM_ADDRESS: 'no-reply@example.com',
  FORM_NOTIFY_TO: 'staff@example.com',
  RESEND_WEBHOOK_SECRET: `whsec_${WEBHOOK_KEY}`,
  RESERVATION_RATE_LIMIT_MAX: '50',
  TURNSTILE_SECRET_KEY: '',
  CMS_WEBHOOK_URL: '',
  CMS_WEBHOOK_SECRET: '',
});

const { loadStrapiApp } = await import('./lib/strapi-load.mjs');
const { startFakeSmtp } = await import('./lib/fake-smtp.mjs');

assert.notEqual(process.env.NODE_ENV, 'production', 'refusing to run with NODE_ENV=production');

const base = `http://127.0.0.1:${process.env.PORT}`;
const prefix = process.env.API_REST_PREFIX ?? '/api/v1';
const run = randomBytes(4).toString('hex');
const guest = (name) => `${name}-${run}@example.com`;
const smtpOptions = {
  port: SMTP_PORT,
  replyFor: (recipient) =>
    recipient.startsWith('wrong-') ? '550 5.1.1 No such user here' : undefined,
};

let smtp = await startFakeSmtp(smtpOptions);
const app = await loadStrapiApp();
const db = app.db.connection;
const require = createRequire(import.meta.url);
const { getMailLogRuntime } = require(
  path.join(app.dirs.dist.root, 'src/domain/mail-log/install-mail-log.js'),
);
const createdUserIds = [];
const createdRoleIds = [];
const reservationIds = [];
const startedAt = new Date();

const call = async (url, { token, method = 'GET', body, headers = {} } = {}) => {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: typeof body === 'string' ? body : body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};

const waitFor = async (label, check) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out: ${label}`);
};

const rowsOf = (documentId) =>
  db('mail_logs').where('related_document_id', documentId).orderBy('id');
const settled = (documentId, count) =>
  waitFor(`${count} settled log rows`, async () => {
    const rows = await rowsOf(documentId);
    return rows.length >= count && rows.every((row) => row.mail_status !== 'sending') ? rows : null;
  });
const byKind = (rows, kind) => rows.find((row) => row.mail_kind === kind);
const inboxOf = (address) => smtp.messages.filter((m) => m.recipients.includes(address)).length;

const reserve = async (email) => {
  const { status, body } = await call(`${prefix}/reservation-requests`, {
    method: 'POST',
    body: {
      data: {
        fullName: 'Mail Log Smoke',
        phone: '0901000009',
        ...(email ? { email } : {}),
        preferredDate: '2030-07-15',
        preferredTime: `19:00-${run}`,
        guestCount: 2,
        menuSelectionMode: 'later',
        sourceLocale: 'vi',
      },
    },
  });
  assert.equal(status, 201, JSON.stringify(body));
  reservationIds.push(body.data.documentId);
  return body.data.documentId;
};

const adminToken = async (label, roleId) => {
  const email = guest(label);
  const password = `Aa1!${randomBytes(12).toString('hex')}`;
  const user = await app
    .service('admin::user')
    .create({ firstname: label, email, password, isActive: true, roles: [roleId] });
  createdUserIds.push(user.id);
  const { status, body } = await call('/admin/login', { method: 'POST', body: { email, password } });
  assert.equal(status, 200, 'admin login');
  return body.data.token ?? body.data.accessToken;
};

const webhook = (event, id, { signature } = {}) => {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac('sha256', Buffer.from(WEBHOOK_KEY, 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');
  return call(`${prefix}/webhooks/resend`, {
    method: 'POST',
    body,
    headers: {
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': signature ?? `v1,${digest}`,
    },
  });
};

const pass = (label) => console.log(`ok - ${label}`);

try {
  const pending = await db('mail_logs').where('mail_status', 'retrying').count({ n: '*' }).first();
  assert.equal(Number(pending.n), 0, 'database has emails waiting for a retry; use a test database');
  await app.start();

  const superAdmin = await app.service('admin::role').getSuperAdmin();
  const token = await adminToken('boss', superAdmin.id);
  const plainRole = await app
    .service('admin::role')
    .create({ name: `Mail log smoke ${run}`, description: 'temporary' });
  createdRoleIds.push(plainRole.id);
  const plainToken = await adminToken('staff', plainRole.id);

  const good = await reserve(guest('good'));
  const received = await settled(good, 2);
  assert.equal(byKind(received, 'reservation-received').mail_status, 'sent');
  assert.equal(byKind(received, 'reservation-staff').mail_status, 'sent');
  assert.equal(inboxOf(guest('good')), 1);
  pass('booking logs the guest and staff emails');

  const confirm = await call(`/reservation-inbox/${good}/status`, {
    token,
    method: 'POST',
    body: { status: 'confirmed' },
  });
  assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
  const confirmed = byKind(await settled(good, 3), 'reservation-confirmed');
  assert.equal(confirmed.mail_status, 'sent');
  assert.equal(inboxOf(guest('good')), 2);
  pass('confirming a booking sends and logs the confirmation email');

  const anonymous = byKind(await settled(await reserve(), 2), 'reservation-received');
  assert.deepEqual([anonymous.mail_status, anonymous.reason_code], ['skipped', 'no_recipient_email']);
  pass('booking without email is logged as skipped');

  const wrong = byKind(await settled(await reserve(guest('wrong')), 2), 'reservation-received');
  assert.deepEqual([wrong.mail_status, wrong.reason_code], ['failed', 'recipient_rejected']);
  assert.match(wrong.reason_detail, /550 5\.1\.1 No such user here/);
  assert.equal(wrong.next_attempt_at, null);
  pass('permanent rejection keeps the server reply and is not retried');

  const fixed = await call(`/mail-log/${wrong.log_id}/retry`, {
    token,
    method: 'POST',
    body: { recipient: guest('fixed') },
  });
  assert.equal(fixed.body?.data?.sent, true, JSON.stringify(fixed.body));
  const copy = await call(`/mail-log/${fixed.body.data.logId}`, { token });
  assert.equal(copy.body.data.retryOf, wrong.log_id);
  assert.match(copy.body.data.timeline[0].actor, /^boss /);
  assert.equal(inboxOf(guest('fixed')), 1);
  const audits = await waitFor('audit row', async () => {
    const rows = await db('audit_events').where('target_document_id', fixed.body.data.logId);
    return rows.length > 0 && rows;
  });
  assert.equal(audits[0].action, 'mail_resend');
  assert.equal(JSON.stringify(audits).includes(guest('fixed')), false, 'no address in the audit log');
  pass('retry to a corrected address creates a linked email and an audit row');

  await smtp.stop();
  const offline = await reserve(guest('offline'));
  const waiting = byKind(await settled(offline, 2), 'reservation-received');
  assert.deepEqual([waiting.mail_status, waiting.reason_code], ['retrying', 'connection_failed']);
  const waitMs = new Date(waiting.next_attempt_at).getTime() - Date.now();
  assert.ok(waitMs > 0 && waitMs <= 60_000, `first retry is due within a minute, got ${waitMs}`);
  smtp = await startFakeSmtp(smtpOptions);
  await db('mail_logs')
    .where('related_document_id', offline)
    .update({ next_attempt_at: new Date(Date.now() - 1000) });
  const runtime = getMailLogRuntime(app);
  await Promise.all(Array.from({ length: 5 }, () => runtime.runDue()));
  assert.equal(byKind(await settled(offline, 2), 'reservation-received').mail_status, 'sent');
  assert.equal(inboxOf(guest('offline')), 1, 'parallel retry jobs must send once');
  pass('mail server outage is retried automatically, once, by parallel jobs');

  const [clickA, clickB] = await Promise.all(
    [1, 2].map(() =>
      call(`/mail-log/${confirmed.log_id}/retry`, {
        token,
        method: 'POST',
        body: { confirmed: true },
      }),
    ),
  );
  assert.equal([clickA, clickB].filter(({ status }) => status === 200).length >= 1, true);
  const unconfirmed = await call(`/mail-log/${confirmed.log_id}/retry`, {
    token,
    method: 'POST',
    body: {},
  });
  assert.equal(unconfirmed.status, 409);
  pass('resending an email that may have arrived needs a confirmation');

  const target = await db('mail_logs').where('log_id', confirmed.log_id).first();
  const event = (type, extra = {}) => ({
    type,
    created_at: new Date().toISOString(),
    data: { email_id: target.provider_email_id, ...extra },
  });
  const statusOf = async () =>
    (await db('mail_logs').where('log_id', confirmed.log_id).first()).mail_status;
  assert.equal((await webhook(event('email.delivered'), 'e1', { signature: 'v1,bad' })).status, 401);
  assert.equal(await statusOf(), 'sent');
  assert.equal((await webhook(event('email.delivered'), `${run}-1`)).status, 200);
  assert.equal((await webhook(event('email.delivered'), `${run}-1`)).status, 200);
  assert.equal((await webhook(event('email.delivery_delayed'), `${run}-2`)).status, 200);
  assert.equal(await statusOf(), 'delivered');
  const bounce = { bounce: { type: 'Permanent', message: 'Mailbox does not exist' } };
  assert.equal((await webhook(event('email.bounced', bounce), `${run}-3`)).status, 200);
  assert.equal(await statusOf(), 'bounced');
  const tracked = await call(`/mail-log/${confirmed.log_id}`, { token });
  assert.equal(tracked.body.data.timeline.filter((e) => e.type === 'provider').length, 3);
  pass('signed webhooks update the status; bad, repeated and late ones do not');

  await app.plugin('email').service('email').send({
    to: guest('reset'),
    subject: `Code ${run}`,
    text: `secret link ${run}`,
  });
  const [system] = await db('mail_logs').where('recipients', guest('reset'));
  assert.deepEqual([system.mail_kind, system.subject, system.body_text], ['system', null, null]);
  assert.equal(
    (await call(`/mail-log/${system.log_id}/retry`, { token, method: 'POST', body: {} })).status,
    409,
  );
  pass('unlabelled emails keep no content and cannot be resent');

  const list = await call(`/mail-log?group=skipped&search=`, { token });
  assert.equal(list.status, 200);
  assert.ok(list.body.data.items.every((item) => item.status === 'skipped'));
  assert.equal(list.body.data.total, list.body.data.counts.skipped);
  const found = await call(`/mail-log?search=${encodeURIComponent(guest('good'))}`, { token });
  assert.equal(found.body.data.total, 2);
  for (const [url, method] of [
    ['/mail-log', 'GET'],
    [`/mail-log/${wrong.log_id}`, 'GET'],
    [`/mail-log/${wrong.log_id}/retry`, 'POST'],
    ['/mail-log/retry-bulk', 'POST'],
  ]) {
    const body = method === 'POST' ? {} : undefined;
    assert.equal((await call(url, { token: plainToken, method, body })).status, 403, url);
    assert.equal((await call(url, { method, body })).status, 401, url);
  }
  pass('list filters work; other roles get 403, visitors 401');

  const retryRole = await app
    .service('admin::role')
    .create({ name: `Mail log retry smoke ${run}`, description: 'temporary' });
  createdRoleIds.push(retryRole.id);
  await app
    .service('admin::role')
    .assignPermissions(retryRole.id, [{ action: 'admin::mail-log.retry', subject: null }]);
  const retryOnlyToken = await adminToken('retryonly', retryRole.id);
  const elsewhere = await call(`/mail-log/${wrong.log_id}/retry`, {
    token: retryOnlyToken,
    method: 'POST',
    body: { recipient: guest('elsewhere') },
  });
  assert.equal(elsewhere.status, 403, 'resending needs the read permission too');
  assert.equal(inboxOf(guest('elsewhere')), 0);
  assert.equal((await call(`${prefix}/mail-logs`, {})).status, 404, 'no public API');
  const uid = 'api::mail-log.mail-log';
  assert.equal(
    (await call(`/content-manager/collection-types/${uid}`, { token: plainToken })).status,
    403,
  );
  pass('content cannot leak through resend, the public API or the Content Manager');

  await db('mail_logs')
    .where('log_id', system.log_id)
    .update({ logged_at: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000) });
  await db('mail_logs')
    .where('log_id', wrong.log_id)
    .update({
      mail_status: 'sending',
      attempt_started_at: new Date(Date.now() - 11 * 60 * 1000),
    });
  await runtime.runDue();
  await runtime.deleteExpired();
  assert.equal(await db('mail_logs').where('log_id', system.log_id).first(), undefined);
  const stuck = await db('mail_logs').where('log_id', wrong.log_id).first();
  assert.deepEqual([stuck.mail_status, stuck.reason_code], ['unknown', 'interrupted']);
  pass('old rows are deleted and interrupted sends are flagged');

  console.log('Mail log smoke passed.');
} finally {
  await db('mail_logs').where('logged_at', '>=', startedAt).delete();
  for (const documentId of reservationIds) {
    await app
      .documents('api::reservation-request.reservation-request')
      .delete({ documentId })
      .catch(() => undefined);
  }
  // Direct delete: the service refuses to remove the last super admin of an empty database.
  await app.db.query('admin::user').deleteMany({ where: { id: { $in: createdUserIds } } });
  if (createdRoleIds.length) await app.service('admin::role').deleteByIds(createdRoleIds);
  await app.destroy();
  await smtp.stop();
}
