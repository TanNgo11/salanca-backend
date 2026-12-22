/**
 * Labels the emails sent inside `run`, so the mail log knows what they are.
 * An email sent without a label is treated as sensitive (password reset, OTP):
 * the log keeps its outcome but not its subject or body.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import type { MailKind } from './mail-log.types';

export interface MailContext {
  mailKind: Exclude<MailKind, 'system'>;
  relatedUid?: string;
  relatedDocumentId?: string;
  /** Let the retry job resend it after a temporary failure. */
  autoRetry: boolean;
}

const storage = new AsyncLocalStorage<MailContext>();

export const currentMailContext = (): MailContext | undefined => storage.getStore();

export const withMailContext = <T>(context: MailContext, run: () => Promise<T>): Promise<T> =>
  storage.run(context, run);
