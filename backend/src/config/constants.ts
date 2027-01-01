/** Versioned API prefix. All business APIs live under this path. */
export const API_PREFIX = '/api/v1';

/** Platform-operator tokens: a separate audience and a shorter lifetime than tenant sessions. */
export const PLATFORM_TOKEN_TTL = '8h';
export const PLATFORM_AUDIENCE = 'storepilot-admin';
