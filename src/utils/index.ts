// HTTP utilities
export {
  createHttpClient,
  formatHttpError,
  isHttpStatus,
  isClientError,
  isServerError,
  isNetworkError,
  extractResponseData,
  withTimeout,
} from './http.js';

// Environment validation
export { validateEnvironment } from './env.js';
export type { EnvValidationResult, EnvValidationOptions } from './env.js';

// Error explanations
export { explainError, formatHelpfulError } from './errors.js';
export type { ErrorContext, ExplainedError } from './errors.js';

// Request cache with TTL + deduplication
export { RequestCache } from './RequestCache.js';
export type { RequestCacheOptions } from './RequestCache.js';

// Re-export types
export type { HttpClientConfig, RetryConfig } from '../types/http.types.js';
