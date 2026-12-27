import Schema from '@deepseek-ai/schemastery';

export const SETTINGS_NAMESPACE = 'model-update';
export const PI_AI_NAMESPACE = 'llm-pi-ai';

const HiddenModel = Schema.object({
  providerId: Schema.string(),
  protocol: Schema.string().default(''),
  modelId: Schema.string(),
  reason: Schema.string().default(''),
  hiddenAt: Schema.string().default('')
});

const DeletedModel = Schema.object({
  host: Schema.string(),
  apiKeyEnv: Schema.string().default(''),
  modelId: Schema.string()
});

const ModelGroup = Schema.object({
  host: Schema.string(),
  apiKeyEnv: Schema.string().default(''),
  protocol: Schema.string().default(''),
  name: Schema.string(),
  providerId: Schema.string().default(''),
  providerBacked: Schema.boolean().default(false),
  planned: Schema.boolean().default(false),
  color: Schema.string().default('#5b8def'),
  modelIds: Schema.array(Schema.string()).default([]),
  disabled: Schema.boolean().default(false)
});

const UpstreamModel = Schema.object({
  id: Schema.string(),
  name: Schema.string().default('')
});

const UpstreamSnapshot = Schema.object({
  host: Schema.string(),
  apiKeyEnv: Schema.string().default(''),
  fetchedAt: Schema.string().default(''),
  models: Schema.array(UpstreamModel).default([])
});

const ModelState = Schema.object({
  providerId: Schema.string(),
  protocol: Schema.string().default(''),
  modelId: Schema.string(),
  availability: Schema.union(['available', 'removed', 'unknown']).default('available')
});

/** User-owned settings for the first settings-page milestone. */
export const Config = Schema.object({
  organizationHabit: Schema.string().default('').volatile(),
  newModelPolicy: Schema.union(['review', 'hide']).default('review').volatile(),
  removedModelPolicy: Schema.union(['keep', 'review']).default('keep').volatile(),
  hiddenModels: Schema.array(HiddenModel).default([]).volatile(),
  deletedModels: Schema.array(DeletedModel).default([]).volatile(),
  modelGroups: Schema.array(ModelGroup).default([]).volatile(),
  modelStates: Schema.array(ModelState).default([]).volatile(),
  upstreamSnapshots: Schema.array(UpstreamSnapshot).default([]).volatile(),
  aiProvider: Schema.string().default('deepseek-official').volatile(),
  aiModel: Schema.string().default('deepseek-flash').volatile()
});

export { bindGroups, groupIdentity, hiddenKey, modelKey, normalizeDeletedModels, normalizeGroups, normalizeHiddenModels, normalizeModelStates, providerModels } from './model-update-data.js';
