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

    /* A group is identified by its name inside one subscription face. The name
       is what the user sees and what they mean by "that group", so two groups
       can never collapse just because an internal id happened to repeat. */
    const DEFAULT_GROUP_NAME = '默认分组';

    const groupIdentity = (host, apiKeyEnv, protocol, name) =>
      [host, apiKeyEnv, protocol || 'unknown', name].join('\u0000');

    /** Move-menu option id for one group: protocol plus its name, URL-safe. */
    const groupToken = group => `${group.protocol}\u0000${group.name}`;
    const tokenToGroup = token => {
      const cut = token.indexOf('\u0000');
      return { protocol: token.slice(0, cut), name: token.slice(cut + 1) };
    };

    const groupsOf = value => {
      const byName = new Map();
      for (const x of (Array.isArray(value) ? value : [])) {
        if (!x || typeof x.host !== 'string') continue;
        const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim() : '';
        if (!name) continue;
        const g = {
          host: x.host,
          apiKeyEnv: typeof x.apiKeyEnv === 'string' ? x.apiKeyEnv : '',
          protocol: typeof x.protocol === 'string' ? x.protocol : '',
          name,
          color: x.color || '#5b8def',
          modelIds: Array.isArray(x.modelIds) ? [...new Set(x.modelIds.filter(id => typeof id === 'string'))] : [],
          disabled: x.disabled === true
        };
        const key = groupIdentity(g.host, g.apiKeyEnv, g.protocol, g.name);
        const previous = byName.get(key);
        if (!previous) byName.set(key, g);
        else {
          previous.modelIds = [...new Set([...previous.modelIds, ...g.modelIds])];
          previous.disabled = previous.disabled || g.disabled;
        }
      }
      return [...byName.values()];
    };

    /**
     * Groups for one subscription face. A subscription is a host plus a
     * credential reference; the protocol splits it into the faces a route
     * speaks, so several routes of one protocol share one group pool.
     */
    const groupsFor = (value, scope) => {
      const host = typeof scope?.host === 'string' ? scope.host : '';
      const apiKeyEnv = typeof scope?.apiKeyEnv === 'string' ? scope.apiKeyEnv : '';
      const protocol = typeof scope?.protocol === 'string' ? scope.protocol : '';
      const models = Array.isArray(scope?.models) ? scope.models : [];

      const stored = groupsOf(value?.modelGroups)
        .filter(g => g.host === host && g.apiKeyEnv === apiKeyEnv && g.protocol === protocol);
      const defaultName = scope.displayName || protocol || '未命名分组';
      const live = stored.filter(g => !g.disabled);
      if (stored.some(g => g.name === defaultName && g.disabled)) return live;

      const assigned = new Set(live.flatMap(g => g.modelIds));
      const ids = models.map(m => m.id).filter(id => !assigned.has(id));
      if (!live.some(g => g.name === defaultName) && (ids.length || live.length === 0)) {
        live.unshift({
          host,
          apiKeyEnv,
          protocol,
          name: defaultName,
          color: '#5b8def',
          modelIds: ids,
          synthetic: true
        });
      }
      return live;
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

    const hiddenOf = value => !Array.isArray(value) ? [] : value
      .filter(x => x && typeof x.providerId === 'string' && typeof x.modelId === 'string')
      .map(x => ({ providerId: x.providerId, protocol: x.protocol || '', modelId: x.modelId }));

    const statesOf = value => new Map((Array.isArray(value) ? value : [])
      .filter(x => x && typeof x.providerId === 'string' && typeof x.modelId === 'string')
      .map(x => [modelKey(x.providerId, x.protocol || '', x.modelId), x.availability === 'removed' || x.availability === 'unknown' ? x.availability : 'available']));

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
                  borderRadius: 6,
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontSize: 13
                }
              }, option.label)))
          : null);
    }

    function ModelRow({ model, status, options, onSelect, disabled }) {
      const removed = status === 'removed';
      return h('div', { style: { display: 'grid', gridTemplateColumns: '8px minmax(0, 1fr) auto', gap: 8, alignItems: 'start', padding: '8px', borderBottom: '1px solid var(--dsw-alias-border-l3)', color: removed ? '#b42318' : undefined } },
        h('span', { style: { width: 8, height: 8, marginTop: 5, borderRadius: '50%', background: removed ? '#d92d20' : '#98a2b3' } }),
        h('div', { style: { minWidth: 0 } },
          h('div', { style: { fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' } }, model.name || model.id),
          h('code', { style: { display: 'block', marginTop: 3, fontSize: 11, lineHeight: 1.3, color: 'var(--dsw-alias-label-tertiary)', overflowWrap: 'anywhere' } }, model.id),
          removed ? h('small', null, '已下架') : null),
        h(MoveMenu, { options, onSelect, disabled }));
    }

    function GroupCard({ group, models, statusOf, groupsForMove, onRemove, onMove, onReorder, disabled, collapsed, onToggle, connected }) {
      const [confirming, setConfirming] = React.useState(false);
      const [dragIndex, setDragIndex] = React.useState(null);
      const [overIndex, setOverIndex] = React.useState(null);

      const reorder = (from, to) => {
        if (from === to) return;
        const ids = [...group.modelIds];
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        if (onReorder) onReorder(ids);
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
        : models.map((model, index) => h('div', {
          key: model.id,
          draggable: !disabled,
          onDragStart: event => {
            setDragIndex(index);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', model.id);
          },
          onDragOver: event => {
            if (dragIndex === null) return;
            event.preventDefault();
            if (overIndex !== index) setOverIndex(index);
          },
          onDragLeave: () => setOverIndex(current => (current === index ? null : current)),
          onDrop: event => {
            event.preventDefault();
            if (dragIndex !== null) reorder(dragIndex, index);
            setDragIndex(null);
            setOverIndex(null);
          },
          onDragEnd: () => {
            setDragIndex(null);
            setOverIndex(null);
          },
          style: {
            cursor: disabled ? undefined : 'grab',
            opacity: dragIndex === index ? 0.4 : 1,
            borderTop: overIndex === index && dragIndex !== null && dragIndex !== index ? '2px solid #5b8def' : '2px solid transparent'
          }
        }, h(ModelRow, {
          model,
          status: statusOf ? statusOf(model.id) : 'available',
          options: moveOptions,
          disabled,
          onSelect: target => onMove(model.id, target)
        })));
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
            h('span', { style: { fontSize: 12 } }, `确认删除分组「${group.name}」？其中的模型会回到待分配。`),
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
          const protocolRows = keyNode.protocols.map(protoNode => {
            const faceModels = [];
            for (const provider of protoNode.providers) {
              for (const model of provider.models) {
                if (!faceModels.some(existing => existing.id === model.id)) faceModels.push(model);
              }
            }
            const groupCount = groupsFor(value, {
              host: hostNode.host,
              apiKeyEnv: keyNode.apiKeyEnv || '',
              protocol: protoNode.protocol,
              models: faceModels,
              displayName: protoNode.providers.length === 1 ? protoNode.providers[0].displayName : ''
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
          h('button', { type: 'button', disabled: true, title: '上游模型检查与配置写回能力待开发' }, '全部更新'),
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, '上游模型检查与配置写回能力待开发')),
        h('div', null,
          h('h4', { style: { margin: '0 0 8px' } }, '已有模型组'),
          tree.length === 0
            ? h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, providersUnavailable ? '未发现 llm-pi-ai 设置。' : '当前没有可读取的自定义 Provider。')
            : hostCards));
    }

    /* ------------------------------------------------------------------ *
     * Tab 2: 设置 — pick host → key → protocol, then edit that scope
     * ------------------------------------------------------------------ */

    function SettingsView({ value, tree, writable, busy, write, setFields, getLlmRemote, getCredentialsRemote, providerValue, writeProviders, providersWritable, providersUnavailable, draftGroups, setDraftGroups, draftHidden, setDraftHidden, onReload, dshProtocols }) {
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
      const settingsValue = { ...value, modelGroups: groupsValue, hiddenModels: hiddenValue };
      const dirty = draftGroups !== null || draftHidden !== null;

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

      /* One face per protocol: connected faces come from routes, disconnected
         ones only from groups the user already planned for that protocol. */
      const faces = new Map();
      for (const route of board) {
        let face = faces.get(route.protocol);
        if (!face) {
          face = { protocol: route.protocol, routes: [], models: [] };
          faces.set(route.protocol, face);
        }
        face.routes.push(route);
        for (const model of route.models) {
          if (!face.models.some(existing => existing.id === model.id)) face.models.push(model);
        }
      }
      for (const group of groupsOf(settingsValue.modelGroups)) {
        if (group.host !== subHost || group.apiKeyEnv !== subKey) continue;
        if (faces.has(group.protocol)) continue;
        faces.set(group.protocol, { protocol: group.protocol, routes: [], models: [] });
      }
      const faceList = [...faces.values()];

      const scopedGroups = faceList.flatMap(face => groupsFor(settingsValue, {
        host: subHost,
        apiKeyEnv: subKey,
        protocol: face.protocol,
        models: face.models,
        displayName: face.routes.length === 1 ? face.routes[0].displayName : protocolLabel(face.protocol)
      }));
      const hidden = hiddenOf(settingsValue.hiddenModels).filter(item => providerIds.has(item.providerId));
      const hiddenIds = new Set(hidden.map(item => item.modelId));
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

      const assigned = new Map();
      scopedGroups.forEach(group => group.modelIds.forEach(id => assigned.set(id, group)));
      const pending = models.filter(model => !assigned.has(model.id) && !hiddenIds.has(model.id));
      const hiddenModels = models.filter(model => !assigned.has(model.id) && hiddenIds.has(model.id));
      const modelById = new Map(models.map(model => [model.id, model]));

      const allGroups = groupsOf(settingsValue.modelGroups);
      const setGroups = next => {
        setDraftNotice('');
        setDraftError('');
        setDraftGroups([
          ...allGroups.filter(group => !(group.host === subHost && group.apiKeyEnv === subKey)),
          ...next
        ].map(({ synthetic, ...group }) => ({ ...group, disabled: group.disabled === true })));
      };
      const replaceScopedGroups = setGroups;

      const moveModel = (modelId, target) => {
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
        if (target?.synthetic) next.push({ ...target, modelIds: [], disabled: true });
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
        // The name is the identity inside one face, so a repeat would be the
        // same group rather than a second one.
        if (scopedGroups.some(group => group.protocol === protocol && group.name === name)) {
          setCreateError('该协议下已有同名分组，请换一个名字。');
          return;
        }
        setCreating(false);
        replaceScopedGroups([...scopedGroups, {
          host: subHost,
          apiKeyEnv: subKey,
          protocol,
          name,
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
          const cache = new Map();
          let fetchedTotal = 0;
          let freshTotal = 0;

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
            const known = new Set();
            for (const item of routes) for (const model of item.models) known.add(model.id);
            for (const protocolItem of keyItem.protocols) {
              const faceModels = [];
              for (const item of protocolItem.providers) {
                for (const model of item.models) {
                  if (!faceModels.some(existing => existing.id === model.id)) faceModels.push(model);
                }
              }
              const faceGroups = groupsFor(value, {
                host: hostNode.host,
                apiKeyEnv: keyItem.apiKeyEnv || '',
                protocol: protocolItem.protocol,
                models: faceModels,
                displayName: protocolItem.providers.length === 1 ? protocolItem.providers[0].displayName : ''
              });
              for (const group of faceGroups) for (const id of group.modelIds) known.add(id);
            }
            for (const item of hiddenOf(settingsValue.hiddenModels)) known.add(item.modelId);
            for (const model of models) if (!known.has(model.id)) freshTotal += 1;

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

          await write('upstreamSnapshots', next);
          setFetchNotice(`已获取 ${fetchedTotal} 条模型记录，其中 ${freshTotal} 个是新的待分配模型。`);
        } catch (error) {
          setFetchError(`获取失败：${String(error?.message || error)}`);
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
          if (Object.keys(fields).length === 0) return;
          await setFields(fields);
          setDraftGroups(null);
          setDraftHidden(null);
          setDraftNotice('已保存到助手设置。');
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
        setDraftNotice('已重新加载配置：分组以 cordis.patch.yml 为准，未归属模型回到待分配。');
      };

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
            h('span', { style: { fontSize: 12 } }, '改动会在停止操作后半秒自动保存'),
            h('button', { type: 'button', disabled: busy, onClick: saveDraft }, '立即保存'),
            h('button', { type: 'button', onClick: reloadDraft }, '重新加载'))
          : null,
        draftNotice ? h('div', { role: 'status', style: { fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' } }, draftNotice) : null,
        draftError ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, draftError) : null,
        scopedSnapshot?.fetchedAt
          ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } },
            `上次获取：${new Date(scopedSnapshot.fetchedAt).toLocaleString()} · ${scopedSnapshot.models.length} 个模型`)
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
              : pending.map(model => h(ModelRow, {
                key: model.id,
                model,
                status: statusOf(model.id),
                options: [
                  ...scopedGroups.map(group => ({ id: `group:${groupToken(group)}`, label: group.name })),
                  { id: 'hidden', label: '隐藏' }
                ],
                disabled: busy || !writable,
                onSelect: target => moveModel(model.id, target)
              }))),
          h(SectionShell, {
            title: `隐藏（${hiddenModels.length}）`,
            boxed: true,
            open: openKey === 'hidden',
            onToggle: () => setOpenKey(current => (current === 'hidden' ? null : 'hidden'))
          },
            hiddenModels.length === 0
              ? h('p', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, '没有隐藏模型。')
              : hiddenModels.map(model => h(ModelRow, {
                key: model.id,
                model,
                status: statusOf(model.id),
                options: [
                  ...scopedGroups.map(group => ({ id: `group:${groupToken(group)}`, label: group.name })),
                  { id: 'pending', label: '待分配' }
                ],
                disabled: busy || !writable,
                onSelect: target => moveModel(model.id, target)
              })))));
    }


    /* ------------------------------------------------------------------ *
     * Settings section with two tabs
     * ------------------------------------------------------------------ */

    function ModelUpdateSection({ form, providerForm, deepseekForm, accountForm, getLlmRemote, getCredentialsRemote, getSettingsRemote, getSettingsSchema }) {
      const settings = useFormSnapshot(form);
      const providers = useFormSnapshot(providerForm);
      const deepseek = useFormSnapshot(deepseekForm);
      const account = useFormSnapshot(accountForm);
      const [tab, setTab] = React.useState('overview');
      const [message, setMessage] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [draftGroups, setDraftGroups] = React.useState(null);
      const [draftHidden, setDraftHidden] = React.useState(null);
      const [dshProtocols, setDshProtocols] = React.useState(FALLBACK_PROTOCOLS);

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
      const value = { ...rawValue, modelGroups: migrateGroups(rawValue.modelGroups, providerList) };
      const providerValue = providers.value;
      const writeProviders = next => providerForm.set('providers', next);
      const tree = subscriptionTree(providerList);
      const providersUnavailable = providers.status === 'unavailable';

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
            ? '修改尚未应用到 DSH 模型配置，相关能力待后续开发。'
            : '保存失败：设置已发生变化，请重试。');
        } catch (error) {
          setMessage(`保存失败：${String(error)}`);
        } finally {
          setBusy(false);
        }
      };

      /* Group and hidden edits stay drafts so a drag does not write on every
         frame, but they persist on their own shortly after the user stops
         editing — the settings page should not lose work on a refresh. */
      const persistDraft = async () => {
        const groups = draftGroups;
        const hidden = draftHidden;
        if (groups === null && hidden === null) return;
        try {
          if (groups !== null) await form.set('modelGroups', groups);
          if (hidden !== null) await form.set('hiddenModels', hidden);
          setDraftGroups(current => (current === groups ? null : current));
          setDraftHidden(current => (current === hidden ? null : current));
          setMessage('分组与隐藏已自动保存。');
        } catch (error) {
          setMessage(`自动保存失败：${String(error)}`);
        }
      };

      React.useEffect(() => {
        if (draftGroups === null && draftHidden === null) return undefined;
        const timer = setTimeout(() => { void persistDraft(); }, 500);
        return () => clearTimeout(timer);
      }, [draftGroups, draftHidden]);

      const reloadConfig = async () => {
        setBusy(true);
        try {
          const remote = getSettingsRemote?.();
          let fresh;
          if (remote) {
            const answer = await remote.describe();
            if (answer?.ok) {
              const namespace = answer.value?.namespaces?.find(item => item.ns === 'model-update');
              if (namespace && namespace.value) fresh = namespace.value;
            }
          }

          const baseGroups = groupsOf(fresh?.modelGroups ?? value.modelGroups).filter(group => !group.disabled);
          const baseHidden = hiddenOf(fresh?.hiddenModels ?? value.hiddenModels);
          const draftHiddenItems = draftHidden ?? hiddenOf(value.hiddenModels);
          const mergedHidden = [...baseHidden];
          for (const item of draftHiddenItems) {
            if (!mergedHidden.some(existing => existing.providerId === item.providerId && existing.modelId === item.modelId)) {
              mergedHidden.push(item);
            }
          }

          setDraftGroups(baseGroups);
          setDraftHidden(mergedHidden);
          setMessage(fresh
            ? '已从 cordis.patch.yml 重新读取配置：分组以文件为准，草稿中的隐藏记录保留，未归属模型进入待分配。'
            : '未能读取 Host 配置，已按本地已保存值重置草稿。');
        } catch (error) {
          setMessage(`重新加载失败：${String(error?.message || error)}`);
        } finally {
          setBusy(false);
        }
      };

      const write = (field, next) => setFields({ [field]: next });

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

      return h('section', { style: { maxWidth: 820, display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { role: 'tablist', style: { display: 'flex', gap: 4, alignItems: 'center', borderBottom: '1px solid var(--dsw-alias-border-l3)' } },
          tabButton('overview', '概览'),
          tabButton('settings', '更新设置'),
          tabButton('ai', 'AI'),
          h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 8, paddingBottom: 2 } },
            h('button', {
              type: 'button',
              title: '丢弃未保存的分组改动，恢复为已保存的配置',
              onClick: () => { void reloadConfig(); }
            }, '重新加载'))),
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

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'model-update',
        order: 25,
        label: '模型更新',
        inject: () => ({ form, providerForm, deepseekForm, accountForm, getLlmRemote, getCredentialsRemote, getSettingsRemote, getSettingsSchema })
      }, ModelUpdateSection));
    }

    module.exports = { apply, inject: ['slots', 'configForms', 'settingsSchema'] };

    return module.exports;
  }
});
