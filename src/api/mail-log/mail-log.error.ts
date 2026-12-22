export type MailLogErrorKind = 'bad_request' | 'not_found' | 'conflict';

export class MailLogError extends Error {
  constructor(
    readonly kind: MailLogErrorKind,
    technicalMessage: string,
    readonly vietnameseMessage: string,
  ) {
    super(technicalMessage);
    this.name = 'MailLogError';
  }
}
