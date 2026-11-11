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
 * A group is identified by its name inside one subscription face — the name is
 * what the user sees and refers to, so it is the index. Records are keyed by
 * `host \u0000 apiKeyEnv \u0000 protocol \u0000 name`; two records with the
 * same key are one group and their model lists merge.
 */
export function groupIdentity(host, apiKeyEnv, protocol, name) {
  return [host, apiKeyEnv, protocol || 'unknown', name].join('\u0000');
}

export function normalizeGroups(value) {
  if (!Array.isArray(value)) return [];
  const byName = new Map();
  for (const group of value) {
    if (!group || typeof group.host !== 'string') continue;
    const name = typeof group.name === 'string' && group.name.trim() ? group.name.trim() : '';
    if (!name) continue;
    const normalized = {
      host: group.host,
      apiKeyEnv: typeof group.apiKeyEnv === 'string' ? group.apiKeyEnv : '',
      protocol: typeof group.protocol === 'string' ? group.protocol : '',
      name,
      color: typeof group.color === 'string' && group.color ? group.color : '#5b8def',
      modelIds: Array.isArray(group.modelIds) ? [...new Set(group.modelIds.filter(modelId => typeof modelId === 'string'))] : [],
      disabled: group.disabled === true
    };
    const key = groupIdentity(normalized.host, normalized.apiKeyEnv, normalized.protocol, normalized.name);
    const previous = byName.get(key);
    if (!previous) {
      byName.set(key, normalized);
      continue;
    }
    previous.modelIds = [...new Set([...previous.modelIds, ...normalized.modelIds])];
    previous.disabled = previous.disabled || normalized.disabled;
  }
  return [...byName.values()];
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
 * Groups belonging to one subscription face: a host, a credential reference and
 * a wire protocol. A subscription may carry several routes speaking the same
 * protocol, so the group pool is keyed by the protocol rather than the route.
 * Within one face the pool holds as many groups as the user names.
 */
export function groupsForScope(value, scope) {
  const host = typeof scope?.host === 'string' ? scope.host : '';
  const apiKeyEnv = typeof scope?.apiKeyEnv === 'string' ? scope.apiKeyEnv : '';
  const protocol = typeof scope?.protocol === 'string' ? scope.protocol : '';
  const models = Array.isArray(scope?.models) ? scope.models : [];

  const storedGroups = normalizeGroups(value?.modelGroups)
    .filter(group => group.host === host && group.apiKeyEnv === apiKeyEnv && group.protocol === protocol);
  const defaultName = scope.displayName || protocol || '未命名分组';
  const live = storedGroups.filter(group => !group.disabled);
  if (storedGroups.some(group => group.name === defaultName && group.disabled)) return live;

  const assigned = new Set(live.flatMap(group => group.modelIds));
  const defaultModelIds = models.map(model => model.id).filter(modelId => !assigned.has(modelId));
  const hasStoredDefault = live.some(group => group.name === defaultName);
  if (!hasStoredDefault && (defaultModelIds.length > 0 || live.length === 0)) {
    live.unshift({
      host,
      apiKeyEnv,
      protocol,
      name: defaultName,
      color: '#5b8def',
      modelIds: defaultModelIds,
      synthetic: true
    });
  }
  return live;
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
