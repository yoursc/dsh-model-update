export const AVAILABILITY = Object.freeze({
  AVAILABLE: 'available',
  REMOVED: 'removed',
  UNKNOWN: 'unknown'
});

export function modelKey(providerId, protocol, modelId) {
  return `${providerId}\u0000${protocol}\u0000${modelId}`;
}

export function normalizeHiddenModels(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(item => item && typeof item.providerId === 'string' && typeof item.modelId === 'string')
    .map(item => ({
      providerId: item.providerId,
      protocol: typeof item.protocol === 'string' ? item.protocol : '',
      modelId: item.modelId,
      reason: typeof item.reason === 'string' ? item.reason : '',
      hiddenAt: typeof item.hiddenAt === 'string' ? item.hiddenAt : ''
    }));
}

/**
 * Models the user deleted while they were marked removed. The record keeps a
 * deleted model out of every list even though DSH still carries it, and scopes
 * the decision to one subscription so another subscription keeps its own copy.
 */
export function normalizeDeletedModels(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(item => item && typeof item.host === 'string' && item.host && typeof item.modelId === 'string' && item.modelId)
    .map(item => ({
      host: item.host,
      apiKeyEnv: typeof item.apiKeyEnv === 'string' ? item.apiKeyEnv : '',
      modelId: item.modelId
    }));
}

/**
 * Menu actions for one model row. A removed model can still be moved to
 * another group, and gets an explicit delete action instead of the
 * pending/hidden destinations that only make sense for offered models.
 */
export function modelRowOptions(options, status) {
  if (status !== AVAILABILITY.REMOVED) return options;
  return [
    ...options.filter(option => option.id.startsWith('group:')),
    { id: 'delete', label: '删除', danger: true }
  ];
}

/**
 * The display series a model id belongs to, used only to group rows in the
 * page. A gateway namespace (`ofc/`) is dropped and generation numbers riding
 * on or after the family (`qwen3.6`, `glm4`, `hunyuan-v2`, …) are trimmed, so
 * every Qwen or Hunyuan variant lands in one series while `qwen` and `claude`
 * stay apart.
 */
export function modelSeries(modelId) {
  const base = String(modelId || '')
    .split('/')
    .pop()
    .toLowerCase()
    .replace(/_/g, '-')
    .trim();
  const tokens = base.split('-').filter(Boolean);
  if (tokens.length === 0) return '其他';
  const family = tokens[0];
  const stripped = family.replace(/(?:v)?\d+(?:\.\d+)*$/, '');
  return stripped || family;
}

/**
 * Legacy identity of a group, kept for records saved before groups became
 * Provider-backed. New records are keyed by `providerId`.
 */
export function groupIdentity(host, apiKeyEnv, protocol, name) {
  return [host, apiKeyEnv, protocol || 'unknown', name].join('\u0000');
}

export function normalizeGroups(value) {
  if (!Array.isArray(value)) return [];
  const byKey = new Map();
  for (const group of value) {
    if (!group || typeof group.host !== 'string') continue;
    const name = typeof group.name === 'string' && group.name.trim() ? group.name.trim() : '';
    if (!name) continue;
    // Schema defaults can materialize `planned: false` on old records, so an
    // explicit `providerBacked` flag is what tells a real Provider binding from
    // the legacy `providerId` key.
    const providerBacked = group.providerBacked === true;
    const planned = group.planned === true;
    const providerId = (providerBacked || planned) && typeof group.providerId === 'string'
      ? group.providerId
      : '';
    const normalized = {
      host: group.host,
      apiKeyEnv: typeof group.apiKeyEnv === 'string' ? group.apiKeyEnv : '',
      protocol: typeof group.protocol === 'string' ? group.protocol : '',
      name,
      color: typeof group.color === 'string' && group.color ? group.color : '#5b8def',
      modelIds: Array.isArray(group.modelIds) ? [...new Set(group.modelIds.filter(modelId => typeof modelId === 'string' && modelId))] : [],
      disabled: group.disabled === true,
      providerId,
      providerBacked,
      planned
    };
    const key = (providerBacked || planned) && normalized.providerId
      ? `provider:${normalized.providerId}`
      : `legacy:${groupIdentity(normalized.host, normalized.apiKeyEnv, normalized.protocol, normalized.name)}`;
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, normalized);
      continue;
    }
    previous.modelIds = [...new Set([...previous.modelIds, ...normalized.modelIds])];
    previous.disabled = previous.disabled || normalized.disabled;
    previous.planned = previous.planned && normalized.planned;
    previous.providerBacked = previous.providerBacked || normalized.providerBacked;
  }
  return [...byKey.values()];
}

/** Stable providerId for a group the user plans to create as a new Provider. */
export function generateGroupProviderId(host, apiKeyEnv, protocol, name) {
  const text = [host || '', apiKeyEnv || '', protocol || '', name || ''].join('\u0000');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `group-${hash.toString(36)}`;
}

/**
 * Align stored groups with the DSH Providers they belong to. A group carrying
 * a live `providerId` follows that Provider (its name is the Provider
 * displayName). Legacy groups are matched by displayName inside the same
 * subscription face; anything left over becomes a planned new Provider.
 */
export function bindGroups(value, providerList) {
  const providers = Array.isArray(providerList) ? providerList : [];
  const byId = new Map(providers.map(provider => [provider.providerId, provider]));
  const taken = new Set(providers.map(provider => provider.providerId));
  const normalized = normalizeGroups(value);
  for (const group of normalized) {
    if ((group.providerBacked || group.planned) && group.providerId && !byId.has(group.providerId)) {
      taken.add(group.providerId);
    }
  }
  return normalized.map(group => {
    let provider = group.providerBacked && group.providerId ? byId.get(group.providerId) : undefined;
    if (!provider && !group.providerBacked && !group.planned) {
      provider = providers.find(candidate =>
        providerHost(candidate.baseURL) === group.host
        && (candidate.apiKeyEnv || '') === (group.apiKeyEnv || '')
        && candidate.protocol === group.protocol
        && (candidate.displayName || candidate.providerId) === group.name);
    }
    if (provider) {
      return {
        ...group,
        providerId: provider.providerId,
        providerBacked: true,
        planned: false,
        host: providerHost(provider.baseURL),
        apiKeyEnv: provider.apiKeyEnv || '',
        protocol: provider.protocol,
        name: provider.displayName || provider.providerId
      };
    }
    let providerId = group.providerId;
    if (!providerId) {
      const base = generateGroupProviderId(group.host, group.apiKeyEnv, group.protocol, group.name);
      providerId = base;
      let suffix = 2;
      while (taken.has(providerId)) {
        providerId = `${base}-${suffix}`;
        suffix += 1;
      }
    }
    taken.add(providerId);
    return { ...group, providerId, providerBacked: false, planned: true };
  });
}

export function normalizeModelStates(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(item => item && typeof item.providerId === 'string' && typeof item.modelId === 'string')
    .map(item => ({
      providerId: item.providerId,
      protocol: typeof item.protocol === 'string' ? item.protocol : '',
      modelId: item.modelId,
      availability: item.availability === AVAILABILITY.REMOVED || item.availability === AVAILABILITY.UNKNOWN ? item.availability : AVAILABILITY.AVAILABLE
    }));
}

/**
 * Compare one subscription's latest snapshot with the models the user already
 * has configured (routes, groups and hidden records). `added` are upstream
 * models not claimed anywhere yet; `removed` are configured models the upstream
 * no longer lists. Hidden and deleted models (`ignoredIds`) count as neither
 * new nor removed because the user already decided not to use them.
 */
export function diffModels(snapshotModels, knownIds, ignoredIds = []) {
  const snapshot = Array.isArray(snapshotModels) ? snapshotModels : [];
  const listed = new Set();
  for (const model of snapshot) {
    if (model && typeof model.id === 'string' && model.id) listed.add(model.id);
  }
  const known = new Set(Array.isArray(knownIds) ? knownIds : []);
  const ignored = new Set(Array.isArray(ignoredIds) ? ignoredIds : []);
  const added = snapshot.filter(model =>
    model && typeof model.id === 'string' && model.id && !known.has(model.id) && !ignored.has(model.id));
  const removed = [...known].filter(id => !ignored.has(id) && !listed.has(id));
  return { added, removed };
}

/**
 * Model states after a successful fetch: models the target no longer lists are
 * marked removed, and a mark disappears once the model is listed again.
 * `targets` are `{ providerId, protocol, modelIds }` tuples sharing one
 * subscription's provider scope.
 */
export function reconcileModelStates(states, targets, snapshotIds) {
  const normalized = normalizeModelStates(states);
  const listed = snapshotIds instanceof Set
    ? snapshotIds
    : new Set(Array.isArray(snapshotIds) ? snapshotIds : []);
  const scoped = new Set(targets.map(target => target.providerId));
  const next = normalized.filter(state => !scoped.has(state.providerId));
  const seen = new Set();
  for (const target of targets) {
    for (const modelId of target.modelIds || []) {
      if (listed.has(modelId)) continue;
      const key = modelKey(target.providerId, target.protocol || '', modelId);
      if (seen.has(key)) continue;
      seen.add(key);
      next.push({
        providerId: target.providerId,
        protocol: target.protocol || '',
        modelId,
        availability: AVAILABILITY.REMOVED
      });
    }
  }
  return next;
}

export function providerModels(value) {
  const providers = value && typeof value === 'object' && value.providers;
  if (!providers || typeof providers !== 'object') return [];
  return Object.entries(providers).map(([providerId, provider]) => ({
    providerId,
    displayName: typeof provider?.displayName === 'string' ? provider.displayName : providerId,
    protocol: typeof provider?.api === 'string' ? provider.api : '',
    api: typeof provider?.api === 'string' ? provider.api : '',
    baseURL: typeof provider?.baseURL === 'string' ? provider.baseURL : '',
    apiKeyEnv: typeof provider?.apiKeyEnv === 'string' ? provider.apiKeyEnv : '',
    subscriptionKey: `${typeof provider?.api === 'string' ? provider.api : ''}\u0000${typeof provider?.apiKeyEnv === 'string' ? provider.apiKeyEnv : ''}\u0000${typeof provider?.baseURL === 'string' ? provider.baseURL.replace(/\/+$/, '') : ''}`,
    models: Array.isArray(provider?.models) ? provider.models.map(model => ({
      id: typeof model?.id === 'string' ? model.id : '',
      name: typeof model?.name === 'string' ? model?.name : (typeof model?.id === 'string' ? model.id : '')
    })).filter(model => model.id) : []
  }));
}

export function providerHost(baseURL) {
  try { return new URL(baseURL).hostname || baseURL || ''; }
  catch { return baseURL || ''; }
}

/**
 * Nest providers as subscription → API key → protocol, the three levels the
 * UI shows: one card per subscription host, one block per credential name,
 * one row per wire protocol.
 */
export function subscriptionTree(providers) {
  const hosts = new Map();
  for (const provider of providers) {
    const host = providerHost(provider.baseURL);
    let hostNode = hosts.get(host);
    if (!hostNode) {
      hostNode = { host, baseURL: provider.baseURL, keys: new Map() };
      hosts.set(host, hostNode);
    }
    let keyNode = hostNode.keys.get(provider.apiKeyEnv);
    if (!keyNode) {
      keyNode = { apiKeyEnv: provider.apiKeyEnv, protocols: new Map() };
      hostNode.keys.set(provider.apiKeyEnv, keyNode);
    }
    let protocolNode = keyNode.protocols.get(provider.protocol);
    if (!protocolNode) {
      protocolNode = { protocol: provider.protocol, providers: [] };
      keyNode.protocols.set(provider.protocol, protocolNode);
    }
    protocolNode.providers.push(provider);
  }
  return [...hosts.values()].map(hostNode => ({
    host: hostNode.host,
    baseURL: hostNode.baseURL,
    keys: [...hostNode.keys.values()].map(keyNode => ({
      apiKeyEnv: keyNode.apiKeyEnv,
      protocols: [...keyNode.protocols.values()]
    }))
  }));
}

/** Model listing URL an adapter would ask for one route (mirrors pi-ai). */
export function modelListingUrl(provider) {
  const base = String(provider?.baseURL || '').replace(/\/+$/, '');
  if (!base) return '';
  if (provider?.protocol !== 'anthropic-messages') return `${base}/models`;
  const root = base.endsWith('/v1') ? base.slice(0, -3) : base;
  return `${root}/v1/models?limit=1000`;
}

export const snapshotKey = snapshot => `${snapshot?.host || ''}\u0000${snapshot?.apiKeyEnv || ''}`;

export function normalizeSnapshots(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(item => item && typeof item.host === 'string' && item.host)
    .map(item => ({
      host: item.host,
      apiKeyEnv: typeof item.apiKeyEnv === 'string' ? item.apiKeyEnv : '',
      fetchedAt: typeof item.fetchedAt === 'string' ? item.fetchedAt : '',
      models: Array.isArray(item.models)
        ? item.models
          .filter(model => model && typeof model.id === 'string' && model.id)
          .map(model => ({
            id: model.id,
            name: typeof model.name === 'string' ? model.name : ''
          }))
        : []
    }));
}

export function hiddenKey(providerId, modelId, protocol = '') {
  return modelKey(providerId, protocol, modelId);
}
