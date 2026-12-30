window.__ModuleLoader__.load({
  id: 'dsh-model-update',
  factory: require => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

    /* ------------------------------------------------------------------ *
     * Data helpers (kept in step with src/model-update-data.js)
     * ------------------------------------------------------------------ */

    const GROUP_COLORS = ['#5b8def', '#9b6cff', '#00a884', '#e08a31', '#d9577b', '#637381'];
    const PROTOCOL_NAMES = {
      'openai-completions': 'OpenAI Completions',
      'openai-responses': 'OpenAI Responses',
      'anthropic-messages': 'Anthropic Messages'
    };

    const modelKey = (providerId, protocol, modelId) => `${providerId}\u0000${protocol}\u0000${modelId}`;
    const protocolLabel = protocol => PROTOCOL_NAMES[protocol] || protocol || '协议未知';
    const providerHost = url => {
      try { return new URL(url).hostname || url || ''; }
      catch { return url || ''; }
    };

    /** Every protocol DSH lets a hand-declared route speak, in its own order. */
    const FALLBACK_PROTOCOLS = ['openai-completions', 'openai-responses', 'anthropic-messages'];

    /* A group is a DSH Provider: providerId is its identity, its name is the
       Provider displayName. The name is only presentation. */
    const DEFAULT_GROUP_NAME = '默认分组';

    const groupIdentity = (host, apiKeyEnv, protocol, name) =>
      [host, apiKeyEnv, protocol || 'unknown', name].join('\u0000');

    const groupToken = group => group.providerId || '';

    const groupsOf = value => {
      const byKey = new Map();
      for (const x of (Array.isArray(value) ? value : [])) {
        if (!x || typeof x.host !== 'string') continue;
        const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim() : '';
        if (!name) continue;
        const providerBacked = x.providerBacked === true;
        const planned = x.planned === true;
        const providerId = (providerBacked || planned) && typeof x.providerId === 'string'
          ? x.providerId
          : '';
        const g = {
          host: x.host,
          apiKeyEnv: typeof x.apiKeyEnv === 'string' ? x.apiKeyEnv : '',
          protocol: typeof x.protocol === 'string' ? x.protocol : '',
          name,
          color: x.color || '#5b8def',
          modelIds: Array.isArray(x.modelIds) ? [...new Set(x.modelIds.filter(id => typeof id === 'string' && id))] : [],
          disabled: x.disabled === true,
          providerId,
          providerBacked,
          planned
        };
        const key = (providerBacked || planned) && g.providerId
          ? `provider:${g.providerId}`
          : `legacy:${groupIdentity(g.host, g.apiKeyEnv, g.protocol, g.name)}`;
        const previous = byKey.get(key);
        if (!previous) byKey.set(key, g);
        else {
          previous.modelIds = [...new Set([...previous.modelIds, ...g.modelIds])];
          previous.disabled = previous.disabled || g.disabled;
          previous.planned = previous.planned && g.planned;
          previous.providerBacked = previous.providerBacked || g.providerBacked;
        }
      }
      return [...byKey.values()];
    };

    /** Kept in step with generateGroupProviderId in src/model-update-data.js. */
    const generateGroupProviderId = (host, apiKeyEnv, protocol, name) => {
      const text = [host || '', apiKeyEnv || '', protocol || '', name || ''].join('\u0000');
      let hash = 2166136261;
      for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      return `group-${hash.toString(36)}`;
    };

    /**
     * Groups saved by an earlier build may lack `host` (they were keyed by
     * `providerId`) or lack `name` (they were keyed by a `groupId`). Resolve
     * both so the name-keyed normalizer keeps the user's work instead of
     * dropping it.
     */
    const migrateGroups = (groups, providerList) => {
      if (!Array.isArray(groups) || groups.length === 0) return groups;
      const byId = new Map(providerList.map(provider => [provider.providerId, provider]));
      let changed = false;
      const next = groups.map(group => {
        if (!group || typeof group !== 'object') return group;
        let migrated = group;
        if (typeof group.host !== 'string' || !group.host) {
          const provider = typeof group.providerId === 'string' ? byId.get(group.providerId) : undefined;
          if (!provider) return group;
          migrated = {
            ...migrated,
            host: providerHost(provider.baseURL),
            apiKeyEnv: provider.apiKeyEnv || '',
            protocol: typeof group.protocol === 'string' && group.protocol ? group.protocol : provider.protocol
          };
        }
        if (typeof migrated.name !== 'string' || !migrated.name.trim()) {
          migrated = { ...migrated, name: typeof group.groupId === 'string' && group.groupId ? group.groupId : DEFAULT_GROUP_NAME };
        }
        if (migrated === group) return group;
        changed = true;
        return migrated;
      });
      return changed ? next : groups;
    };

    /** Kept in step with bindGroups in src/model-update-data.js. */
    const bindGroups = (value, providerList) => {
      const providers = Array.isArray(providerList) ? providerList : [];
      const byId = new Map(providers.map(provider => [provider.providerId, provider]));
      const taken = new Set(providers.map(provider => provider.providerId));
      const normalized = groupsOf(value);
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
    };

    /**
     * Project one subscription face: each DSH Provider becomes a group (using
     * the user's stored model assignment when there is one), followed by the
     * groups the user plans to create as new Providers. Hidden and deleted
     * models never show inside a group.
     */
    const projectGroups = ({ storedGroups, providers, host, apiKeyEnv, protocol, hiddenIds, deletedIds }) => {
      const faceProviders = Array.isArray(providers) ? providers : [];
      const faceStored = (Array.isArray(storedGroups) ? storedGroups : [])
        .filter(group => group.host === host && group.apiKeyEnv === apiKeyEnv && group.protocol === protocol);
      const providerIds = new Set(faceProviders.map(provider => provider.providerId));
      const own = new Map();
      for (const group of faceStored) {
        if (group.disabled || !group.providerId || !providerIds.has(group.providerId)) continue;
        const previous = own.get(group.providerId);
        if (!previous) own.set(group.providerId, group);
        else previous.modelIds = [...new Set([...previous.modelIds, ...group.modelIds])];
      }
      const planned = faceStored.filter(group =>
        !group.disabled && group.planned && !(group.providerId && providerIds.has(group.providerId)));
      const claimed = new Set();
      for (const group of planned) for (const id of group.modelIds) claimed.add(id);
      const hidden = hiddenIds instanceof Set ? hiddenIds : new Set(hiddenIds || []);
      const deleted = deletedIds instanceof Set ? deletedIds : new Set(deletedIds || []);
      const groups = [];
      faceProviders.forEach((provider, index) => {
        if (faceStored.some(group => group.disabled && group.providerId === provider.providerId)) return;
        const stored = own.get(provider.providerId);
        const baseIds = stored
          ? stored.modelIds
          : (Array.isArray(provider.models) ? provider.models.map(model => model.id) : []).filter(id => !claimed.has(id));
        groups.push({
          host,
          apiKeyEnv,
          protocol,
          providerId: provider.providerId,
          name: provider.displayName || provider.providerId,
          color: (stored && stored.color) || GROUP_COLORS[index % GROUP_COLORS.length],
          modelIds: [...new Set(baseIds)].filter(id => id && !hidden.has(id) && !deleted.has(id)),
          providerBacked: true,
          planned: false,
          connected: true
        });
      });
      for (const group of planned) {
        groups.push({
          ...group,
          modelIds: group.modelIds.filter(id => id && !hidden.has(id) && !deleted.has(id)),
          providerBacked: false,
          planned: true,
          connected: faceProviders.length > 0
        });
      }
      return groups;
    };

    const hiddenOf = value => !Array.isArray(value) ? [] : value
      .filter(x => x && typeof x.providerId === 'string' && typeof x.modelId === 'string')
      .map(x => ({ providerId: x.providerId, protocol: x.protocol || '', modelId: x.modelId }));

    const deletedOf = value => !Array.isArray(value) ? [] : value
      .filter(x => x && typeof x.host === 'string' && x.host && typeof x.modelId === 'string' && x.modelId)
      .map(x => ({ host: x.host, apiKeyEnv: x.apiKeyEnv || '', modelId: x.modelId }));

    const statesOf = value => new Map((Array.isArray(value) ? value : [])
      .filter(x => x && typeof x.providerId === 'string' && typeof x.modelId === 'string')
      .map(x => [modelKey(x.providerId, x.protocol || '', x.modelId), x.availability === 'removed' || x.availability === 'unknown' ? x.availability : 'available']));

    /** Kept in step with diffModels in src/model-update-data.js. */
    const diffModels = (snapshotModels, knownIds, ignoredIds = []) => {
      const snapshot = Array.isArray(snapshotModels) ? snapshotModels : [];
      const listed = new Set();
      for (const model of snapshot) {
        if (model && typeof model.id === 'string' && model.id) listed.add(model.id);
      }
      const known = new Set(Array.isArray(knownIds) ? knownIds : []);
      const hidden = new Set(Array.isArray(ignoredIds) ? ignoredIds : []);
      const added = snapshot.filter(model =>
        model && typeof model.id === 'string' && model.id && !known.has(model.id) && !hidden.has(model.id));
      const removed = [...known].filter(id => !hidden.has(id) && !listed.has(id));
      return { added, removed };
    };

    /** Kept in step with reconcileModelStates in src/model-update-data.js. */
    const reconcileModelStates = (states, targets, snapshotIds) => {
      const normalized = (Array.isArray(states) ? states : [])
        .filter(x => x && typeof x.providerId === 'string' && typeof x.modelId === 'string');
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
            availability: 'removed'
          });
        }
      }
      return next;
    };

    /** Kept in step with modelRowOptions in src/model-update-data.js. */
    const modelRowOptions = (options, status) => {
      if (status !== 'removed') return options;
      return [
        ...options.filter(option => option.id.startsWith('group:')),
        { id: 'delete', label: '删除', danger: true }
      ];
    };

    /** Kept in step with modelSeries in src/model-update-data.js. */
    const modelSeries = modelId => {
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
    };

    /* ------------------------------------------------------------------ *
     * Writing groups back to llm-pi-ai — kept in step with
     * src/model-update-writeback.js
     * ------------------------------------------------------------------ */

    const writebackSubKey = (host, apiKeyEnv) => `${host || ''}\u0000${apiKeyEnv || ''}`;
    const writebackFaceKey = (host, apiKeyEnv, protocol) => `${host || ''}\u0000${apiKeyEnv || ''}\u0000${protocol || ''}`;
    const cloneJson = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const unique = values => [...new Set(values)];

    const modelIdsOf = models => (Array.isArray(models) ? models : [])
      .map(model => model && typeof model.id === 'string' ? model.id : '')
      .filter(Boolean);

    const providerMeta = (providerId, provider) => {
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
    };

    const planWriteback = ({ providers, groups, hiddenModels, deletedModels, snapshots } = {}) => {
      const rawProviders = providers && typeof providers === 'object' && !Array.isArray(providers) ? providers : {};
      const entries = Object.entries(rawProviders)
        .filter(([, provider]) => provider && typeof provider === 'object' && !Array.isArray(provider))
        .map(([providerId, provider]) => providerMeta(providerId, provider));
      const providerIds = new Set(entries.map(entry => entry.providerId));
      const subOf = entry => writebackSubKey(entry.host, entry.apiKeyEnv);
      const faceOf = entry => writebackFaceKey(entry.host, entry.apiKeyEnv, entry.protocol);

      const normalizedHidden = hiddenOf(hiddenModels);
      const normalizedDeleted = deletedOf(deletedModels);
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
        const key = writebackSubKey(item.host, item.apiKeyEnv);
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

      const groupList = groupsOf(groups);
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
        const key = writebackFaceKey(group.host, group.apiKeyEnv, group.protocol);
        if (!plannedClaims.has(key)) plannedClaims.set(key, new Set());
        for (const modelId of group.modelIds) plannedClaims.get(key).add(modelId);
      }

      const resolveModels = (modelIds, target) => {
        const sub = writebackSubKey(target.host, target.apiKeyEnv);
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
        const desiredIds = visibleIds;
        if (desiredIds.length === 0) {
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
        const sub = writebackSubKey(group.host, group.apiKeyEnv);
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
    };

    const groupsAfterWriteback = (groups, plan) => {
      const normalized = groupsOf(groups);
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
    };

    const verifyWriteback = (plan, providers) => {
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
    };

    const applyWritebackPlan = async ({ plan, revision, providerForm, form, groups, hiddenDraft = null, deletedDraft = null }) => {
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
    };

    const providersOf = value => {
      const ps = value && value.providers;
      if (!ps || typeof ps !== 'object') return [];
      return Object.entries(ps).map(([providerId, p]) => ({
        providerId,
        displayName: p?.displayName || providerId,
        protocol: p?.api || '',
        baseURL: p?.baseURL || '',
        apiKeyEnv: p?.apiKeyEnv || '',
        models: Array.isArray(p?.models)
          ? p.models.filter(m => typeof m?.id === 'string').map(m => ({ id: m.id, name: m.name || m.id }))
          : []
      }));
    };

    /**
     * Rebuild the working groups from the Providers DSH actually has. Each
     * Provider is the truth for its group's models; planned groups without a
     * Provider survive from the plugin settings.
     */
    const groupsFromProviders = ({ storedGroups, providers }) => {
      const list = Array.isArray(providers) ? providers : [];
      const providerIds = new Set(list.map(provider => provider.providerId));
      const bound = bindGroups(groupsOf(storedGroups), list);
      const byProvider = new Map();
      for (const group of bound) {
        if (group.disabled) continue;
        if (group.providerBacked && group.providerId && providerIds.has(group.providerId) && !byProvider.has(group.providerId)) {
          byProvider.set(group.providerId, group);
        }
      }
      const groups = list.map((provider, index) => {
        const stored = byProvider.get(provider.providerId);
        return {
          host: providerHost(provider.baseURL),
          apiKeyEnv: provider.apiKeyEnv || '',
          protocol: provider.protocol,
          name: provider.displayName || provider.providerId,
          color: (stored && stored.color) || GROUP_COLORS[index % GROUP_COLORS.length],
          modelIds: [...new Set((provider.models || []).map(model => model && model.id).filter(Boolean))],
          disabled: false,
          providerId: provider.providerId,
          providerBacked: true,
          planned: false
        };
      });
      for (const group of bound) {
        if (group.disabled) continue;
        if (group.providerBacked && group.providerId && providerIds.has(group.providerId)) continue;
        groups.push({ ...group, disabled: false });
      }
      return groups;
    };

    /**
     * Hidden and deleted decisions are plugin-side only. A model DSH still
     * exposes is not actually hidden or deleted, so reloading keeps the record
     * only for models absent from the current Provider configuration.
     */
    const alignModelDecisions = ({ hiddenModels, deletedModels, providers }) => {
      const list = Array.isArray(providers) ? providers : [];
      const providerById = new Map(list.map(provider => [provider.providerId, provider]));
      const hidden = (Array.isArray(hiddenModels) ? hiddenModels : [])
        .filter(item => item && typeof item.providerId === 'string' && typeof item.modelId === 'string')
        .filter(item => {
          const owner = providerById.get(item.providerId);
          if (!owner) return true;
          const host = providerHost(owner.baseURL);
          const apiKeyEnv = owner.apiKeyEnv || '';
          for (const provider of list) {
            if (providerHost(provider.baseURL) !== host || (provider.apiKeyEnv || '') !== apiKeyEnv) continue;
            if ((provider.models || []).some(model => model && model.id === item.modelId)) return false;
          }
          return true;
        });
      const deleted = (Array.isArray(deletedModels) ? deletedModels : [])
        .filter(item => item && typeof item.host === 'string' && item.host && typeof item.modelId === 'string' && item.modelId)
        .filter(item => {
          for (const provider of list) {
            if (providerHost(provider.baseURL) !== item.host) continue;
            if ((provider.apiKeyEnv || '') !== (item.apiKeyEnv || '')) continue;
            if ((provider.models || []).some(model => model && model.id === item.modelId)) return false;
          }
          return true;
        });
      return { hiddenModels: hidden, deletedModels: deleted };
    };

    /** subscription host → API key → protocol, the three levels the UI shows. */
    const subscriptionTree = providers => {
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
    };

    /** Model listing URL an adapter would ask for one route (mirrors pi-ai). */
    const modelListingUrl = provider => {
      const base = String(provider?.baseURL || '').replace(/\/+$/, '');
      if (!base) return '';
      if (provider?.protocol !== 'anthropic-messages') return `${base}/models`;
      const root = base.endsWith('/v1') ? base.slice(0, -3) : base;
      return `${root}/v1/models?limit=1000`;
    };

    const snapshotKey = snapshot => `${snapshot?.host || ''}\u0000${snapshot?.apiKeyEnv || ''}`;

    const normalizeSnapshots = value => !Array.isArray(value) ? [] : value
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

    const uniqueModelCount = providers => {
      const ids = new Set();
      for (const provider of providers) for (const model of provider.models) ids.add(model.id);
      return ids.size;
    };

    /* ------------------------------------------------------------------ *
     * Hooks and shared pieces
     * ------------------------------------------------------------------ */

    function useFormSnapshot(form) {
      const subscribe = React.useCallback(listener => form.subscribe(listener), [form]);
      const getSnapshot = React.useCallback(() => form.getSnapshot(), [form]);
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    }

    function MoveMenu({ options, onSelect, disabled }) {
      const [open, setOpen] = React.useState(false);
      const boxRef = React.useRef(null);
      React.useEffect(() => {
        if (!open) return undefined;
        const close = event => {
          if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
      }, [open]);
      return h('div', { ref: boxRef, style: { position: 'relative', flex: 'none' } },
        h('button', {
          type: 'button',
          disabled,
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          onClick: () => setOpen(value => !value)
        }, '移动'),
        open
          ? h('div', {
            role: 'menu',
            style: {
              position: 'absolute',
              right: 0,
              top: '100%',
              marginTop: 4,
              zIndex: 30,
              minWidth: 150,
              maxHeight: 260,
              overflowY: 'auto',
              padding: 4,
              border: '1px solid var(--dsw-alias-border-l3)',
              borderRadius: 8,
              background: 'var(--dsw-alias-bg-module-platform, #fff)',
              boxShadow: '0 6px 20px rgba(0,0,0,0.16)'
            }
          },
            options.length === 0
              ? h('div', { style: { padding: '6px 8px', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '没有可移动的目标')
              : options.map(option => h('button', {
                key: option.id,
                type: 'button',
                role: 'menuitem',
                onClick: () => {
                  setOpen(false);
                  onSelect(option.id);
                },
                style: {
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '6px 8px',
                  border: 0,
                  borderTop: option.danger ? '1px solid var(--dsw-alias-border-l3)' : 0,
                  borderRadius: 6,
                  background: 'transparent',
                  color: option.danger ? 'var(--dsw-alias-state-error-primary, #b42318)' : 'inherit',
                  fontWeight: option.danger ? 600 : undefined,
                  cursor: 'pointer',
                  fontSize: 13
                }
              }, option.label)))
          : null);
    }

    function ModelRow({ model, status, options, onSelect, disabled }) {
      const removed = status === 'removed';
      const rowOptions = modelRowOptions(options || [], status);
      return h('div', { style: { display: 'grid', gridTemplateColumns: '8px minmax(0, 1fr) auto', gap: 8, alignItems: 'start', padding: '8px', borderBottom: '1px solid var(--dsw-alias-border-l3)', color: removed ? '#b42318' : undefined } },
        h('span', { style: { width: 8, height: 8, marginTop: 5, borderRadius: '50%', background: removed ? '#d92d20' : '#98a2b3' } }),
        h('div', { style: { minWidth: 0 } },
          h('div', { style: { fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' } }, model.name || model.id),
          h('code', { style: { display: 'block', marginTop: 3, fontSize: 11, lineHeight: 1.3, color: 'var(--dsw-alias-label-tertiary)', overflowWrap: 'anywhere' } }, model.id),
          removed ? h('small', null, '已下架') : null),
        h(MoveMenu, { options: rowOptions, onSelect, disabled }));
    }

    /** Group model rows by their derived series, keeping first-seen order. */
    const groupModelsBySeries = models => {
      const groups = [];
      const bySeries = new Map();
      for (const model of models) {
        const series = modelSeries(model.id || model.name);
        let entry = bySeries.get(series);
        if (!entry) {
          entry = { series, models: [] };
          bySeries.set(series, entry);
          groups.push(entry);
        }
        entry.models.push(model);
      }
      groups.sort((left, right) => {
        if (left.series === right.series) return 0;
        if (left.series === '其他') return 1;
        if (right.series === '其他') return -1;
        return left.series < right.series ? -1 : 1;
      });
      return groups;
    };

    function SeriesHeader({ series, count, collapsed, onToggle }) {
      return h('div', {
        role: 'button',
        tabIndex: 0,
        'aria-expanded': !collapsed,
        onClick: onToggle,
        onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') onToggle(); },
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          marginTop: 4,
          borderRadius: 6,
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: 12,
          fontWeight: 600,
          color: 'var(--dsw-alias-label-secondary)',
          background: 'var(--dsw-alias-bg-l1, rgba(127,127,127,0.06))'
        }
      },
        h('span', { 'aria-hidden': true, style: { width: 12, flex: 'none' } }, collapsed ? '▶' : '▼'),
        h('span', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, `${series}（${count}）`));
    }

    /** Flat list of model rows grouped by series (used by pending and hidden). */
    function SeriesModelList({ models, statusOf, options, onMove, disabled }) {
      const [collapsedSeries, setCollapsedSeries] = React.useState({});
      const toggleSeries = series => setCollapsedSeries(current => ({
        ...current,
        [series]: current[series] !== true
      }));
      return groupModelsBySeries(models).map(entry => {
        const seriesCollapsed = collapsedSeries[entry.series] === true;
        return h('div', { key: entry.series },
          h(SeriesHeader, {
            series: entry.series,
            count: entry.models.length,
            collapsed: seriesCollapsed,
            onToggle: () => toggleSeries(entry.series)
          }),
          seriesCollapsed
            ? null
            : entry.models.map(model => h(ModelRow, {
              key: model.id,
              model,
              status: statusOf ? statusOf(model.id) : 'available',
              options,
              disabled,
              onSelect: target => onMove(model.id, target)
            })));
      });
    }

    function GroupCard({ group, models, statusOf, groupsForMove, onRemove, onMove, onReorder, disabled, collapsed, onToggle, connected }) {
      const [confirming, setConfirming] = React.useState(false);
      const [dragState, setDragState] = React.useState(null);
      const [overState, setOverState] = React.useState(null);
      const [collapsedSeries, setCollapsedSeries] = React.useState({});

      const seriesGroups = groupModelsBySeries(models);
      const toggleSeries = series => setCollapsedSeries(current => ({
        ...current,
        [series]: current[series] !== true
      }));

      /* Reorder within one series only, leaving every other series in the
         positions it already holds in the Provider's model list. */
      const reorderSeries = (series, from, to) => {
        if (from === to) return;
        const entry = seriesGroups.find(item => item.series === series);
        if (!entry) return;
        const ids = entry.models.map(model => model.id);
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        const inSeries = new Set(entry.models.map(model => model.id));
        let cursor = 0;
        const next = [...group.modelIds].map(id => (inSeries.has(id) ? ids[cursor++] : id));
        if (onReorder) onReorder(next);
      };
      const moveOptions = [
        ...groupsForMove
          .filter(candidate => groupToken(candidate) !== groupToken(group))
          .map(candidate => ({ id: `group:${groupToken(candidate)}`, label: candidate.name })),
        { id: 'pending', label: '待分配' },
        { id: 'hidden', label: '隐藏' }
      ];
      const rows = models.length === 0
        ? h('p', { style: { margin: 0, color: 'var(--dsw-alias-label-tertiary)' } }, '暂无模型')
        : seriesGroups.map(entry => {
          const seriesCollapsed = collapsedSeries[entry.series] === true;
          const header = h(SeriesHeader, {
            series: entry.series,
            count: entry.models.length,
            collapsed: seriesCollapsed,
            onToggle: () => toggleSeries(entry.series)
          });
          const rowElements = seriesCollapsed
            ? []
            : entry.models.map((model, index) => {
              const dragged = dragState !== null && dragState.series === entry.series && dragState.index === index;
              const over = overState !== null && overState.series === entry.series && overState.index === index;
              return h('div', {
                key: model.id,
                draggable: !disabled,
                onDragStart: event => {
                  setDragState({ series: entry.series, index });
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', model.id);
                },
                onDragOver: event => {
                  if (dragState === null || dragState.series !== entry.series) return;
                  event.preventDefault();
                  if (overState === null || overState.series !== entry.series || overState.index !== index) {
                    setOverState({ series: entry.series, index });
                  }
                },
                onDragLeave: () => setOverState(current =>
                  (current !== null && current.series === entry.series && current.index === index ? null : current)),
                onDrop: event => {
                  event.preventDefault();
                  if (dragState !== null && dragState.series === entry.series) {
                    reorderSeries(entry.series, dragState.index, index);
                  }
                  setDragState(null);
                  setOverState(null);
                },
                onDragEnd: () => {
                  setDragState(null);
                  setOverState(null);
                },
                style: {
                  cursor: disabled ? undefined : 'grab',
                  opacity: dragged ? 0.4 : 1,
                  borderTop: over && dragState !== null && dragState.index !== index ? '2px solid #5b8def' : '2px solid transparent'
                }
              }, h(ModelRow, {
                model,
                status: statusOf ? statusOf(model.id) : 'available',
                options: moveOptions,
                disabled,
                onSelect: target => onMove(model.id, target)
              }));
            });
          return h('div', { key: entry.series }, header, rowElements);
        });
      return h('div', { style: { border: `2px ${connected ? 'solid' : 'dashed'} ${connected ? group.color : 'var(--dsw-alias-border-l3)'}`, borderRadius: 8, padding: 10, marginBottom: 12, opacity: connected ? 1 : 0.75 } },
        h('div', {
          role: 'button',
          tabIndex: 0,
          'aria-expanded': !collapsed,
          onClick: onToggle,
          onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') onToggle(); },
          style: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }
        },
          h('span', { 'aria-hidden': true, style: { width: 14, flex: 'none' } }, collapsed ? '▶' : '▼'),
          h('strong', { title: group.name, style: { minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, group.name),
          h('span', { style: { flex: 'none', fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, protocolLabel(group.protocol)),
          connected
            ? null
            : h('span', {
              title: '该订阅还没有这个协议的 Provider，写回前需要先接入',
              style: { flex: 'none', fontSize: 11, padding: '1px 6px', borderRadius: 999, border: '1px dashed var(--dsw-alias-border-l3)', color: 'var(--dsw-alias-label-tertiary)' }
            }, '未接入该协议'),
          h('button', { type: 'button', disabled, onClick: e => { e.stopPropagation(); setConfirming(true); }, style: { flex: 'none' } }, '删除分组')),
        confirming
          ? h('div', { style: { border: '1px solid var(--dsw-alias-state-error-primary)', borderRadius: 8, padding: '8px 10px', marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12 } }, group.planned
              ? `确认删除分组「${group.name}」？`
              : `确认删除分组「${group.name}」？保存到 DSH 时会删除对应的 Provider。`),
            h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 8 } },
              h('button', { type: 'button', disabled, onClick: () => { setConfirming(false); onRemove(); } }, '确认删除'),
              h('button', { type: 'button', disabled, onClick: () => setConfirming(false) }, '取消')))
          : null,
        collapsed ? null : rows);
    }

    /* ------------------------------------------------------------------ *
     * Tab 3: AI — model source and habits
     * ------------------------------------------------------------------ */

    const DEFAULT_AI_PROVIDER = 'deepseek-official';
    const DEFAULT_AI_MODEL = 'deepseek-flash';
    const DEEPSEEK_FALLBACK_MODELS = [
      { id: 'deepseek-flash', name: 'DeepSeek Flash' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }
    ];

    const modelListOf = value => Array.isArray(value?.models)
      ? value.models
        .filter(model => typeof model?.id === 'string')
        .map(model => ({ id: model.id, name: model.name || model.id }))
      : [];

    /** AI sources: official DeepSeek routes first, then every pi-ai provider. */
    const aiSources = (deepseekValue, accountValue, providerList) => {
      const sources = [];
      const deepseekModels = modelListOf(deepseekValue);
      sources.push({
        id: DEFAULT_AI_PROVIDER,
        label: 'DeepSeek 官方',
        models: deepseekModels.length > 0 ? deepseekModels : DEEPSEEK_FALLBACK_MODELS
      });
      const accountModels = modelListOf(accountValue);
      if (accountModels.length > 0) {
        sources.push({ id: 'deepseek-account', label: 'DeepSeek 账号', models: accountModels });
      }
      for (const provider of providerList) {
        sources.push({
          id: provider.providerId,
          label: provider.displayName || provider.providerId,
          models: provider.models
        });
      }
      return sources;
    };

    function AiView({ value, write, setFields, writable, busy, providerList, deepseekValue, accountValue }) {
      const [habit, setHabit] = React.useState(typeof value.organizationHabit === 'string' ? value.organizationHabit : '');
      React.useEffect(() => {
        setHabit(typeof value.organizationHabit === 'string' ? value.organizationHabit : '');
      }, [value.organizationHabit]);

      const sources = aiSources(deepseekValue, accountValue, providerList);
      const currentProvider = typeof value.aiProvider === 'string' && value.aiProvider ? value.aiProvider : DEFAULT_AI_PROVIDER;
      const source = sources.find(item => item.id === currentProvider) || sources[0];
      const currentModel = typeof value.aiModel === 'string' && value.aiModel ? value.aiModel : DEFAULT_AI_MODEL;
      const modelKnown = source.models.some(model => model.id === currentModel);

      const changeProvider = providerId => {
        const next = sources.find(item => item.id === providerId);
        const firstModel = next?.models[0]?.id || DEFAULT_AI_MODEL;
        setFields({ aiProvider: providerId, aiModel: firstModel });
      };

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
        h('div', null,
          h('label', { style: { display: 'block', fontWeight: 600, marginBottom: 6 } }, 'AI 模型来源'),
          h('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' } },
            h('label', null, '供应商 ',
              h('select', {
                value: source.id,
                disabled: busy || !writable,
                onChange: e => changeProvider(e.target.value)
              }, sources.map(item => h('option', { key: item.id, value: item.id }, item.label)))),
            h('label', null, '模型 ',
              h('select', {
                value: currentModel,
                disabled: busy || !writable || source.models.length === 0,
                onChange: e => write('aiModel', e.target.value)
              },
                modelKnown ? null : h('option', { value: currentModel }, `${currentModel}（当前配置）`),
                source.models.map(model => h('option', { key: model.id, value: model.id }, model.name === model.id ? model.id : `${model.name} (${model.id})`))))),
          h('p', { style: { margin: '6px 0 0', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
            source.id === DEFAULT_AI_PROVIDER && currentModel === DEFAULT_AI_MODEL
              ? '当前使用默认来源：DeepSeek 官方 Flash。'
              : `当前：${source.label} / ${currentModel}`)),
        h('div', null,
          h('label', { style: { display: 'block', fontWeight: 600, marginBottom: 6 } }, '模型组织习惯'),
          h('textarea', {
            value: habit,
            rows: 5,
            disabled: busy || !writable,
            onChange: e => setHabit(e.target.value),
            placeholder: '例如：新模型优先参考同系列模型所在分组，无法判断时不要加入主力组。',
            style: { width: '100%', boxSizing: 'border-box', resize: 'vertical' }
          }),
          h('button', { type: 'button', disabled: busy || !writable, onClick: () => write('organizationHabit', habit), style: { marginTop: 8 } }, '保存组织习惯')),
        h('div', { style: { display: 'flex', gap: 16, flexWrap: 'wrap' } },
          h('label', null, '新增模型 ',
            h('select', { value: value.newModelPolicy ?? 'review', disabled: busy || !writable, onChange: e => write('newModelPolicy', e.target.value) },
              h('option', { value: 'review' }, '发现后等待评估'),
              h('option', { value: 'hide' }, '默认建议隐藏'))),
          h('label', null, '下架模型 ',
            h('select', { value: value.removedModelPolicy ?? 'keep', disabled: busy || !writable, onChange: e => write('removedModelPolicy', e.target.value) },
              h('option', { value: 'keep' }, '保留配置，等待确认'),
              h('option', { value: 'review' }, '标记为需要复核')))),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('button', { type: 'button', disabled: true, title: 'AI 能力待开发' }, '让 AI 总结当前分组习惯'),
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '待开发')));
    }

    /** Keep one tab's render failure from blanking the whole settings panel. */
    const TabErrorBoundary = typeof React.Component === 'function'
      ? class TabErrorBoundary extends React.Component {
        constructor(props) {
          super(props);
          this.state = { error: null };
        }
        static getDerivedStateFromError(error) {
          return { error };
        }
        render() {
          if (this.state.error) {
            return h('p', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } },
              `此标签页渲染失败：${String(this.state.error?.message || this.state.error)}`);
          }
          return this.props.children;
        }
      }
      : ({ children }) => children;

    function SectionShell({ title, open, onToggle, boxed = false, action, children }) {
      const isOpen = open === true;
      return h('div', {
        style: boxed
          ? { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 10, padding: '10px 12px', marginBottom: 10 }
          : { marginBottom: 12 }
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', {
            role: 'button',
            tabIndex: 0,
            'aria-expanded': isOpen,
            onClick: onToggle,
            onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') onToggle(); },
            style: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none', flex: 1, minWidth: 0 }
          },
            h('span', { 'aria-hidden': true, style: { width: 14, flex: 'none' } }, isOpen ? '▼' : '▶'),
            h('h4', { style: { margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title)),
          action || null),
        isOpen
          ? h('div', { style: { marginTop: 8 } }, children)
          : null);
    }

    /* ------------------------------------------------------------------ *
     * Tab 1: 同步 — execution only, nested by host → key → protocol
     * ------------------------------------------------------------------ */

    function SyncView({ value, tree, providersUnavailable }) {
      const hostCards = tree.map(hostNode => {
        const allProviders = hostNode.keys.flatMap(keyNode => keyNode.protocols.flatMap(protoNode => protoNode.providers));
        let protocolCount = 0;
        for (const keyNode of hostNode.keys) protocolCount += keyNode.protocols.length;

        const keyBlocks = hostNode.keys.map(keyNode => {
          const keyProviders = keyNode.protocols.flatMap(protocolNode => protocolNode.providers);
          const keyProviderIds = new Set(keyProviders.map(provider => provider.providerId));
          const keyHiddenIds = new Set(hiddenOf(value.hiddenModels)
            .filter(item => keyProviderIds.has(item.providerId))
            .map(item => item.modelId));
          const keyDeletedIds = new Set(deletedOf(value.deletedModels)
            .filter(item => item.host === hostNode.host && item.apiKeyEnv === (keyNode.apiKeyEnv || ''))
            .map(item => item.modelId));
          const protocolRows = keyNode.protocols.map(protoNode => {
            const groupCount = projectGroups({
              storedGroups: groupsOf(value.modelGroups),
              providers: protoNode.providers,
              host: hostNode.host,
              apiKeyEnv: keyNode.apiKeyEnv || '',
              protocol: protoNode.protocol,
              hiddenIds: keyHiddenIds,
              deletedIds: keyDeletedIds
            }).length;
            return h('div', { key: protoNode.protocol, style: { display: 'flex', alignItems: 'baseline', gap: 10, padding: '3px 0' } },
              h('span', { style: { minWidth: 0 } }, protocolLabel(protoNode.protocol)),
              h('span', { style: { marginLeft: 'auto', flex: 'none', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
                `${uniqueModelCount(protoNode.providers)} 个模型 · ${groupCount} 组`));
          });
          return h('div', {
            key: keyNode.apiKeyEnv || 'no-key',
            style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 10, padding: '8px 10px', marginTop: 8 }
          },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', marginBottom: 4, overflowWrap: 'anywhere' } },
              keyNode.apiKeyEnv || 'API Key 未指定'),
            protocolRows);
        });

        return h('div', { key: hostNode.host, style: { marginBottom: 16 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
            h('span', { style: { minWidth: 0, overflowWrap: 'anywhere', fontSize: 13, fontWeight: 500, color: 'var(--dsw-alias-label-tertiary)' } },
              hostNode.host || '订阅链接未设置'),
            h('span', { style: { marginLeft: 'auto', flex: 'none', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
              `${hostNode.keys.length} 个 Key · ${protocolCount} 个协议 · ${uniqueModelCount(allProviders)} 个模型`)),
          keyBlocks);
      });

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
          h('button', { type: 'button', disabled: true, title: '一键检查并生成整体修改计划的能力待开发' }, '全部更新'),
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '一键检查与整体改配置仍待开发；单个订阅请在「更新设置」里预览并保存到 DSH')),
        h('div', null,
          h('h4', { style: { margin: '0 0 8px' } }, '已有模型组'),
          tree.length === 0
            ? h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, providersUnavailable ? '未发现 llm-pi-ai 设置。' : '当前没有可读取的自定义 Provider。')
            : hostCards));
    }

    /* ------------------------------------------------------------------ *
     * Tab 2: 设置 — pick host → key → protocol, then edit that scope
     * ------------------------------------------------------------------ */

    function SettingsView({ value, tree, writable, busy, write, setFields, getLlmRemote, getCredentialsRemote, providerValue, writeProviders, providersWritable, providersUnavailable, draftGroups, setDraftGroups, draftHidden, setDraftHidden, draftDeleted, setDraftDeleted, onReload, dshProtocols }) {
      /* The picker offers what DSH itself accepts, not what this subscription
         happens to have configured: a face may be planned before its route exists. */
      const protocols = Array.isArray(dshProtocols) && dshProtocols.length > 0 ? dshProtocols : FALLBACK_PROTOCOLS;
      const [selection, setSelection] = React.useState(null);
      const [fetching, setFetching] = React.useState(false);
      const [fetchError, setFetchError] = React.useState('');
      const [fetchNotice, setFetchNotice] = React.useState('');
      const [editing, setEditing] = React.useState(false);
      const [editDraft, setEditDraft] = React.useState({ baseURL: '', newKey: '' });
      const [editError, setEditError] = React.useState('');
      const [credentialState, setCredentialState] = React.useState({ status: 'unknown' });
      const [creating, setCreating] = React.useState(false);
      const [createDraft, setCreateDraft] = React.useState({ name: '', protocol: '' });
      const [createError, setCreateError] = React.useState('');
      const [openKey, setOpenKey] = React.useState(null);
      const [draftNotice, setDraftNotice] = React.useState('');
      const [draftError, setDraftError] = React.useState('');

      if (tree.length === 0) {
        return h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, providersUnavailable ? '未发现 llm-pi-ai 设置。' : '当前没有可读取的自定义 Provider。');
      }

      const groupsValue = draftGroups ?? value.modelGroups;
      const hiddenValue = draftHidden ?? value.hiddenModels;
      const deletedValue = draftDeleted ?? value.deletedModels;
      const settingsValue = { ...value, modelGroups: groupsValue, hiddenModels: hiddenValue, deletedModels: deletedValue };
      const dirty = draftGroups !== null || draftHidden !== null || draftDeleted !== null;

      const subscriptions = tree.flatMap(hostItem =>
        hostItem.keys.map(keyItem => ({
          host: hostItem.host,
          apiKeyEnv: keyItem.apiKeyEnv || '',
          hostNode: hostItem,
          keyNode: keyItem,
          value: `${hostItem.host}\u0000${keyItem.apiKeyEnv || ''}`
        })));

      const currentSubscription = subscriptions.find(item =>
        item.hostNode.host === selection?.host && item.apiKeyEnv === (selection?.apiKeyEnv || ''))
        || subscriptions[0];

      const hostNode = currentSubscription.hostNode;
      const keyNode = currentSubscription.keyNode;
      const board = keyNode.protocols.flatMap(protocolItem => protocolItem.providers);
      const provider = board[0];
      const providerIds = new Set(board.map(item => item.providerId));
      const subHost = hostNode.host;
      const subKey = keyNode.apiKeyEnv || '';
      const connectedProtocols = new Set(board.map(item => item.protocol));
      const scopedDeleted = deletedOf(settingsValue.deletedModels)
        .filter(item => item.host === subHost && item.apiKeyEnv === subKey);
      const deletedIds = new Set(scopedDeleted.map(item => item.modelId));
      const hidden = hiddenOf(settingsValue.hiddenModels).filter(item => providerIds.has(item.providerId));
      const hiddenIds = new Set(hidden.map(item => item.modelId));

      /* One face per protocol: connected faces come from routes, disconnected
         ones only from groups the user already planned for that protocol. */
      const faces = new Map();
      for (const route of board) {
        let face = faces.get(route.protocol);
        if (!face) {
          face = { protocol: route.protocol, providers: [] };
          faces.set(route.protocol, face);
        }
        face.providers.push(route);
      }
      for (const group of groupsOf(settingsValue.modelGroups)) {
        if (group.host !== subHost || group.apiKeyEnv !== subKey) continue;
        if (faces.has(group.protocol)) continue;
        faces.set(group.protocol, { protocol: group.protocol, providers: [] });
      }
      const faceList = [...faces.values()];
      const storedGroups = groupsOf(settingsValue.modelGroups);
      const scopedGroups = faceList.flatMap(face => projectGroups({
        storedGroups,
        providers: face.providers,
        host: subHost,
        apiKeyEnv: subKey,
        protocol: face.protocol,
        hiddenIds,
        deletedIds
      }));
      const states = statesOf(settingsValue.modelStates);
      const statusOf = modelId => {
        for (const item of board) {
          const status = states.get(modelKey(item.providerId, item.protocol, modelId));
          if (status) return status;
        }
        return 'available';
      };

      const snapshots = normalizeSnapshots(settingsValue.upstreamSnapshots);
      const scopedSnapshot = snapshots.find(item =>
        item.host === hostNode.host && item.apiKeyEnv === (keyNode.apiKeyEnv || ''));

      const models = [];
      for (const item of board) for (const model of item.models) if (!models.some(existing => existing.id === model.id)) models.push(model);
      for (const model of (scopedSnapshot?.models || [])) {
        if (!models.some(existing => existing.id === model.id)) models.push({ id: model.id, name: model.name || model.id });
      }
      for (const group of scopedGroups) for (const id of group.modelIds) if (!models.some(existing => existing.id === id)) models.push({ id, name: id });
      for (const item of hidden) if (!models.some(existing => existing.id === item.modelId)) models.push({ id: item.modelId, name: item.modelId });
      const visibleModels = deletedIds.size === 0 ? models : models.filter(model => !deletedIds.has(model.id));

      const assigned = new Map();
      scopedGroups.forEach(group => group.modelIds.forEach(id => assigned.set(id, group)));
      const pending = visibleModels.filter(model => !assigned.has(model.id) && !hiddenIds.has(model.id));
      const hiddenModels = visibleModels.filter(model => !assigned.has(model.id) && hiddenIds.has(model.id));
      const modelById = new Map(visibleModels.map(model => [model.id, model]));
      const knownIds = new Set();
      for (const route of board) for (const model of route.models) knownIds.add(model.id);
      for (const group of scopedGroups) for (const id of group.modelIds) knownIds.add(id);
      for (const item of hidden) knownIds.add(item.modelId);
      const ignoredIds = [...hidden.map(item => item.modelId), ...scopedDeleted.map(item => item.modelId)];
      const diff = scopedSnapshot
        ? diffModels(scopedSnapshot.models, [...knownIds], ignoredIds)
        : null;

      const allGroups = groupsOf(settingsValue.modelGroups);
      const setGroups = next => {
        setDraftNotice('');
        setDraftError('');
        setDraftGroups([
          ...allGroups.filter(group => !(group.host === subHost && group.apiKeyEnv === subKey)),
          ...next
        ].map(({ connected, ...group }) => ({
          ...group,
          disabled: group.disabled === true,
          providerId: group.providerId || '',
          providerBacked: group.providerBacked === true,
          planned: group.planned === true
        })));
      };
      const replaceScopedGroups = setGroups;

      const deleteModel = modelId => {
        setDraftNotice('');
        setDraftError('');
        setGroups(scopedGroups.map(group => ({
          ...group,
          modelIds: group.modelIds.filter(id => id !== modelId)
        })));
        setHidden(hiddenOf(settingsValue.hiddenModels)
          .filter(item => !(providerIds.has(item.providerId) && item.modelId === modelId)));
        if (!scopedDeleted.some(item => item.modelId === modelId)) {
          setDraftDeleted([...deletedOf(settingsValue.deletedModels), {
            host: subHost,
            apiKeyEnv: subKey,
            modelId
          }]);
        }
      };

      const moveModel = (modelId, target) => {
        if (target === 'delete') {
          deleteModel(modelId);
          return;
        }
        const strippedGroups = scopedGroups.map(group => ({
          ...group,
          modelIds: group.modelIds.filter(id => id !== modelId)
        }));
        const hiddenWithoutModel = hiddenOf(settingsValue.hiddenModels)
          .filter(item => !(providerIds.has(item.providerId) && item.modelId === modelId));

        if (target === 'pending') {
          setGroups(strippedGroups);
          setHidden(hiddenWithoutModel);
          return;
        }
        if (target === 'hidden') {
          const owner = board.find(route => route.models.some(model => model.id === modelId)) || provider;
          setGroups(strippedGroups);
          setHidden([
            ...hiddenWithoutModel,
            { providerId: owner.providerId, protocol: owner.protocol, modelId, reason: '用户在设置页隐藏', hiddenAt: new Date().toISOString() }
          ]);
          return;
        }
        if (target.startsWith('group:')) {
          const wanted = target.slice('group:'.length);
          setGroups(scopedGroups.map(group => ({
            ...group,
            modelIds: groupToken(group) === wanted
              ? [...new Set([...group.modelIds, modelId])]
              : group.modelIds.filter(id => id !== modelId)
          })));
          setHidden(hiddenWithoutModel);
        }
      };

      const removeGroup = token => {
        const target = scopedGroups.find(group => groupToken(group) === token);
        const next = scopedGroups.filter(group => groupToken(group) !== token);
        if (target && !target.planned) next.push({ ...target, modelIds: [], disabled: true });
        replaceScopedGroups(next);
      };

      const openCreator = () => {
        setCreateError('');
        const preferred = protocols.includes(board[0]?.protocol) ? board[0].protocol : protocols[0];
        setCreateDraft({ name: '', protocol: preferred || '' });
        setCreating(true);
      };

      const createGroup = () => {
        const name = createDraft.name.trim();
        const protocol = createDraft.protocol;
        if (!name) { setCreateError('分组名不能为空。'); return; }
        if (!protocols.includes(protocol)) { setCreateError('请选择一个 DSH 支持的协议。'); return; }
        if (scopedGroups.some(group => group.protocol === protocol && group.name === name)) {
          setCreateError('该协议下已有同名分组，请换一个名字。');
          return;
        }
        let providerId = generateGroupProviderId(subHost, subKey, protocol, name);
        let suffix = 2;
        while (scopedGroups.some(group => group.providerId === providerId)
          || allGroups.some(group => group.providerId === providerId)) {
          providerId = `${generateGroupProviderId(subHost, subKey, protocol, name)}-${suffix}`;
          suffix += 1;
        }
        setCreating(false);
        replaceScopedGroups([...scopedGroups, {
          host: subHost,
          apiKeyEnv: subKey,
          protocol,
          name,
          providerId,
          providerBacked: false,
          planned: true,
          color: GROUP_COLORS[scopedGroups.length % GROUP_COLORS.length],
          modelIds: []
        }]);
      };

      const setHidden = next => {
        setDraftNotice('');
        setDraftError('');
        setDraftHidden(next);
      };
      const hostProviders = board;
      const hostSelect = h('select', {
        value: currentSubscription.value,
        onChange: e => {
          const picked = subscriptions.find(item => item.value === e.target.value);
          setSelection(picked ? { host: picked.host, apiKeyEnv: picked.apiKeyEnv } : null);
        },
        style: { minWidth: 0, flex: 1, maxWidth: 240 }
      }, subscriptions.map(item => h('option', { key: item.value, value: item.value },
        `${item.host || '未设置域名'} · ${item.apiKeyEnv || '未指定 Key'}`)));

      const fetchModels = async () => {
        const llmRemote = getLlmRemote?.();
        if (!llmRemote) {
          setFetchError('当前环境没有可用的模型发现服务。');
          return;
        }
        setFetching(true);
        setFetchError('');
        setFetchNotice('');
        try {
          const next = normalizeSnapshots(settingsValue.upstreamSnapshots);
          let nextStates = Array.isArray(settingsValue.modelStates) ? settingsValue.modelStates : [];
          const cache = new Map();
          let fetchedTotal = 0;
          let addedTotal = 0;
          let removedTotal = 0;

          for (const keyItem of hostNode.keys) {
            const routes = keyItem.protocols.flatMap(protocolItem => protocolItem.providers);
            const route = routes[0];
            if (!route) continue;

            const listing = modelListingUrl(route);
            let models = cache.get(listing);
            if (!models) {
              const result = await llmRemote.discoverModels('llm-pi-ai', {
                provider: route.providerId,
                baseURL: route.baseURL,
                api: route.protocol
              });
              if (!result.ok) {
                throw new Error(result.error?.message || '更新模型列表失败');
              }
              models = (result.value || [])
                .filter(model => model && typeof model.id === 'string' && model.id)
                .map(model => ({ id: model.id, name: typeof model.name === 'string' ? model.name : '' }));
              cache.set(listing, models);
            }

            fetchedTotal += models.length;
            const scopedProviders = new Set(routes.map(item => item.providerId));
            const scopedHidden = hiddenOf(settingsValue.hiddenModels)
              .filter(item => scopedProviders.has(item.providerId));
            const scopedHiddenIds = new Set(scopedHidden.map(item => item.modelId));
            const scopedDeletedIds = new Set(deletedOf(settingsValue.deletedModels)
              .filter(item => item.host === hostNode.host && item.apiKeyEnv === (keyItem.apiKeyEnv || ''))
              .map(item => item.modelId));
            const known = new Set();
            for (const item of routes) for (const model of item.models) known.add(model.id);
            for (const item of scopedHidden) known.add(item.modelId);
            for (const modelId of scopedDeletedIds) known.add(modelId);
            const ignoredIds = [...scopedHiddenIds, ...scopedDeletedIds];

            const targets = [];
            const storedGroups = groupsOf(settingsValue.modelGroups);
            const faceProtocols = [];
            for (const protocolItem of keyItem.protocols) faceProtocols.push(protocolItem.protocol);
            for (const group of storedGroups) {
              if (group.host !== hostNode.host || group.apiKeyEnv !== (keyItem.apiKeyEnv || '')) continue;
              if (!faceProtocols.includes(group.protocol)) faceProtocols.push(group.protocol);
            }
            for (const protocol of faceProtocols) {
              const protocolItem = keyItem.protocols.find(item => item.protocol === protocol);
              const faceProviders = protocolItem ? protocolItem.providers : [];
              const groups = projectGroups({
                storedGroups,
                providers: faceProviders,
                host: hostNode.host,
                apiKeyEnv: keyItem.apiKeyEnv || '',
                protocol,
                hiddenIds: scopedHiddenIds,
                deletedIds: scopedDeletedIds
              });
              for (const group of groups) {
                for (const id of group.modelIds) known.add(id);
                if (!group.planned && group.providerId) {
                targets.push({
                    providerId: group.providerId,
                    protocol: group.protocol,
                    modelIds: group.modelIds
                });
                }
              }
            }

            const diff = diffModels(models, [...known], ignoredIds);
            addedTotal += diff.added.length;
            removedTotal += diff.removed.length;
            nextStates = reconcileModelStates(nextStates, targets, new Set(models.map(model => model.id)));

            const entry = {
              host: hostNode.host,
              apiKeyEnv: keyItem.apiKeyEnv || '',
              fetchedAt: new Date().toISOString(),
              models
            };
            const index = next.findIndex(item => snapshotKey(item) === snapshotKey(entry));
            if (index >= 0) next[index] = entry;
            else next.push(entry);
          }

          const saved = await setFields({ upstreamSnapshots: next, modelStates: nextStates });
          if (saved === false) {
            setFetchError('模型列表已获取，但保存快照失败：设置可能已被其他改动更新，请重试。');
            return;
          }
          setFetchNotice(`已获取 ${fetchedTotal} 条模型记录：新增 ${addedTotal} 个，下架 ${removedTotal} 个。下架只做标记，不会改动 DSH 配置。`);
        } catch (error) {
          setFetchError(`获取失败：${String(error?.message || error)}。未写入快照，模型状态保持不变。`);
        } finally {
          setFetching(false);
        }
      };

      const openEditor = () => {
        setEditError('');
        setCredentialState({ status: 'unknown' });
        setEditDraft({ baseURL: provider.baseURL || '', newKey: '' });
        setEditing(true);
        const credentials = getCredentialsRemote?.();
        const ref = keyNode.apiKeyEnv;
        if (!credentials || !ref) {
          setCredentialState({ status: ref ? 'unknown' : 'none' });
          return;
        }
        credentials.describe([ref])
          .then(result => {
            if (!result.ok) {
              setCredentialState({ status: 'unknown' });
              return;
            }
            const info = result.value?.[ref];
            setCredentialState({ status: info?.configured ? 'configured' : 'missing', writable: info?.writable === true });
          })
          .catch(() => setCredentialState({ status: 'unknown' }));
      };

      const saveEdit = async () => {
        const baseURL = editDraft.baseURL.trim();
        if (!baseURL) {
          setEditError('订阅链接不能为空。');
          return;
        }
        const newKey = editDraft.newKey.trim();
        try {
          if (newKey) {
            const credentials = getCredentialsRemote?.();
            if (!credentials) throw new Error('当前环境没有可用的凭据服务。');
            const written = await credentials.set(keyNode.apiKeyEnv, newKey);
            if (!written.ok) throw new Error(written.error?.message || '写入凭据失败');
          }
          if (baseURL !== (provider.baseURL || '')) {
            const base = providerValue?.providers || {};
            const next = { ...base };
            for (const item of hostProviders) {
              next[item.providerId] = { ...(base[item.providerId] || {}), baseURL };
            }
            const ok = await writeProviders(next);
            if (!ok) throw new Error('Host 拒绝了这次写入：配置可能已被其他改动更新，或字段校验未通过。');
          }
          setEditing(false);
          setFetchNotice(newKey
            ? `已用新密钥覆盖 ${keyNode.apiKeyEnv}，并保持引用名不变。`
            : '订阅链接已更新。');
        } catch (error) {
          setEditError(`保存失败：${String(error?.message || error)}`);
        }
      };

      const saveDraft = async () => {
        try {
          const fields = {};
          if (draftGroups !== null) fields.modelGroups = draftGroups;
          if (draftHidden !== null) fields.hiddenModels = draftHidden;
          if (draftDeleted !== null) fields.deletedModels = draftDeleted;
          if (Object.keys(fields).length === 0) return;
          await setFields(fields);
          setDraftGroups(null);
          setDraftHidden(null);
          setDraftDeleted(null);
          setDraftNotice('已保存到插件设置（未写入 DSH）。');
        } catch (error) {
          setDraftError(`保存失败：${String(error?.message || error)}`);
        }
      };

      const reloadDraft = async () => {
        setDraftError('');
        setDraftNotice('');
        setEditing(false);
        setCreating(false);
        if (onReload) await onReload();
        setDraftNotice('已从 DSH 重新读取当前模型配置，并丢弃未写入 DSH 的改动。');
      };

      const diffRow = (label, items, removed) => h('div', {
        style: { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', fontSize: 12 }
      },
        h('strong', { style: { flex: 'none', color: removed && items.length ? '#b42318' : undefined } }, `${label}（${items.length}）`),
        items.length === 0
          ? h('span', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, '无')
          : items.map(item => h('code', {
            key: item.id,
            style: { fontSize: 11, color: removed ? '#b42318' : undefined, overflowWrap: 'anywhere' }
          }, item.name && item.name !== item.id ? `${item.name} (${item.id})` : item.id)));

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' } },
          h('span', { style: { flex: 'none', width: 42, fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '订阅'),
          hostSelect,
          h('button', { type: 'button', disabled: fetching || !writable, title: '从上游更新该订阅的模型列表', onClick: fetchModels, style: { flex: 'none' } },
            fetching ? '更新中…' : '更新'),
          h('button', { type: 'button', disabled: busy || !providersWritable, title: '修改该订阅的订阅链接或密钥', onClick: openEditor, style: { flex: 'none' } }, '编辑'),
          h('button', { type: 'button', disabled: true, title: '添加订阅的能力待开发', style: { flex: 'none' } }, '添加'),
          h('button', { type: 'button', disabled: true, title: '删除订阅的能力待开发', style: { flex: 'none' } }, '删除')),
        dirty
          ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', border: '1px solid var(--dsw-alias-state-warn-primary)', borderRadius: 8, padding: '6px 10px' } },
            h('span', { style: { fontSize: 12 } }, '改动会在停止操作后半秒自动保存到插件设置；写入 DSH 请用顶部「保存到 DSH…」'),
            h('button', { type: 'button', disabled: busy, onClick: saveDraft }, '立即保存草稿'),
            h('button', { type: 'button', onClick: reloadDraft }, '重新加载'))
          : null,
        draftNotice ? h('div', { role: 'status', style: { fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' } }, draftNotice) : null,
        draftError ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, draftError) : null,
        scopedSnapshot?.fetchedAt
          ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } },
            `上次获取：${new Date(scopedSnapshot.fetchedAt).toLocaleString()} · ${scopedSnapshot.models.length} 个模型`)
          : null,
        scopedSnapshot && diff
          ? h('div', { style: { border: '1px dashed var(--dsw-alias-border-l3)', borderRadius: 10, padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)' } }, '差异（以上次成功获取为准）'),
            diffRow('新增', diff.added.map(model => ({ id: model.id, name: model.name || model.id })), false),
            diffRow('下架', diff.removed.map(id => modelById.get(id) || { id, name: id }), true))
          : null,
        editing
          ? h('div', { style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } },
              '订阅链接保存后会写入 DSH 的 llm-pi-ai 配置；密钥始终只写入 DSH 凭据库。'),
            h('div', { style: { fontSize: 12 } },
              '凭据引用：',
              h('code', null, keyNode.apiKeyEnv || '未指定'),
              h('span', { style: { marginLeft: 8, color: 'var(--dsw-alias-label-tertiary)' } },
                credentialState.status === 'configured'
                  ? (credentialState.writable === false ? '已配置（不可写）' : '已配置')
                  : credentialState.status === 'missing'
                    ? '尚未配置'
                    : credentialState.status === 'none'
                      ? '该 Provider 未使用凭据'
                      : '状态未知')),
            h('label', { style: { fontSize: 12 } }, '订阅链接',
              h('input', { value: editDraft.baseURL, onChange: e => setEditDraft({ ...editDraft, baseURL: e.target.value }), style: { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 } })),
            h('label', { style: { fontSize: 12 } }, '新的 API Key（留空则不修改）',
              h('input', {
                type: 'password',
                autoComplete: 'new-password',
                value: editDraft.newKey,
                placeholder: '留空表示保持系统当前维护的密钥不变',
                onChange: e => setEditDraft({ ...editDraft, newKey: e.target.value }),
                style: { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }
              })),
            h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } },
              `保存后会用新密钥覆盖 ${keyNode.apiKeyEnv || '该引用'}，引用名不变；旧密钥不可恢复。`),
            editError ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, editError) : null,
            h('div', { style: { display: 'flex', gap: 8 } },
              h('button', { type: 'button', disabled: busy, onClick: saveEdit }, '保存'),
              h('button', { type: 'button', disabled: busy, onClick: () => setEditing(false) }, '取消')))
          : null,
        fetchNotice ? h('div', { role: 'status', style: { fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' } }, fetchNotice) : null,
        fetchError ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, fetchError) : null,
        h('div', { style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 12, padding: '10px 12px' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 } },
            h('h4', { style: { margin: 0 } }, `已分组（${scopedGroups.length}）`),
            h('button', { type: 'button', disabled: busy || !writable, onClick: openCreator, style: { marginLeft: 'auto', flex: 'none' } }, '新增分组')),
          creating
            ? h('div', { style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 } },
              h('label', { style: { fontSize: 12 } }, '分组名',
                h('input', {
                  value: createDraft.name,
                  placeholder: '例如 主力组',
                  onChange: e => setCreateDraft({ ...createDraft, name: e.target.value }),
                  style: { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }
                })),
              h('label', { style: { fontSize: 12 } }, '协议',
                h('select', {
                  value: createDraft.protocol,
                  onChange: e => setCreateDraft({ ...createDraft, protocol: e.target.value }),
                  style: { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }
                }, protocols.map(item => h('option', { key: item, value: item }, protocolLabel(item))))),
              createError ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, createError) : null,
              h('div', { style: { display: 'flex', gap: 8 } },
                h('button', { type: 'button', disabled: busy || !writable, onClick: createGroup }, '创建'),
                h('button', { type: 'button', disabled: busy, onClick: () => setCreating(false) }, '取消')))
            : null,
          scopedGroups.map(group => {
            const token = groupToken(group);
            const key = `group:${token}`;
            return h(GroupCard, {
              key: token,
              group,
              collapsed: openKey !== key,
              onToggle: () => setOpenKey(current => (current === key ? null : key)),
              models: group.modelIds.map(id => modelById.get(id) || { id, name: id }),
              statusOf,
              groupsForMove: scopedGroups,
              connected: connectedProtocols.has(group.protocol),
              disabled: busy || !writable,
              onRemove: () => removeGroup(token),
              onMove: moveModel,
              onReorder: ids => replaceScopedGroups(scopedGroups.map(item => groupToken(item) === token ? { ...item, modelIds: ids } : item))
            });
          })),
        h('div', { style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 12, padding: '10px 12px', marginTop: 12 } },
          h('h4', { style: { margin: '0 0 8px' } }, `未分组（${pending.length + hiddenModels.length}）`),
          h(SectionShell, {
            title: `待分配（${pending.length}）`,
            boxed: true,
            open: openKey === 'pending',
            onToggle: () => setOpenKey(current => (current === 'pending' ? null : 'pending'))
          },
            pending.length === 0
              ? h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, '没有待分配模型。')
              : h(SeriesModelList, {
                models: pending,
                statusOf,
                options: [
                  ...scopedGroups.map(group => ({ id: `group:${groupToken(group)}`, label: group.name })),
                  { id: 'hidden', label: '隐藏' }
                ],
                onMove: moveModel,
                disabled: busy || !writable
              })),
          h(SectionShell, {
            title: `隐藏（${hiddenModels.length}）`,
            boxed: true,
            open: openKey === 'hidden',
            onToggle: () => setOpenKey(current => (current === 'hidden' ? null : 'hidden'))
          },
            hiddenModels.length === 0
              ? h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, '没有隐藏模型。')
              : h(SeriesModelList, {
                models: hiddenModels,
                statusOf,
                options: [
                  ...scopedGroups.map(group => ({ id: `group:${groupToken(group)}`, label: group.name })),
                  { id: 'pending', label: '待分配' }
                ],
                onMove: moveModel,
                disabled: busy || !writable
              }))));
    }


    /* ------------------------------------------------------------------ *
     * Settings section with two tabs
     * ------------------------------------------------------------------ */

    function ModelUpdateSection({ form, providerForm, deepseekForm, accountForm, getLlmRemote, getCredentialsRemote, getSettingsRemote, getSettingsSchema, refreshSettings }) {
      const settings = useFormSnapshot(form);
      const providers = useFormSnapshot(providerForm);
      const deepseek = useFormSnapshot(deepseekForm);
      const account = useFormSnapshot(accountForm);
      const [tab, setTab] = React.useState('overview');
      const [message, setMessage] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [draftGroups, setDraftGroups] = React.useState(null);
      const [draftHidden, setDraftHidden] = React.useState(null);
      const [draftDeleted, setDraftDeleted] = React.useState(null);
      const [dshProtocols, setDshProtocols] = React.useState(FALLBACK_PROTOCOLS);
      const [saveOpen, setSaveOpen] = React.useState(false);
      const [savePlan, setSavePlan] = React.useState(null);
      const [saveRevision, setSaveRevision] = React.useState(undefined);
      const [saveSaving, setSaveSaving] = React.useState(false);
      const [saveError, setSaveError] = React.useState('');

      /* Read the protocols off the owning schema instead of hardcoding them, so
         a DSH release that adds one widens this picker with no code change. */
      React.useEffect(() => {
        let alive = true;
        const load = async () => {
          try {
            const remote = getSettingsRemote?.();
            const schemaService = getSettingsSchema?.();
            if (!remote || !schemaService) return;
            const answer = await remote.describe();
            if (!answer?.ok) return;
            const namespace = answer.value?.namespaces?.find(item => item.ns === 'llm-pi-ai');
            if (!namespace) return;
            const root = schemaService.rehydrate(namespace.schema);
            const node = schemaService.nodeAtPath(root, ['providers', '\u0000probe', 'api']);
            const list = (node?.list ?? [])
              .map(entry => entry?.value)
              .filter(value => typeof value === 'string');
            if (alive && list.length > 0) setDshProtocols(list);
          } catch {
            /* Keep the fallback list; the picker only narrows if DSH grows. */
          }
        };
        void load();
        return () => { alive = false; };
      }, []);

      const rawValue = settings.value || {};
      const providerList = providersOf(providers.value);
      const value = {
        ...rawValue,
        modelGroups: bindGroups(migrateGroups(rawValue.modelGroups, providerList), providerList)
      };
      const providerValue = providers.value;
      const writeProviders = next => providerForm.set('providers', next);
      const tree = subscriptionTree(providerList);
      const providersUnavailable = providers.status === 'unavailable';
      const currentDraftGroups = draftGroups ?? value.modelGroups;
      const currentDraftHidden = draftHidden ?? value.hiddenModels;
      const currentDraftDeleted = draftDeleted ?? value.deletedModels;

      const setFields = async fields => {
        setBusy(true);
        setMessage('');
        try {
          let ok = true;
          for (const [field, next] of Object.entries(fields)) {
            const accepted = await form.set(field, next);
            ok = accepted && ok;
          }
          setMessage(ok
            ? '已保存到插件设置（DSH 配置未变）。'
            : '保存失败：设置已发生变化，请重试。');
          return ok;
        } catch (error) {
          setMessage(`保存失败：${String(error)}`);
          return false;
        } finally {
          setBusy(false);
        }
      };

      /* Group, hidden and deleted edits stay drafts so a drag does not write on
         every frame, but they persist on their own shortly after the user stops
         editing — the settings page should not lose work on a refresh. */
      const persistDraft = async () => {
        const groups = draftGroups;
        const hidden = draftHidden;
        const deleted = draftDeleted;
        if (groups === null && hidden === null && deleted === null) return;
        try {
          if (groups !== null) await form.set('modelGroups', groups);
          if (hidden !== null) await form.set('hiddenModels', hidden);
          if (deleted !== null) await form.set('deletedModels', deleted);
          setDraftGroups(current => (current === groups ? null : current));
          setDraftHidden(current => (current === hidden ? null : current));
          setDraftDeleted(current => (current === deleted ? null : current));
          setMessage('分组、隐藏与删除记录已自动保存。');
        } catch (error) {
          setMessage(`自动保存失败：${String(error)}`);
        }
      };

      React.useEffect(() => {
        if (draftGroups === null && draftHidden === null && draftDeleted === null) return undefined;
        const timer = setTimeout(() => { void persistDraft(); }, 500);
        return () => clearTimeout(timer);
      }, [draftGroups, draftHidden, draftDeleted]);

      const reloadConfig = async () => {
        setBusy(true);
        try {
          let fallback;
          if (typeof refreshSettings === 'function') {
            await refreshSettings();
          } else {
            const remote = getSettingsRemote?.();
            if (remote) {
              const answer = await remote.describe();
              if (answer?.ok) {
                const namespace = answer.value?.namespaces?.find(item => item.ns === 'model-update');
                if (namespace && namespace.value) fallback = namespace.value;
              }
            }
          }
          const settingsSnap = form.getSnapshot();
          const providerSnap = providerForm.getSnapshot();
          const fresh = settingsSnap.status === 'ready' && settingsSnap.value ? settingsSnap.value : fallback;
          if (!fresh || providerSnap.status !== 'ready') {
            setMessage('未能从 DSH 读取当前配置，已保留现有内容。');
            return;
          }
          const freshProviders = providersOf(providerSnap.value);
          const nextGroups = groupsFromProviders({
            storedGroups: fresh.modelGroups,
            providers: freshProviders
          });
          const decisions = alignModelDecisions({
            hiddenModels: fresh.hiddenModels,
            deletedModels: fresh.deletedModels,
            providers: freshProviders
          });
          let persisted = true;
          for (const [field, next] of [
            ['modelGroups', nextGroups],
            ['hiddenModels', decisions.hiddenModels],
            ['deletedModels', decisions.deletedModels]
          ]) {
            const accepted = await form.set(field, next);
            persisted = accepted && persisted;
          }
          setDraftGroups(null);
          setDraftHidden(null);
          setDraftDeleted(null);
          setMessage(persisted
            ? `已从 DSH 重新读取当前模型配置：${freshProviders.length} 个 Provider，分组已与 DSH 对齐。`
            : '已从 DSH 读取当前模型配置，但写回插件设置失败，请重试。');
        } catch (error) {
          setMessage(`重新加载失败：${String(error?.message || error)}`);
        } finally {
          setBusy(false);
        }
      };

      const write = (field, next) => setFields({ [field]: next });

      const buildSavePlan = () => planWriteback({
        providers: providerValue?.providers || {},
        groups: bindGroups(currentDraftGroups, providerList),
        hiddenModels: currentDraftHidden,
        deletedModels: currentDraftDeleted,
        snapshots: rawValue.upstreamSnapshots
      });

      const openSavePreview = () => {
        setSaveError('');
        setMessage('');
        if (providersUnavailable || providers.status !== 'ready') {
          setSaveOpen(false);
          setSavePlan(null);
          setSaveError('读不到 DSH 的模型配置，无法写入。');
          return;
        }
        if (!settings.writable) {
          setSaveOpen(false);
          setSavePlan(null);
          setSaveError('当前配置是只读的，无法写入 DSH。');
          return;
        }
        setSavePlan(buildSavePlan());
        setSaveRevision(providers.revision);
        setSaveOpen(true);
      };

      const confirmSaveToDsh = async () => {
        if (!savePlan || saveSaving) return;
        if ((savePlan.changes?.errors || []).length > 0) return;
        if (typeof providerForm.mutate !== 'function') {
          setSaveError('当前环境不支持写入 DSH 配置。');
          return;
        }
        const latestPlan = buildSavePlan();
        if (JSON.stringify(latestPlan) !== JSON.stringify(savePlan)) {
          setSaveError('分组或 DSH 配置在预览后发生了变化，请取消后重新点「保存到 DSH…」预览。');
          return;
        }
        setSaveSaving(true);
        setSaveError('');
        setMessage('');
        try {
          const outcome = await applyWritebackPlan({
            plan: latestPlan,
            revision: saveRevision,
            providerForm,
            form,
            groups: bindGroups(currentDraftGroups, providerList),
            hiddenDraft: draftHidden,
            deletedDraft: draftDeleted
          });
          if (outcome.status === 'refused') {
            setSaveOpen(false);
            setSavePlan(null);
            setSaveRevision(undefined);
            setSaveError('写入 DSH 失败：设置可能已被其他改动更新，或 Host 校验未通过。没有应用任何改动，请重新点「保存到 DSH…」预览后再试。');
            return;
          }
          if (outcome.persisted) {
            setDraftGroups(null);
            setDraftHidden(null);
            setDraftDeleted(null);
          }
          setSaveOpen(false);
          setSavePlan(null);
          setSaveRevision(undefined);
          if (outcome.status === 'mismatch') {
            setSaveError(`已提交，但回读校验不一致：${outcome.mismatches.map(item => item.providerId).join('、')}。请刷新页面核对 DSH 配置。`);
          } else if (!outcome.persisted) {
            setSaveError('已写入 DSH 并通过回读校验，但插件分组状态保存失败，请重新加载后再试。');
          } else {
            const counts = latestPlan.changes;
            setMessage(`已写入 DSH 并通过回读校验：更新 ${counts.updates.length} 个 Provider，新建 ${counts.creates.length} 个，删除 ${counts.deletes.length} 个。`);
          }
        } catch (error) {
          setSaveOpen(false);
          setSavePlan(null);
          setSaveRevision(undefined);
          setSaveError(`写入 DSH 失败：${String(error?.message || error)}。结果可能未确认，请重新加载并核对 DSH 配置后再操作。`);
        } finally {
          setSaveSaving(false);
        }
      };

      if (settings.status === 'loading' || providers.status === 'loading') {
        return h('section', null, h('p', null, '正在读取 DSH 设置…'));
      }
      if (settings.status === 'unavailable') {
        return h('section', null, h('p', null, '插件设置不可用，请确认 Host 已加载该插件。'));
      }

      const tabButton = (id, label) => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': tab === id,
        onClick: () => setTab(id),
        style: {
          border: 0,
          borderBottom: tab === id ? '2px solid #5b8def' : '2px solid transparent',
          background: 'transparent',
          color: tab === id ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
          fontWeight: tab === id ? 600 : 400,
          padding: '6px 14px',
          cursor: 'pointer',
          fontSize: 14
        }
      }, label);

      const tabContent = tab === 'overview'
        ? h(SyncView, { value, tree, providersUnavailable })
        : tab === 'settings'
          ? h(SettingsView, {
            value,
            tree,
            writable: settings.writable,
            busy,
            write,
            setFields,
            getLlmRemote,
            getCredentialsRemote,
            providerValue,
            draftGroups,
            setDraftGroups,
            draftHidden,
            setDraftHidden,
            draftDeleted,
            setDraftDeleted,
            onReload: reloadConfig,
            writeProviders,
            providersWritable: providers.writable,
            providersUnavailable,
            dshProtocols
          })
          : h(AiView, {
            value,
            write,
            setFields,
            writable: settings.writable,
            busy,
            providerList,
            deepseekValue: deepseek.value,
            accountValue: account.value
          });

      const saveChanges = savePlan?.changes;
      const changeRows = [];
      if (saveChanges) {
        for (const item of saveChanges.updates) {
          const details = [
            item.addedIds.length ? `加入 ${item.addedIds.join('、')}` : '',
            item.removedIds.length ? `移除 ${item.removedIds.join('、')}` : ''
          ].filter(Boolean).join('；');
          changeRows.push(h('div', { key: `update:${item.providerId}`, style: { fontSize: 12, overflowWrap: 'anywhere' } },
            `更新「${item.name}」（${item.providerId}）：${item.addedIds.length} 个模型加入，${item.removedIds.length} 个模型移除${details ? `（${details}）` : ''}`));
        }
        for (const item of saveChanges.creates) {
          changeRows.push(h('div', { key: `create:${item.providerId}`, style: { fontSize: 12, overflowWrap: 'anywhere' } },
            `新建「${item.name}」（${item.providerId}，${protocolLabel(item.protocol)}）：${item.modelIds.length} 个模型${item.modelIds.length ? `（${item.modelIds.join('、')}）` : ''}${item.templateProviderId ? `，字段复用自 ${item.templateProviderId}` : ''}`));
        }
        for (const item of saveChanges.deletes) {
          changeRows.push(h('div', { key: `delete:${item.providerId}`, style: { fontSize: 12, overflowWrap: 'anywhere' } },
            `删除「${item.name}」（${item.providerId}）：${item.reason === 'group-deleted' ? '分组已删除' : '分组已清空模型'}`));
        }
        for (const item of saveChanges.skipped) {
          changeRows.push(h('div', { key: `skip:${item.kind}:${item.providerId}:${item.groupName}`, style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', overflowWrap: 'anywhere' } },
            `跳过：${item.message}`));
        }
      }
      const savePreview = saveOpen && savePlan && saveChanges
        ? h('div', { style: { border: '1px solid var(--dsw-alias-border-l3)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--dsw-alias-bg-module-platform, transparent)' } },
          h('div', { style: { fontWeight: 600, fontSize: 13 } }, '保存到 DSH — 预览改动'),
          saveChanges.errors.length > 0
            ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)', display: 'flex', flexDirection: 'column', gap: 4 } },
              saveChanges.errors.map((item, index) => h('div', { key: `error:${index}` }, `无法写入：${item.message}`)))
            : null,
          changeRows.length > 0
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto' } }, changeRows)
            : h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '没有需要写入的改动，DSH 配置已与当前分组一致。'),
          saveChanges.errors.length === 0 && (savePlan.ops || []).length > 0
            ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } },
              '确认后会一次原子写入 llm-pi-ai.providers：只改 models，以及新建/删除的 Provider；订阅链接、密钥、协议等字段不动。')
            : null,
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', {
              type: 'button',
              disabled: saveSaving || saveChanges.errors.length > 0 || (savePlan.ops || []).length === 0,
              onClick: () => { void confirmSaveToDsh(); }
            }, saveSaving ? '写入中…' : '确认写入 DSH'),
            h('button', {
              type: 'button',
              disabled: saveSaving,
              onClick: () => { setSaveOpen(false); setSavePlan(null); setSaveError(''); }
            }, '取消')))
        : null;

      return h('section', { style: { maxWidth: 820, display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { role: 'tablist', style: { display: 'flex', gap: 4, alignItems: 'center', borderBottom: '1px solid var(--dsw-alias-border-l3)' } },
          tabButton('overview', '概览'),
          tabButton('settings', '更新设置'),
          tabButton('ai', 'AI'),
          h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 8, paddingBottom: 2 } },
            h('button', {
              type: 'button',
              disabled: providersUnavailable || !providers.writable || !settings.writable || busy || saveSaving,
              title: '预览并把当前分组写回 DSH 的 llm-pi-ai 配置',
              onClick: openSavePreview
            }, '保存到 DSH…'),
            h('button', {
              type: 'button',
              title: '丢弃未写入 DSH 的分组改动，重新读取 DSH 当前的模型配置',
              onClick: () => { void reloadConfig(); }
            }, '重新加载'))),
        savePreview,
        saveError
          ? h('p', { role: 'alert', style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, saveError)
          : null,
        h(TabErrorBoundary, null, tabContent),
        message
          ? h('p', { role: 'status', style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, message)
          : null);
    }

    /* ------------------------------------------------------------------ *
     * Registration
     * ------------------------------------------------------------------ */

    function apply(ctx) {
      const form = ctx.configForms.get('model-update');
      const providerForm = ctx.configForms.get('llm-pi-ai');
      const deepseekForm = ctx.configForms.get('llm-deepseek');
      const accountForm = ctx.configForms.get('llm-deepseek-account');
      const getLlmRemote = () => ctx.get('remote.llm');
      const getCredentialsRemote = () => ctx.get('remote.credentials');
      const getSettingsRemote = () => ctx.get('remote.settings');
      const getSettingsSchema = () => ctx.get('settingsSchema');
      const refreshSettings = () => ctx.configForms.describe().ensure({ refresh: true });

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'model-update',
        order: 25,
        label: '模型更新',
        inject: () => ({ form, providerForm, deepseekForm, accountForm, getLlmRemote, getCredentialsRemote, getSettingsRemote, getSettingsSchema, refreshSettings })
      }, ModelUpdateSection));
    }

    module.exports = {
      apply,
      inject: ['slots', 'configForms', 'settingsSchema'],
      // Pure helpers exposed for the render smoke test only.
      __internal: {
        alignModelDecisions,
        applyWritebackPlan,
        bindGroups,
        groupsFromProviders,
        groupsAfterWriteback,
        groupsOf,
        modelSeries,
        planWriteback,
        projectGroups,
        SeriesModelList,
        verifyWriteback
      }
    };

    return module.exports;
  }
});
