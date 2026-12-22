// A domain's refusal of a change, thrown from its apply inside the change transaction (ADR 0167 §3, DES-SSOT-P04
// §5.1): the transaction rolls back and the sender gets the status with { error }. It is an answer, not a fault,
// so it is never logged. 400: the change breaks a rule that needs the data to judge; 404: it names a record that does
// not exist; 409: it conflicts with the data. A refusal caused by one record may carry it as `conflict`, which the
// sender gets beside the error.

export type Conflict = Readonly<Record<string, unknown>>;

export class DomainRefusal extends Error {
  readonly status: 400 | 404 | 409;
  readonly error: string;
  readonly conflict?: Conflict;

  constructor(status: 400 | 404 | 409, error: string, conflict?: Conflict) {
    super(error);
    this.name = 'DomainRefusal';
    this.status = status;
    this.error = error;
    if (conflict !== undefined) this.conflict = conflict;
  }
}
