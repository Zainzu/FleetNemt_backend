export class ErrorResponse {
  // Declared in this order so the JSON reads { success, statusCode, message, errorCode? }
  readonly success = false as const;
  readonly statusCode: number;
  readonly message: string | string[];
  /** Optional machine-readable code (e.g. EMAIL_NOT_VERIFIED); omitted from the JSON when not set. */
  readonly errorCode?: string;

  constructor(
    statusCode: number,
    message: string | string[],
    errorCode?: string,
  ) {
    this.statusCode = statusCode;
    this.message = message;
    this.errorCode = errorCode;
  }
}
