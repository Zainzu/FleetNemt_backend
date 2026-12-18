export class ErrorResponse {
  // Declared in this order so the JSON reads { success, statusCode, message }
  readonly success = false as const;
  readonly statusCode: number;
  readonly message: string | string[];

  constructor(statusCode: number, message: string | string[]) {
    this.statusCode = statusCode;
    this.message = message;
  }
}
