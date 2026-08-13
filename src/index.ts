// Public API for @seedance/sdk.

export { Seedance25, buildContent25 } from './client-2-5.js'
export type { SeedanceJob25 } from './client-2-5.js'

export { Seedance20, buildContent20 } from './client-2-0.js'
export type { SeedanceJob20 } from './client-2-0.js'

// Isomorphic 2.5 surface (types + pure validators). Safe in browser or node.
export {
  AUTO_DURATION_25,
  CAPS_25,
  MAX_DURATION_25,
  MIN_DURATION_25,
  NATIVE_LANGUAGES_25,
  REF_ROLES_25,
  SEEDANCE_25_DIMS,
  OMNI_TASK_TYPES_25,
  SEEDANCE_25_MODEL_ID,
  SEEDANCE_25_OUTPUT_FORMATS,
  SEEDANCE_25_RATIOS,
  SEEDANCE_25_RESOLUTIONS,
  SeedanceValidationError,
  classifyTask25,
  kindForRole,
  omniTaskTypeFor,
  validate25,
} from './validator-2-5.js'
export type {
  OmniTaskType25,
  RefKind25,
  RefRole25,
  SeedanceOutputFormat25,
  SeedanceRatio25,
  SeedanceRef25,
  SeedanceResolution25,
  SeedanceTaskInput25,
  TaskType25,
} from './validator-2-5.js'

// Isomorphic 2.0 surface.
export {
  AUTO_DURATION_20,
  CAPS_20,
  MAX_DURATION_20,
  MIN_DURATION_20,
  REF_ROLES_20,
  SEEDANCE_20_FAST_MINI_RESOLUTIONS,
  SEEDANCE_20_FAST_MODEL_ID,
  SEEDANCE_20_MINI_MODEL_ID,
  SEEDANCE_20_MODEL_ID,
  SEEDANCE_20_RATIOS,
  SEEDANCE_20_RESOLUTIONS,
  SeedanceValidationError20,
  kindForRole20,
  validate20,
} from './validator-2-0.js'
export type {
  RefKind20,
  RefRole20,
  SeedanceRatio20,
  SeedanceRef20,
  SeedanceResolution20,
  SeedanceTaskInput20,
} from './validator-2-0.js'

// HTTP surface (advanced use / custom transports / test doubles).
export { HttpClient, HttpError, defaultShouldRetry, withRetry } from './http.js'
export type { HttpClientConfig, RetryOptions } from './http.js'

// Shared task/status types.
export { TERMINAL_STATUSES } from './types.js'
export type { SeedanceClientConfig, SeedanceStatus, WaitOptions } from './types.js'
