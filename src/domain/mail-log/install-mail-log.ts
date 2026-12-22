/**
 * Wires the mail log into Strapi. Every email, whoever sends it, goes through
 * `strapi.plugin('email').provider.send`, so wrapping that one function covers
 * the forms, the admin password reset and any plugin.
 */
import type { Core } from '@strapi/strapi';

import type { MailContext } from './mail-context';
import { createMailLogRuntime, errorCodeOf, type MailLogRuntime } from './mail-log.runtime';
import { createMailLogStore } from './mail-log.store';
import type { MailSkipReason, MailTransport } from './mail-log.types';

interface EmailPlugin {
  provider?: { send: MailTransport };
}

const runtimes = new WeakMap<Core.Strapi, MailLogRuntime>();

const RETRY_CRON = '* * * * *';
const RETENTION_CRON = '30 3 * * *';

/** Indexes for the list, the retry job and webhook matching (table comes from schema sync). */
export const MAIL_LOG_INDEX_STATEMENTS = [
  'CREATE INDEX IF NOT EXISTS mail_logs_logged_at_idx ON mail_logs (logged_at DESC)',
  'CREATE INDEX IF NOT EXISTS mail_logs_status_logged_at_idx ON mail_logs (mail_status, logged_at DESC)',
  "CREATE INDEX IF NOT EXISTS mail_logs_next_attempt_idx ON mail_logs (next_attempt_at) WHERE mail_status = 'retrying'",
  'CREATE INDEX IF NOT EXISTS mail_logs_message_id_idx ON mail_logs (message_id)',
  'CREATE INDEX IF NOT EXISTS mail_logs_provider_email_id_idx ON mail_logs (provider_email_id)',
] as const;

export const getMailLogRuntime = (strapi: Core.Strapi): MailLogRuntime | undefined =>
  runtimes.get(strapi);

export const recordSkippedMail = async (
  strapi: Core.Strapi,
  context: MailContext,
  reasonCode: MailSkipReason,
  recipients?: string,
): Promise<void> => {
  await getMailLogRuntime(strapi)?.recordSkipped(context, reasonCode, recipients);
};

export const installMailLog = async (strapi: Core.Strapi): Promise<void> => {
  const plugin = strapi.plugin('email') as EmailPlugin | undefined;
  const provider = plugin?.provider;
  if (!provider || typeof provider.send !== 'function' || runtimes.has(strapi)) {
    return;
  }

  // Indexes only make the log faster, so a failure here must not stop the server from starting.
  for (const statement of MAIL_LOG_INDEX_STATEMENTS) {
    try {
      await strapi.db.connection.raw(statement);
    } catch (error) {
      strapi.log.error('mail log index creation failed', { code: errorCodeOf(error as Error) });
    }
  }

  const settings = strapi.config.get<{ defaultFrom?: string; defaultReplyTo?: string }>(
    'plugin::email.settings',
    {},
  );
  const runtime = createMailLogRuntime({
    store: createMailLogStore(strapi),
    transport: provider.send.bind(provider),
    log: strapi.log,
    defaults: { from: settings?.defaultFrom, replyTo: settings?.defaultReplyTo },
  });
  runtimes.set(strapi, runtime);
  provider.send = runtime.send;

  const job = (name: string, run: () => Promise<number>) => async () => {
    try {
      const count = await run();
      if (count > 0) strapi.log.info(`mail log ${name} finished`, { count });
    } catch (error) {
      strapi.log.error(`mail log ${name} failed`, { code: errorCodeOf(error as Error) });
    }
  };
  strapi.cron.add({
    'mail-log.retry': { task: job('retry', runtime.runDue), options: { rule: RETRY_CRON } },
    'mail-log.retention': {
      task: job('retention', runtime.deleteExpired),
      options: { rule: RETENTION_CRON },
    },
  });
};
