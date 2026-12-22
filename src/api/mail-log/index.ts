import type { Core } from '@strapi/strapi';

import { createMailLogController } from './mail-log.controller';
import { ApiMailLogPermission, ApiMailLogRoute } from './mail-log.types';
import { createResendWebhookHandler } from './mail-log.webhook';

// Rows hold guest addresses and email content; resending mails guests again.
// Super Admin gets both, other roles only when the owner ticks them.
const MAIL_LOG_ACTIONS = [
  {
    section: 'settings',
    displayName: 'Xem nhật ký email (có email và nội dung gửi khách)',
    uid: 'mail-log.read',
    pluginName: 'admin',
    category: 'mail log',
    subCategory: 'viewer',
  },
  {
    section: 'settings',
    displayName: 'Gửi lại email từ nhật ký',
    uid: 'mail-log.retry',
    pluginName: 'admin',
    category: 'mail log',
    subCategory: 'viewer',
  },
] as const;

type MailLogRoleService = {
  resetSuperAdminPermissions(): Promise<void>;
};

export const registerMailLogPermissions = (strapi: Core.Strapi): void => {
  strapi.admin.services.permission.actionProvider.registerMany([...MAIL_LOG_ACTIONS]);
};

export const bootstrapMailLogPermissions = async (strapi: Core.Strapi): Promise<void> => {
  const roleService = strapi.admin.services.role as unknown as MailLogRoleService;
  await roleService.resetSuperAdminPermissions();
};

export const registerMailLogRoutes = (strapi: Core.Strapi): void => {
  const controller = createMailLogController(strapi);
  // Each route checks its permission with a policy.
  const secured = (...actions: ApiMailLogPermission[]) => ({
    policies: [
      'admin::isAuthenticatedAdmin',
      { name: 'admin::hasPermissions', config: { actions } },
    ],
  });
  const read = secured(ApiMailLogPermission.Read);
  // Resending to another address reveals the content, so it needs the read permission too.
  const retry = secured(ApiMailLogPermission.Read, ApiMailLogPermission.Retry);

  strapi.server.api('admin').routes([
    { method: 'GET', path: ApiMailLogRoute.List, handler: controller.list as never, config: read },
    { method: 'GET', path: ApiMailLogRoute.Detail, handler: controller.detail as never, config: read },
    { method: 'POST', path: ApiMailLogRoute.RetryBulk, handler: controller.retryBulk as never, config: retry },
    { method: 'POST', path: ApiMailLogRoute.Retry, handler: controller.retry as never, config: retry },
  ]);

  strapi.server.api('content-api').routes([
    {
      method: 'POST',
      path: '/webhooks/resend',
      handler: createResendWebhookHandler(strapi) as never,
      config: { auth: false, policies: [], middlewares: [] },
    },
  ]);
};
