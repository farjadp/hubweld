/** Shared password rules for every endpoint that sets a password. */
export const PASSWORD_MIN = 10;
/** Bounds bcrypt work; bcrypt only reads the first 72 bytes. */
export const PASSWORD_MAX = 128;
export const PASSWORD_MIN_MESSAGE = `Use at least ${PASSWORD_MIN} characters for your password.`;
