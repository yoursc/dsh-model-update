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
    models: [{ id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro' }]
  },
  'aigateway-claude': {
    displayName: 'AI网关 A', apiKeyEnv: 'NEWAPI_API_KEY', api: 'anthropic-messages',
    baseURL: 'https://newapi.app.bulabula.space',
    models: [{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }]
  }
};

const snapshot = value => ({ status: 'ready', writable: true, value });
const forms = {
  'model-update': snapshot({
    organizationHabit: '',
    newModelPolicy: 'review',
    removedModelPolicy: 'keep',
    hiddenModels: [],
    modelGroups: [
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-completions', name: '主力组', color: '#5b8def', modelIds: ['deepseek/deepseek-v4-pro'] },
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-completions', name: '备用组', color: '#d9577b', modelIds: [] },
      { host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', protocol: 'openai-responses', name: '规划中的 Responses 组', color: '#9b6cff', modelIds: [] },
      // Legacy shape: saved before groups were keyed by subscription.
      { providerId: 'aigateway', protocol: 'openai-completions', groupId: 'legacy-1', name: '历史分组', color: '#e08a31', modelIds: [] }
    ],
    modelStates: [],
    upstreamSnapshots: [{
      host: 'newapi.app.bulabula.space', apiKeyEnv: 'NEWAPI_API_KEY', fetchedAt: '2026-11-10T13:45:16.205Z',
      models: [{ id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro' }, { id: 'brand-new-model', name: '' }]
    }],
    aiProvider: 'deepseek-official',
    aiModel: 'deepseek-flash'
  }),
  'llm-pi-ai': snapshot({ providers }),
  'llm-deepseek': snapshot({ models: [] }),
  'llm-deepseek-account': snapshot({ models: [] })
};

let registration;
await apply({
  get: name => name === 'settingsSchema' ? { rehydrate: () => ({}), nodeAtPath: () => undefined } : undefined,
  configForms: { get: name => ({ getSnapshot: () => forms[name], subscribe: () => () => {}, set: async () => true }) },
  slots: {
    inject: (_name, register) => register(),
    register: (options, Component) => { registration = { options, Component }; return () => {}; }
  }
});

const collected = [];
function render(node, path = 'root', depth = 0) {
  if (depth > 80) throw new Error(`render depth exceeded at ${path}`);
  if (node === null || node === undefined) return;
  if (typeof node === 'string' || typeof node === 'number') { collected.push({ text: String(node), path }); return; }
  if (Array.isArray(node)) { node.forEach((child, index) => render(child, `${path}[${index}]`, depth + 1)); return; }
  if (typeof node !== 'object') return;
  if (typeof node.type === 'function') {
    const name = node.type.displayName || node.type.name || 'anonymous';
    let output;
    try {
      output = node.type(node.props || {});
    } catch (error) {
      throw new Error(`${path} → <${name}> threw: ${String(error?.message || error)}`);
    }
    if (name === 'GroupCard') collected.push({ group: node.props.group, connected: node.props.connected, path });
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
render({ type: registration.Component, props });
const cards = collected.filter(item => item.group);
const badge = collected.filter(item => item.text === '未接入该协议');
check('one group set per protocol face', cards.length === 6, `— got ${cards.length}: ${cards.map(card => card.group.name).join(', ')}`);
check('every named group survives on one face', cards.filter(card => card.group.protocol === 'openai-completions' && !card.group.synthetic).length === 3, `— ${cards.map(card => card.group.name).join(', ')}`);
check('legacy providerId groups survive migration', cards.some(card => card.group.name === '历史分组' && card.group.host === 'newapi.app.bulabula.space'));
check('same-protocol routes share the default group', cards.filter(card => card.group.synthetic).length === 2);
check('a planned face without a route is rendered disconnected', badge.length === 1 && cards.filter(card => card.connected === false).length === 1);
check('a disconnected face keeps its planned models', cards.some(card => card.connected === false && card.group.name === '规划中的 Responses 组'));

forceTrue = true;
collected.length = 0;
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

if (failures.length > 0) process.exitCode = 1;
else console.log('\nrender smoke passed');
