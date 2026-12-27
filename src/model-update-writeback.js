import {
  normalizeDeletedModels,
  normalizeGroups,
  normalizeHiddenModels,
  normalizeSnapshots,
  providerHost,
  snapshotKey
} from './model-update-data.js';

const subscriptionKey = (host, apiKeyEnv) => `${host || ''}\u0000${apiKeyEnv || ''}`;
const faceKey = (host, apiKeyEnv, protocol) => `${host || ''}\u0000${apiKeyEnv || ''}\u0000${protocol || ''}`;
const cloneJson = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const unique = values => [...new Set(values)];

function modelIdsOf(models) {
  return (Array.isArray(models) ? models : [])
    .map(model => model && typeof model.id === 'string' ? model.id : '')
    .filter(Boolean);
}

function providerMeta(providerId, provider) {
  const baseURL = typeof provider?.baseURL === 'string' ? provider.baseURL : '';
  return {
    providerId,
    displayName: typeof provider?.displayName === 'string' && provider.displayName ? provider.displayName : providerId,
    protocol: typeof provider?.api === 'string' ? provider.api : '',
    host: providerHost(baseURL),
    apiKeyEnv: typeof provider?.apiKeyEnv === 'string' ? provider.apiKeyEnv : '',
    baseURL,
    raw: provider
  };
}

/**
 * Compare the groups the user configured with the Providers DSH currently has,
 * and build the path operations that bring `llm-pi-ai.providers` in line.
 *
 * A Provider group updates only `models`; fields like baseURL, apiKeyEnv and
 * headers are never rewritten. A planned group with models creates a Provider
 * from the first route of the same subscription face (same protocol), so no
 * credential or endpoint is invented. An existing group with no models left
 * deletes its Provider (DSH cannot express an empty Provider), while its group
 * survives in the plugin as an empty shell. Nothing is written when errors are
 * present; hidden models stay in their Provider, deleted models leave it.
 */
export function planWriteback({ providers, groups, hiddenModels, deletedModels, snapshots } = {}) {
  const rawProviders = providers && typeof providers === 'object' && !Array.isArray(providers) ? providers : {};
  const entries = Object.entries(rawProviders)
    .filter(([, provider]) => provider && typeof provider === 'object' && !Array.isArray(provider))
    .map(([providerId, provider]) => providerMeta(providerId, provider));
  const providerIds = new Set(entries.map(entry => entry.providerId));
  const subOf = entry => subscriptionKey(entry.host, entry.apiKeyEnv);
  const faceOf = entry => faceKey(entry.host, entry.apiKeyEnv, entry.protocol);

  const normalizedHidden = normalizeHiddenModels(hiddenModels);
  const normalizedDeleted = normalizeDeletedModels(deletedModels);
  const normalizedSnapshots = normalizeSnapshots(snapshots);
  const providerIdsBySub = new Map();
  for (const entry of entries) {
    const key = subOf(entry);
    if (!providerIdsBySub.has(key)) providerIdsBySub.set(key, new Set());
    providerIdsBySub.get(key).add(entry.providerId);
  }
  const hiddenBySub = new Map();
  for (const item of normalizedHidden) {
    for (const [key, ids] of providerIdsBySub) {
      if (!ids.has(item.providerId)) continue;
      if (!hiddenBySub.has(key)) hiddenBySub.set(key, new Set());
      hiddenBySub.get(key).add(item.modelId);
    }
  }
  const deletedBySub = new Map();
  for (const item of normalizedDeleted) {
    const key = subscriptionKey(item.host, item.apiKeyEnv);
    if (!deletedBySub.has(key)) deletedBySub.set(key, new Set());
    deletedBySub.get(key).add(item.modelId);
  }
  const snapshotModelsBySub = new Map();
  for (const snapshot of normalizedSnapshots) {
    const map = new Map();
    for (const model of snapshot.models) if (!map.has(model.id)) map.set(model.id, model);
    if (!snapshotModelsBySub.has(snapshotKey(snapshot))) snapshotModelsBySub.set(snapshotKey(snapshot), map);
  }
  const currentModelsByProvider = new Map();
  for (const entry of entries) {
    const map = new Map();
    const list = Array.isArray(entry.raw.models) ? entry.raw.models : [];
    for (const model of list) {
      if (model && typeof model.id === 'string' && model.id && !map.has(model.id)) map.set(model.id, model);
    }
    currentModelsByProvider.set(entry.providerId, map);
  }

  const groupList = normalizeGroups(groups);
  const disabledByProvider = new Map();
  const groupByProvider = new Map();
  const plannedGroups = [];
  const orphanGroups = [];
  for (const group of groupList) {
    if (group.disabled) {
      if (group.providerId) disabledByProvider.set(group.providerId, group);
      continue;
    }
    if (group.providerId && providerIds.has(group.providerId)) {
      const previous = groupByProvider.get(group.providerId);
      if (!previous) groupByProvider.set(group.providerId, group);
      else previous.modelIds = unique([...previous.modelIds, ...group.modelIds]);
    } else if (group.planned) {
      plannedGroups.push(group);
    } else {
      orphanGroups.push(group);
    }
  }
  const plannedClaims = new Map();
  for (const group of plannedGroups) {
    const key = faceKey(group.host, group.apiKeyEnv, group.protocol);
    if (!plannedClaims.has(key)) plannedClaims.set(key, new Set());
    for (const modelId of group.modelIds) plannedClaims.get(key).add(modelId);
  }

  const resolveModels = (modelIds, target) => {
    const sub = subscriptionKey(target.host, target.apiKeyEnv);
    const sourceMaps = [];
    if (target.providerId && currentModelsByProvider.has(target.providerId)) {
      sourceMaps.push({ protocol: target.protocol, map: currentModelsByProvider.get(target.providerId) });
    }
    for (const entry of entries) {
      if (subOf(entry) === sub && entry.protocol === target.protocol && entry.providerId !== target.providerId) {
        sourceMaps.push({ protocol: entry.protocol, map: currentModelsByProvider.get(entry.providerId) });
      }
    }
    for (const entry of entries) {
      if (subOf(entry) === sub && entry.protocol !== target.protocol && entry.providerId !== target.providerId) {
        sourceMaps.push({ protocol: entry.protocol, map: currentModelsByProvider.get(entry.providerId) });
      }
    }
    const snapshotMap = snapshotModelsBySub.get(sub);
    const models = [];
    const missing = [];
    for (const modelId of unique(modelIds)) {
      let source;
      for (const candidate of sourceMaps) {
        if (candidate.map.has(modelId)) { source = candidate; break; }
      }
      if (source) {
        const copy = cloneJson(source.map.get(modelId));
        // Compatibility flags are protocol-specific; a model moved across a
        // protocol boundary keeps its identity and capacities, not a compat
        // profile the target protocol may refuse.
        if (source.protocol !== target.protocol) delete copy.compat;
        models.push(copy);
        continue;
      }
      if (snapshotMap && snapshotMap.has(modelId)) {
        const snapshotModel = snapshotMap.get(modelId);
        models.push({ id: modelId, name: snapshotModel.name || modelId });
        continue;
      }
      missing.push(modelId);
    }
    return { models, missing };
  };

  const ops = [];
  const changes = { updates: [], creates: [], deletes: [], skipped: [], errors: [] };

  for (const entry of entries) {
    if (disabledByProvider.has(entry.providerId)) {
      const group = disabledByProvider.get(entry.providerId);
      changes.deletes.push({
        providerId: entry.providerId,
        name: entry.displayName,
        groupName: group.name,
        reason: 'group-deleted',
        host: entry.host,
        apiKeyEnv: entry.apiKeyEnv,
        protocol: entry.protocol,
        color: group.color,
        modelIds: modelIdsOf(entry.raw.models)
      });
      ops.push({ op: 'unset', path: ['providers', entry.providerId] });
      continue;
    }
    const stored = groupByProvider.get(entry.providerId);
    const currentModels = Array.isArray(entry.raw.models) ? entry.raw.models : [];
    const currentIds = modelIdsOf(currentModels);
    const hidden = hiddenBySub.get(subOf(entry)) || new Set();
    const deleted = deletedBySub.get(subOf(entry)) || new Set();
    const claimed = plannedClaims.get(faceOf(entry)) || new Set();
    const baseIds = stored ? stored.modelIds : currentIds.filter(id => !claimed.has(id));
    const visibleIds = unique(baseIds).filter(id => !hidden.has(id) && !deleted.has(id));
    const hiddenRetained = currentIds.filter(id => hidden.has(id) && !deleted.has(id));

    let desiredIds;
    if (hiddenRetained.length > 0) {
      const wanted = new Set([...visibleIds, ...hiddenRetained]);
      desiredIds = currentIds.filter(id => wanted.has(id));
      for (const id of visibleIds) if (!desiredIds.includes(id)) desiredIds.push(id);
    } else {
      desiredIds = visibleIds;
    }
    if (desiredIds.length === 0) {
      // A provider with no explicit models may be a built-in catalog route;
      // deleting it would throw away a working route nobody asked to remove.
      if (currentIds.length === 0) continue;
      changes.deletes.push({
        providerId: entry.providerId,
        name: entry.displayName,
        groupName: stored?.name || entry.displayName,
        reason: 'group-empty',
        host: entry.host,
        apiKeyEnv: entry.apiKeyEnv,
        protocol: entry.protocol,
        color: stored?.color || '#5b8def',
        modelIds: currentIds
      });
      ops.push({ op: 'unset', path: ['providers', entry.providerId] });
      continue;
    }
    const { models, missing } = resolveModels(desiredIds, entry);
    if (missing.length > 0) {
      changes.errors.push({
        kind: 'missing-model',
        providerId: entry.providerId,
        groupName: stored?.name || entry.displayName,
        modelIds: missing,
        message: `分组「${stored?.name || entry.displayName}」引用了来源未知的模型：${missing.join('、')}`
      });
      continue;
    }
    if (JSON.stringify(models) === JSON.stringify(currentModels)) continue;
    ops.push({ op: 'set', path: ['providers', entry.providerId, 'models'], value: models });
    changes.updates.push({
      providerId: entry.providerId,
      name: entry.displayName,
      groupName: stored?.name || entry.displayName,
      host: entry.host,
      apiKeyEnv: entry.apiKeyEnv,
      protocol: entry.protocol,
      beforeIds: currentIds,
      afterIds: desiredIds,
      addedIds: desiredIds.filter(id => !currentIds.includes(id)),
      removedIds: currentIds.filter(id => !desiredIds.includes(id))
    });
  }

  for (const group of plannedGroups) {
    const sub = subscriptionKey(group.host, group.apiKeyEnv);
    const deleted = deletedBySub.get(sub) || new Set();
    const hidden = hiddenBySub.get(sub) || new Set();
    const modelIds = unique(group.modelIds).filter(id => !deleted.has(id) && !hidden.has(id));
    if (modelIds.length === 0) {
      changes.skipped.push({
        kind: 'planned-empty',
        providerId: group.providerId || '',
        groupName: group.name,
        protocol: group.protocol,
        reason: 'empty-new-group',
        message: `空分组「${group.name}」还没有模型，不会创建到 DSH。`
      });
      continue;
    }
    if (!group.providerId) {
      changes.errors.push({
        kind: 'missing-provider-id',
        groupName: group.name,
        message: `分组「${group.name}」缺少 Provider 标识，无法写入。`
      });
      continue;
    }
    if (providerIds.has(group.providerId)) {
      changes.errors.push({
        kind: 'provider-id-collision',
        providerId: group.providerId,
        groupName: group.name,
        message: `分组「${group.name}」的 Provider 标识 ${group.providerId} 已存在，未写入。`
      });
      continue;
    }
    const template = entries.find(entry => subOf(entry) === sub && entry.protocol === group.protocol);
    if (!template) {
      changes.skipped.push({
        kind: 'no-route',
        providerId: group.providerId,
        groupName: group.name,
        protocol: group.protocol,
        reason: 'no-route',
        message: `分组「${group.name}」的协议「${group.protocol}」在当前订阅下没有已接入的 route，无法创建 Provider（未接入该协议）。`
      });
      continue;
    }
    if (!template.baseURL) {
      changes.errors.push({
        kind: 'template-missing-base-url',
        providerId: template.providerId,
        groupName: group.name,
        message: `分组「${group.name}」无法创建 Provider：同协议 route「${template.providerId}」缺少订阅链接。`
      });
      continue;
    }
    const { models, missing } = resolveModels(modelIds, {
      providerId: '',
      host: group.host,
      apiKeyEnv: group.apiKeyEnv,
      protocol: group.protocol
    });
    if (missing.length > 0) {
      changes.errors.push({
        kind: 'missing-model',
        providerId: group.providerId,
        groupName: group.name,
        modelIds: missing,
        message: `分组「${group.name}」引用了来源未知的模型：${missing.join('、')}`
      });
      continue;
    }
    const nextProvider = cloneJson(template.raw);
    // modelOverrides only works beside an installed catalog route; a new
    // custom route must spell its models out in `models`.
    delete nextProvider.modelOverrides;
    nextProvider.displayName = group.name;
    nextProvider.api = group.protocol;
    nextProvider.models = models;
    ops.push({ op: 'set', path: ['providers', group.providerId], value: nextProvider });
    changes.creates.push({
      providerId: group.providerId,
      name: group.name,
      host: group.host,
      apiKeyEnv: group.apiKeyEnv,
      protocol: group.protocol,
      baseURL: template.baseURL,
      templateProviderId: template.providerId,
      modelIds
    });
  }

  for (const group of orphanGroups) {
    changes.skipped.push({
      kind: 'orphan-group',
      providerId: group.providerId || '',
      groupName: group.name,
      protocol: group.protocol,
      reason: 'provider-missing',
      message: `分组「${group.name}」没有对应的 Provider，也没有标记为新建，跳过。`
    });
  }

  return { ops, changes };
}

/**
 * Rewrite the stored groups after a successful Provider write: explicit group
 * deletions drop their records, a Provider removed because its group became
 * empty leaves an empty planned shell behind, and a created Provider stops
 * being planned. Nothing here touches DSH.
 */
export function groupsAfterWriteback(groups, plan) {
  const normalized = normalizeGroups(groups);
  const created = new Set((plan?.changes?.creates || []).map(item => item.providerId));
  const emptyDeletes = new Map(
    (plan?.changes?.deletes || [])
      .filter(item => item.reason === 'group-empty')
      .map(item => [item.providerId, item])
  );
  const next = [];
  for (const group of normalized) {
    if (group.disabled) continue;
    if (created.has(group.providerId)) {
      next.push({ ...group, providerBacked: true, planned: false });
      continue;
    }
    if (emptyDeletes.has(group.providerId)) {
      next.push({ ...group, providerBacked: false, planned: true, modelIds: [] });
      continue;
    }
    next.push(group);
  }
  for (const [providerId, deletion] of emptyDeletes) {
    if (next.some(group => group.providerId === providerId)) continue;
    next.push({
      host: deletion.host,
      apiKeyEnv: deletion.apiKeyEnv || '',
      protocol: deletion.protocol || '',
      name: deletion.groupName || deletion.name,
      color: deletion.color || '#5b8def',
      modelIds: [],
      disabled: false,
      providerId,
      providerBacked: false,
      planned: true
    });
  }
  return next;
}

/**
 * Read back the Provider document after a write and compare the model id lists
 * with what was planned. Returns one entry per mismatch.
 */
export function verifyWriteback(plan, providers) {
  const raw = providers && typeof providers === 'object' && !Array.isArray(providers) ? providers : {};
  const mismatches = [];
  for (const update of plan?.changes?.updates || []) {
    const provider = raw[update.providerId];
    const actual = provider ? modelIdsOf(provider.models) : null;
    if (!provider) {
      mismatches.push({ providerId: update.providerId, expected: update.afterIds, actual: null, reason: 'missing' });
      continue;
    }
    if (JSON.stringify(actual) !== JSON.stringify(update.afterIds)) {
      mismatches.push({ providerId: update.providerId, expected: update.afterIds, actual, reason: 'models-differ' });
    }
  }
  for (const created of plan?.changes?.creates || []) {
    const provider = raw[created.providerId];
    const actual = provider ? modelIdsOf(provider.models) : null;
    if (!provider) {
      mismatches.push({ providerId: created.providerId, expected: created.modelIds, actual: null, reason: 'missing' });
      continue;
    }
    if (JSON.stringify(actual) !== JSON.stringify(created.modelIds)) {
      mismatches.push({ providerId: created.providerId, expected: created.modelIds, actual, reason: 'models-differ' });
    }
  }
  for (const deletion of plan?.changes?.deletes || []) {
    if (Object.prototype.hasOwnProperty.call(raw, deletion.providerId)) {
      mismatches.push({ providerId: deletion.providerId, expected: null, actual: deletion.providerId, reason: 'still-present' });
    }
  }
  return mismatches;
}

/**
 * Apply one previewed plan: the Provider mutation, the read-back check, then
 * the plugin-side group state that follows from it. Returns the outcome for
 * the caller to render; throws only when the form transport itself throws.
 */
export async function applyWritebackPlan({ plan, revision, providerForm, form, groups, hiddenDraft = null, deletedDraft = null }) {
  const accepted = await providerForm.mutate(plan.ops, revision);
  if (!accepted) return { status: 'refused' };
  const readBack = providerForm.getSnapshot()?.value?.providers;
  const mismatches = verifyWriteback(plan, readBack);
  const nextGroups = groupsAfterWriteback(groups, plan);
  const fields = { modelGroups: nextGroups };
  if (hiddenDraft !== null) fields.hiddenModels = hiddenDraft;
  if (deletedDraft !== null) fields.deletedModels = deletedDraft;
  let persisted = true;
  for (const [field, next] of Object.entries(fields)) {
    const ok = await form.set(field, next);
    persisted = ok && persisted;
  }
  return {
    status: mismatches.length > 0 ? 'mismatch' : 'applied',
    mismatches,
    persisted,
    nextGroups
  };
}
