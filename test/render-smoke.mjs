/**
 * Render smoke test for the browser bundle.
 *
 * The bundle has no DOM test setup, but its components are plain functions, so
 * walking the element tree in Node catches runtime errors (undefined helpers,
 * bad props) that `node --check` cannot. Run: `node test/render-smoke.mjs`.
 */
const React = {
  createElement(type, props, ...children) {
    return { type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } };
  },
  useCallback: fn => fn,
  useMemo: fn => fn(),
  useState: initial => [stateOverride(initial), () => {}],
  useEffect: () => {},
  useRef: initial => ({ current: initial }),
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot()
};

let settingsTab = 'overview';
let forceTrue = false;
const stateOverride = initial => {
  if (initial === 'overview') return settingsTab;
  if (forceTrue && initial === false) return true;
  return initial;
};

let moduleExports;
globalThis.window = {
  __ModuleLoader__: { load: ({ factory }) => { moduleExports = factory(() => React); } }
};

const { apply } = (await import('../lib/client.js'), moduleExports);

const providers = {
  'aigateway-official': {
    displayName: 'AI网关 OFC', apiKeyEnv: 'NEWAPI_API_KEY', api: 'openai-completions',
    baseURL: 'https://newapi.app.bulabula.space/v1',
    models: [{ id: 'ofc/deepseek-v4.1-flash', name: 'ofc/deepseek-v4.1-flash' }]
  },
  aigateway: {
    displayName: 'AI网关 C', apiKeyEnv: 'NEWAPI_API_KEY', api: 'openai-completions',
    baseURL: 'https://newapi.app.bulabula.space/v1',
    models: [{ id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro' }, { id: 'old/retired-model', name: 'Retired' }]
  },
  'aigateway-claude': {
    displayName: 'AI网关 A', apiKeyEnv: 'NEWAPI_API_KEY', api: 'anthropic-messages',
    baseURL: 'https://newapi.app.bulabula.space',
    models: [{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }]
  }
};

const snapshot = value => ({ status: 'ready', writable: true, value });
const writes = [];
const setField = async (field, value) => {
  writes.push({ field, value });
  return true;
};
const forms = {
  'model-update': snapshot({
    organizationHabit: '',
    newModelPolicy: 'review',
    removedModelPolicy: 'keep',
    hiddenModels: [],
    modelGroups: [
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-completions', name: '备用组', color: '#d9577b', providerId: 'group-spare', planned: true, modelIds: ['ofc/deepseek-v4.1-flash'] },
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-completions', name: 'AI网关 C', color: '#9b6cff', providerId: 'aigateway', planned: false, modelIds: ['deepseek/deepseek-v4-pro', 'old/retired-model'] },
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-responses', name: '规划中的 Responses 组', color: '#9b6cff', modelIds: [] },
      // Legacy shape: saved before groups were keyed by subscription.
      { providerId: 'aigateway', protocol: 'openai-completions', groupId: 'legacy-1', name: '历史分组', color: '#e08a31', modelIds: [] }
    ],
    modelStates: [{
      providerId: 'aigateway', protocol: 'openai-completions', modelId: 'old/retired-model', availability: 'removed'
    }],
    deletedModels: [],
    upstreamSnapshots: [{
      host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', fetchedAt: '2026-11-10T13:45:16.205Z',
      models: [
        { id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
        { id: 'brand-new-model', name: '' },
        { id: 'ofc/deepseek-v4.1-flash', name: 'OFC Flash' },
        { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }
      ]
    }],
    aiProvider: 'deepseek-official',
    aiModel: 'deepseek-flash'
  }),
  'llm-pi-ai': snapshot({ providers }),
  'llm-deepseek': snapshot({ models: [] }),
  'llm-deepseek-account': snapshot({ models: [] })
};

const remoteModels = [
  { id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  { id: 'ofc/deepseek-v4.1-flash', name: 'ofc/deepseek-v4.1-flash' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
  { id: 'brand-new-model', name: '' }
];
let discoveries = 0;
let refreshCalls = 0;
let refreshHook = async () => {};
const providerDoc = { providers };
const mutateCalls = [];
const providerForm = {
  getSnapshot: () => ({ status: 'ready', writable: true, value: providerDoc, revision: 5 }),
  subscribe: () => () => {},
  set: async (field, value) => {
    writes.push({ field: `providers.${field}`, value });
    return true;
  },
  mutate: async (ops, expectedRevision) => {
    mutateCalls.push({ ops, expectedRevision });
    for (const op of ops) {
      if (op.path[0] !== 'providers') continue;
      if (op.op === 'unset') {
        delete providerDoc.providers[op.path[1]];
        continue;
      }
      if (op.path.length === 2) {
        providerDoc.providers[op.path[1]] = op.value;
      } else if (op.path[2] === 'models') {
        providerDoc.providers[op.path[1]] = { ...(providerDoc.providers[op.path[1]] || {}), models: op.value };
      }
    }
    return true;
  }
};

let registration;
await apply({
  get: name => name === 'settingsSchema'
    ? { rehydrate: () => ({}), nodeAtPath: () => undefined }
    : name === 'remote.llm'
      ? {
        discoverModels: async () => {
          discoveries += 1;
          return { ok: true, value: remoteModels };
        }
      }
      : undefined,
  configForms: {
    describe: () => ({
      ensure: async options => {
        if (options?.refresh) {
          refreshCalls += 1;
          await refreshHook();
        }
      }
    }),
    get: name => name === 'llm-pi-ai'
      ? providerForm
      : { getSnapshot: () => forms[name], subscribe: () => () => {}, set: setField }
  },
  slots: {
    inject: (_name, register) => register(),
    register: (options, Component) => { registration = { options, Component }; return () => {}; }
  }
});

const collected = [];
let controls = [];
function render(node, path = 'root', depth = 0) {
  if (depth > 80) throw new Error(`render depth exceeded at ${path}`);
  if (node === null || node === undefined) return;
  if (typeof node === 'string' || typeof node === 'number') { collected.push({ text: String(node), path }); return; }
  if (Array.isArray(node)) { node.forEach((child, index) => render(child, `${path}[${index}]`, depth + 1)); return; }
  if (typeof node !== 'object') return;
  if (node.type === 'button' && typeof node.props?.onClick === 'function') {
    controls.push({ label: typeof node.props.children === 'string' ? node.props.children : '', node });
  }
  if (typeof node.type === 'function') {
    const name = node.type.displayName || node.type.name || 'anonymous';
    let output;
    try {
      output = node.type(node.props || {});
    } catch (error) {
      throw new Error(`${path} → <${name}> threw: ${String(error?.message || error)}`);
    }
    if (name === 'GroupCard') {
      collected.push({
        group: node.props.group,
        connected: node.props.connected,
        statuses: node.props.group.modelIds.map(id => node.props.statusOf(id)),
        component: node.type,
        props: node.props,
        path
      });
    }
    render(output, `${path}/${name}`, depth + 1);
    return;
  }
  render(node.props?.children, `${path}/${node.type}`, depth + 1);
}

const props = registration.options.inject();
const failures = [];
const check = (label, condition, detail) => {
  if (condition) console.log(`ok   ${label}`);
  else { console.log(`FAIL ${label} ${detail ?? ''}`); failures.push(label); }
};

for (const tab of ['overview', 'settings', 'ai']) {
  settingsTab = tab;
  collected.length = 0;
  controls = [];
  try {
    render({ type: registration.Component, props });
    check(`renders tab=${tab}`, true);
  } catch (error) {
    check(`renders tab=${tab}`, false, `— ${String(error?.message || error)}`);
  }
}

settingsTab = 'settings';
forceTrue = false;
collected.length = 0;
controls = [];
render({ type: registration.Component, props });
const cards = collected.filter(item => item.group);
const badge = collected.filter(item => item.text === '未接入该协议');
check('every DSH Provider and planned group is rendered once', cards.length === 6, `— got ${cards.length}: ${cards.map(card => card.group.name).join(', ')}`);
check('every DSH Provider becomes a group', JSON.stringify(cards.filter(card => !card.group.planned).map(card => card.group.providerId))
  === JSON.stringify(['aigateway-official', 'aigateway', 'aigateway-claude']), `— ${cards.map(card => card.group.providerId).join(', ')}`);
check('legacy providerId groups survive migration', cards.some(card => card.group.name === '历史分组' && card.group.host === 'newapi.app.bulabula.space'));
check('a planned group claims its models out of an untouched Provider', cards.some(card => card.group.name === 'AI网关 OFC' && card.group.modelIds.length === 0)
  && cards.some(card => card.group.name === '备用组' && card.group.planned && card.group.modelIds.includes('ofc/deepseek-v4.1-flash')));
check('a planned face without a route is rendered disconnected', badge.length === 1 && cards.filter(card => card.connected === false).length === 1);
check('a planned group keeps its protocol and models', cards.some(card => card.group.name === '备用组' && card.group.protocol === 'openai-completions'));
check('a model missing from the snapshot is marked removed', cards.some(card => card.group.name === 'AI网关 C' && card.statuses[1] === 'removed'));
check('snapshot diff lists one new and one removed model', collected.some(item => item.text === '新增（1）') && collected.some(item => item.text === '下架（1）'));
const saveButton = controls.find(control => control.label === '保存到 DSH…');
check('save-to-DSH button is enabled', Boolean(saveButton) && saveButton.node.props.disabled === false);
writes.length = 0;
if (saveButton) saveButton.node.props.onClick();
check('opening the preview does not write DSH yet', writes.length === 0 && mutateCalls.length === 0);

const internal = moduleExports.__internal;
const providerList = Object.entries(providers).map(([providerId, provider]) => ({
  providerId,
  displayName: provider.displayName,
  protocol: provider.api,
  baseURL: provider.baseURL,
  apiKeyEnv: provider.apiKeyEnv,
  models: (provider.models || []).map(model => ({ id: model.id, name: model.name }))
}));
const boundGroups = internal.bindGroups(forms['model-update'].value.modelGroups, providerList);
const plan = internal.planWriteback({
  providers,
  groups: boundGroups,
  hiddenModels: [],
  deletedModels: [],
  snapshots: forms['model-update'].value.upstreamSnapshots
});
check('plain save creates the planned Provider and removes the emptied one', plan.changes.creates.length === 1
  && plan.changes.creates[0].providerId === 'group-spare'
  && plan.changes.deletes.length === 1
  && plan.changes.deletes[0].providerId === 'aigateway-official'
  && plan.changes.deletes[0].reason === 'group-empty', `— ${JSON.stringify(plan.changes)}`);
check('plain save writes only providers path ops', JSON.stringify(plan.ops.map(op => [op.op, op.path]).sort())
  === JSON.stringify([['set', ['providers', 'group-spare']], ['unset', ['providers', 'aigateway-official']]].sort()));
const hiddenPlan = internal.planWriteback({
  providers,
  groups: boundGroups.map(item => item.providerId === 'aigateway'
    ? { ...item, modelIds: ['deepseek/deepseek-v4-pro'] }
    : item),
  hiddenModels: [{ providerId: 'aigateway', protocol: 'openai-completions', modelId: 'old/retired-model' }],
  deletedModels: [],
  snapshots: forms['model-update'].value.upstreamSnapshots
});
const hiddenUpdate = hiddenPlan.changes.updates.find(item => item.providerId === 'aigateway');
check('client writeback drops hidden models from the Provider models',
  JSON.stringify(hiddenUpdate?.afterIds) === JSON.stringify(['deepseek/deepseek-v4-pro'])
  && JSON.stringify(hiddenUpdate?.removedIds) === JSON.stringify(['old/retired-model']),
  `— ${JSON.stringify(hiddenPlan.changes)}`);
const afterGroups = internal.groupsAfterWriteback(boundGroups, plan);
check('empty shell stays in the plugin and the created group stops being planned',
  afterGroups.some(item => item.providerId === 'aigateway-official' && item.planned === true && item.modelIds.length === 0)
  && afterGroups.some(item => item.providerId === 'group-spare' && item.planned === false));

const updateButton = controls.find(control => control.label === '更新');
check('update button is present', Boolean(updateButton));
writes.length = 0;
discoveries = 0;
if (updateButton) await updateButton.node.props.onClick();
const snapshotWrite = writes.find(entry => entry.field === 'upstreamSnapshots');
const stateWrite = writes.find(entry => entry.field === 'modelStates');
const storedSnapshot = snapshotWrite?.value.find(item => item.host === 'newapi.app.bulabula.space' && item.apiKeyEnv === 'NEWAPI_API_KEY');
check('fetch asks discovery once and writes snapshot plus states', discoveries === 1 && Boolean(snapshotWrite) && Boolean(stateWrite));
check('fetch stores the listed models', storedSnapshot?.models.length === 4);
check('fetch records the missing model as removed', stateWrite?.value.some(state =>
  state.providerId === 'aigateway' && state.modelId === 'old/retired-model' && state.availability === 'removed'));
check('fetch does not mark listed models removed', !stateWrite?.value.some(state =>
  state.modelId === 'deepseek/deepseek-v4-pro' && state.availability === 'removed'));
check('fetch leaves DSH Providers untouched', mutateCalls.length === 0);

forceTrue = true;
collected.length = 0;
controls = [];
render({ type: registration.Component, props });
const picker = collected.filter(item => item.path.includes('/select') || item.path.includes('/option'));
const pickerLabels = picker.map(item => item.text);
const protocolOptions = ['OpenAI Completions', 'OpenAI Responses', 'Anthropic Messages'];
check('create-group panel opens', collected.some(item => item.text === '分组名'));
const protocolSelect = collected
  .filter(item => item.path.includes('/select'))
  .map(item => item.text)
  .filter(text => protocolOptions.includes(text));
check('protocol picker lists every DSH protocol, in DSH order', JSON.stringify(protocolSelect) === JSON.stringify(protocolOptions), `— got ${JSON.stringify(protocolSelect)}`);

writes.length = 0;
mutateCalls.length = 0;
const outcome = await internal.applyWritebackPlan({
  plan,
  revision: 5,
  providerForm,
  form: { set: setField },
  groups: boundGroups,
  hiddenDraft: null,
  deletedDraft: null
});
const groupWrite = writes.find(entry => entry.field === 'modelGroups');
check('writeback applies the plan, fences the revision, verifies read-back and saves the group cleanup',
  outcome.status === 'applied'
  && outcome.persisted
  && mutateCalls.length === 1
  && mutateCalls[0].expectedRevision === 5
  && JSON.stringify(mutateCalls[0].ops) === JSON.stringify(plan.ops)
  && Boolean(groupWrite)
  && groupWrite.value.some(item => item.providerId === 'group-spare' && item.planned === false)
  && groupWrite.value.some(item => item.providerId === 'aigateway-official' && item.planned === true));

const refusedWrites = [];
const refused = await internal.applyWritebackPlan({
  plan,
  revision: 5,
  providerForm: { mutate: async () => false, getSnapshot: () => ({ value: { providers: {} } }) },
  form: { set: async (field, value) => { refusedWrites.push([field, value]); return true; } },
  groups: boundGroups
});
check('a refused write leaves plugin-side group data untouched', refused.status === 'refused' && refusedWrites.length === 0);

function expandedTexts(card) {
  collected.length = 0;
  controls = [];
  render(card.component({ ...card.props, collapsed: false }), `expanded/${card.group.name}`);
  return collected.map(item => item.text);
}
const providerGroupTexts = expandedTexts(cards.find(card => card.group.name === 'AI网关 C'));
check('an expanded group aggregates its rows by model series with counts',
  providerGroupTexts.includes('deepseek（1）')
  && providerGroupTexts.includes('retired（1）')
  && providerGroupTexts.indexOf('deepseek（1）') < providerGroupTexts.indexOf('retired（1）'));
const plannedGroupTexts = expandedTexts(cards.find(card => card.group.name === '备用组'));
check('a prefixed model id still lands in its model series',
  plannedGroupTexts.includes('deepseek（1）')
  && plannedGroupTexts.some(text => text === 'ofc/deepseek-v4.1-flash'));

collected.length = 0;
controls = [];
render({
  type: internal.SeriesModelList,
  props: {
    models: [
      { id: 'qwen/Qwen3.6-Plus', name: 'Qwen3.6 Plus' },
      { id: 'qwen3.7-max', name: 'Qwen3.7 Max' },
      { id: 'hunyuan2.0-turbos', name: 'Hunyuan Turbos' },
      { id: 'hunyuan-v1-large', name: 'Hunyuan Large' }
    ],
    statusOf: () => 'available',
    options: [{ id: 'group:x', label: '某分组' }],
    onMove: () => {},
    disabled: false
  }
}, 'series-list');
const flatTexts = collected.map(item => item.text);
check('pending and hidden rows aggregate generations into one alphabetically sorted series',
  flatTexts.includes('qwen（2）')
  && flatTexts.includes('hunyuan（2）')
  && flatTexts.indexOf('hunyuan（2）') < flatTexts.indexOf('qwen（2）')
  && flatTexts.some(text => text === 'qwen3.7-max')
  && flatTexts.some(text => text === 'hunyuan2.0-turbos'));

settingsTab = 'settings';
forceTrue = false;
providerDoc.providers = {
  aigateway: {
    displayName: 'AI网关 C', apiKeyEnv: 'NEWAPI_API_KEY', api: 'openai-completions',
    baseURL: 'https://newapi.app.bulabula.space/v1',
    models: [
      { id: 'deepseek-a', name: 'DeepSeek A' },
      { id: 'deepseek-b', name: 'DeepSeek B' },
      { id: 'deepseek-c', name: 'DeepSeek C' }
    ]
  }
};
forms['model-update'] = snapshot({
  modelGroups: [
    {
      host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-completions',
      name: 'AI网关 C', color: '#9b6cff', modelIds: ['deepseek-a'],
      disabled: false, providerId: 'aigateway', providerBacked: true, planned: false
    },
    {
      host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-responses',
      name: '备用组', color: '#d9577b', modelIds: ['planned-model'],
      disabled: false, providerId: 'group-spare', providerBacked: false, planned: true
    }
  ],
  hiddenModels: [
    { providerId: 'aigateway', protocol: 'openai-completions', modelId: 'deepseek-b' },
    { providerId: 'aigateway', protocol: 'openai-completions', modelId: 'gone-hidden', reason: '保留原因' }
  ],
  deletedModels: [
    { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', modelId: 'deepseek-c' },
    { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', modelId: 'gone-deleted' }
  ],
  modelStates: [],
  upstreamSnapshots: []
});
collected.length = 0;
controls = [];
render({ type: registration.Component, props });
const reloadButton = controls.find(control => control.label === '重新加载');
check('reload button is present', Boolean(reloadButton));
writes.length = 0;
refreshCalls = 0;
if (reloadButton) reloadButton.node.props.onClick();
await new Promise(resolve => setTimeout(resolve, 0));
const reloadedGroups = writes.find(entry => entry.field === 'modelGroups')?.value;
const reloadedHidden = writes.find(entry => entry.field === 'hiddenModels')?.value;
const reloadedDeleted = writes.find(entry => entry.field === 'deletedModels')?.value;
check('reload force-refreshes the settings mirror', refreshCalls === 1);
check('reload rebuilds groups from the models DSH currently has',
  reloadedGroups?.some(item => item.providerId === 'aigateway'
    && JSON.stringify(item.modelIds) === JSON.stringify(['deepseek-a', 'deepseek-b', 'deepseek-c']))
  && reloadedGroups?.some(item => item.providerId === 'group-spare' && item.planned === true
    && JSON.stringify(item.modelIds) === JSON.stringify(['planned-model'])),
  `— ${JSON.stringify(reloadedGroups)}`);
check('reload drops hidden/deleted records that DSH still exposes and keeps the rest',
  JSON.stringify(reloadedHidden?.map(item => item.modelId)) === JSON.stringify(['gone-hidden'])
  && reloadedHidden?.[0]?.reason === '保留原因'
  && JSON.stringify(reloadedDeleted?.map(item => item.modelId)) === JSON.stringify(['gone-deleted']),
  `— ${JSON.stringify({ reloadedHidden, reloadedDeleted })}`);

if (failures.length > 0) process.exitCode = 1;
else console.log('\nrender smoke passed');
