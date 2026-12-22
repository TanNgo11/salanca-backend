import { describe, expect, it } from 'vitest';

import { classifyMailFailure } from './mail-failure';

describe('classifyMailFailure', () => {
  it.each([
    [{ code: 'ESOCKET', message: 'connect ECONNREFUSED' }, 'connection_failed', true],
    [{ code: 'EDNS', message: 'getaddrinfo ENOTFOUND' }, 'connection_failed', true],
    [{ code: 'ETIMEDOUT', message: 'Greeting never received' }, 'timeout', true],
    [{ code: 'EAUTH', responseCode: 535, response: '535 Invalid key' }, 'auth_failed', false],
    [{ code: 'EMESSAGE', responseCode: 451, response: '451 Try later' }, 'temporary_server_error', true],
    [{ code: 'EMESSAGE', responseCode: 450, response: '450 Too many requests' }, 'rate_limited', true],
    [{ code: 'EMESSAGE', responseCode: 550, response: '550 Daily quota exceeded' }, 'quota_exceeded', false],
    [{ code: 'EMESSAGE', responseCode: 550, response: '550 domain is not verified' }, 'sender_rejected', false],
    [{ code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO', response: '550 No such user' }, 'recipient_rejected', false],
    [{ code: 'EENVELOPE', message: 'No recipients defined' }, 'recipient_rejected', false],
    [{ code: 'EMESSAGE', responseCode: 554, response: '554 Rejected' }, 'message_rejected', false],
    [{ message: 'boom' }, 'unexpected_error', false],
    [undefined, 'unexpected_error', false],
  ])('maps %o', (error, reasonCode, transient) => {
    expect(classifyMailFailure(error)).toMatchObject({ reasonCode, transient });
  });

  it('keeps the reply of the server, not the generic Nodemailer message', () => {
    const failure = classifyMailFailure({
      code: 'EMESSAGE',
      message: 'Message failed',
      response: '550 The exact reason',
    });
    expect(failure.detail).toBe('550 The exact reason');
  });
});
