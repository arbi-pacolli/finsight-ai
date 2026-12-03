/** Expected, user-actionable domain validation. Never wrap provider/SQL errors here. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}
