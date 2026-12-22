import type { Core } from '@strapi/strapi';

import { toAdminAuditActor } from '../../domain/audit/admin-audit-actor';
import {
  writeAdminAuditForCurrentRequest,
  type AdminAuditRequestState,
} from '../../domain/audit/admin-audit-request';
import { AuditAction, AuditTargetType } from '../../domain/audit/audit-event.types';
import { errorCodeOf } from '../../domain/mail-log/mail-log.runtime';
import { MailLogError } from './mail-log.error';
import {
  parseBulkRetryBody,
  parseLogId,
  parseMailLogListQuery,
  parseRetryBody,
  type RetryBody,
  type RetryBulkBody,
} from './mail-log.query';
import { createMailLogService } from './mail-log.service';
import type { ApiMailLogDetail, ApiMailLogListResult } from './mail-log.types';

type ResponseData =
  | ApiMailLogListResult
  | ApiMailLogDetail
  | { sent: boolean; logId: string }
  | { queued: number };

export interface MailLogRequestContext {
  params?: { logId?: string };
  query?: Record<string, string>;
  request?: { body?: RetryBody & RetryBulkBody };
  state?: AdminAuditRequestState;
  body?: { data: ResponseData };
  badRequest(message: string): void;
  notFound(message: string): void;
  conflict(message: string): void;
  internalServerError(message: string): void;
}

export const createMailLogController = (strapi: Core.Strapi) => {
  const service = createMailLogService(strapi);

  const respond = async (
    context: MailLogRequestContext,
    run: () => Promise<ResponseData>,
  ): Promise<void> => {
    try {
      context.body = { data: await run() };
    } catch (error) {
      if (error instanceof MailLogError) {
        if (error.kind === 'not_found') context.notFound(error.vietnameseMessage);
        else if (error.kind === 'conflict') context.conflict(error.vietnameseMessage);
        else context.badRequest(error.vietnameseMessage);
        return;
      }
      strapi.log.error('Mail log request failed.', { code: errorCodeOf(error as Error) });
      context.internalServerError('Không thể tải nhật ký email lúc này. Vui lòng thử lại sau.');
    }
  };

  const actorOf = (context: MailLogRequestContext): string | undefined =>
    toAdminAuditActor(context.state?.user)?.label;

  /** The audit row names the log entry only, never the recipient. */
  const audit = (targetDocumentId?: string): void =>
    writeAdminAuditForCurrentRequest(strapi, {
      action: AuditAction.MailResend,
      eventName: 'mail-log.retry',
      targetDocumentId,
      targetLabel: 'Nhật ký email',
      targetType: AuditTargetType.Mail,
    });

  return {
    list: (context: MailLogRequestContext) =>
      respond(context, () => service.list(parseMailLogListQuery(context.query))),

    detail: (context: MailLogRequestContext) =>
      respond(context, () => service.detail(parseLogId(context.params?.logId))),

    retry: (context: MailLogRequestContext) =>
      respond(context, async () => {
        const logId = parseLogId(context.params?.logId);
        const result = await service.retry(logId, {
          ...parseRetryBody(context.request?.body),
          actor: actorOf(context),
        });
        audit(result.logId);
        return result;
      }),

    retryBulk: (context: MailLogRequestContext) =>
      respond(context, async () => {
        const logIds = parseBulkRetryBody(context.request?.body);
        const result = await service.retryBulk(logIds, actorOf(context));
        if (result.queued > 0) audit();
        return result;
      }),
  };
};
