/**
 * Shared test fixtures.
 *
 * Keep fixtures small and composable. Prefer returning plain objects or
 * functions over building deep mock hierarchies — tests should remain readable.
 */

export { createMockHttpClient, createMockAxios, type MockHttpClient } from './http.js';
export { createContractHttpClient, type ContractHttpClient } from './contract-http.js';
export { createMockVarkenConfig, createMockGlobalConfig } from './config.js';
export { loggerMock } from './logger.js';
