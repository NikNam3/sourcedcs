// A domain's refusal of a change, thrown from its apply inside the change transaction (ADR 0167 §3, DES-SSOT-P04
// §5.1): the transaction rolls back and the sender gets the status with { error }. It is an answer, not a fault,
// so it is never logged. 404: the change names a record that does not exist; 409: it conflicts with the data.

export class DomainRefusal extends Error {
  readonly status: 404 | 409;
  readonly error: string;

  constructor(status: 404 | 409, error: string) {
    super(error);
    this.name = 'DomainRefusal';
    this.status = status;
    this.error = error;
  }
}
