import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { signResendWebhook } from '../../domain/mail-log/resend-webhook';
import { createResendWebhookHandler, type ResendWebhookContext } from './mail-log.webhook';

const applyProviderEvent = vi.fn();
vi.mock('../../domain/mail-log/install-mail-log', () => ({
  getMailLogRuntime: () => ({ applyProviderEvent }),
}));

const SECRET = `whsec_${Buffer.from('test-secret-of-24-bytes!').toString('base64')}`;
const log = { warn: vi.fn(), error: vi.fn() };
const handler = createResendWebhookHandler({ log } as never);

const call = async (
  options: {
    type?: string;
    ageSeconds?: number;
    signature?: string;
    tamper?: boolean;
    from?: string;
    secret?: string;
  } = {},
): Promise<number> => {
  const raw = JSON.stringify({
    type: options.type ?? 'email.delivered',
    created_at: new Date(Date.now() - (options.ageSeconds ?? 0) * 1000).toISOString(),
    data: { email_id: 'e1', from: options.from },
  });
  const timestamp = String(Math.floor(Date.now() / 1000) - (options.ageSeconds ?? 0));
  const headers: Record<string, string> = {
    'svix-id': 'msg_1',
    'svix-timestamp': timestamp,
    'svix-signature':
      options.signature ?? `v1,old v1,${signResendWebhook(options.secret ?? SECRET, 'msg_1', timestamp, raw)}`,
  };
  const context: ResendWebhookContext = {
    status: 0,
    get: (name) => headers[name] ?? '',
    request: {
      body: {
        ...JSON.parse(raw),
        [Symbol.for('unparsedBody')]: options.tamper ? `${raw} ` : raw,
      },
    },
  };
  await handler(context);
  return context.status;
};

describe('Resend webhook', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET);
    applyProviderEvent.mockReset().mockResolvedValue('applied');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is hidden until the secret is set', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '');
    await expect(call()).resolves.toBe(404);
  });

  it('accepts a signed event, also during key rotation', async () => {
    await expect(call()).resolves.toBe(200);
    expect(applyProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 'msg_1', providerEmailId: 'e1' }),
    );
  });

  it.each([
    ['a wrong signature', { signature: 'v1,AAAA' }],
    ['a changed body', { tamper: true }],
    ['an old timestamp', { ageSeconds: 6 * 60 }],
    ['a missing signature', { signature: '' }],
  ])('rejects %s', async (_label, options) => {
    await expect(call(options)).resolves.toBe(401);
    expect(applyProviderEvent).not.toHaveBeenCalled();
  });

  it('ignores events of other domains in the same Resend account', async () => {
    vi.stubEnv('EMAIL_FROM_ADDRESS', 'no-reply@salanca.test');
    await expect(call({ from: 'Other <hi@other.test>' })).resolves.toBe(200);
    await expect(call({ from: 'hi@salanca.test.evil.test' })).resolves.toBe(200);
    expect(applyProviderEvent).not.toHaveBeenCalled();
    await expect(call({ from: 'Salanca <no-reply@SALANCA.test>' })).resolves.toBe(200);
    expect(applyProviderEvent).toHaveBeenCalledTimes(1);
  });

  it.each(['whsec_', 'whsec_short'])('refuses the unusable secret %s', async (secret) => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', secret);
    await expect(call({ secret })).resolves.toBe(401);
  });

  it('asks for a retry when the database fails, without logging the statement', async () => {
    const error = Object.assign(new Error('update mail_logs guest@example.com'), { code: '57P01' });
    applyProviderEvent.mockRejectedValue(error);
    await expect(call()).resolves.toBe(503);
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('guest@example.com');
  });

  it('accepts and drops events it does not track', async () => {
    await expect(call({ type: 'email.opened' })).resolves.toBe(200);
    expect(applyProviderEvent).not.toHaveBeenCalled();
  });

  it('asks Resend to retry a fresh event that matches nothing yet, but not an old one', async () => {
    applyProviderEvent.mockResolvedValue('unmatched');
    await expect(call()).resolves.toBe(503);
    await expect(call({ ageSeconds: 180 })).resolves.toBe(200);
  });
});
