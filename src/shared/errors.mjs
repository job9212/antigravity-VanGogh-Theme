export const EXIT_CODES = Object.freeze({
  SUCCESS: 0,
  UNEXPECTED: 1,
  INVALID_ARGS: 2,
  VALIDATION_FAILED: 3,
  UNSUPPORTED_ENV: 4,
  EXTERNAL_CONFLICT: 5,
  OWNERSHIP_MISMATCH: 6,
  INSTALL_FAILED: 7,
  TIMEOUT: 8,
});

export class ThemeError extends Error {
  /**
   * @param {keyof typeof EXIT_CODES | string} code
   * @param {string} message
   * @param {object | undefined} [details]
   * @param {number | undefined} [exitCode]
   */
  constructor(code, message, details = undefined, exitCode = undefined) {
    super(message, details?.cause ? { cause: details.cause } : undefined);
    this.name = 'ThemeError';
    this.code = code;
    this.exitCode = exitCode ?? EXIT_CODES[code] ?? EXIT_CODES.UNEXPECTED;
    this.details = details;
  }
}
