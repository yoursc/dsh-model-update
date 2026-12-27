import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindGroups,
  diffModels,
  generateGroupProviderId,
  groupIdentity,
  hiddenKey,
  modelKey,
  modelListingUrl,
  modelRowOptions,
  modelSeries,
  normalizeDeletedModels,
  normalizeGroups,
  normalizeHiddenModels,
  normalizeModelStates,
  providerModels,
  reconcileModelStates,
  subscriptionTree
} from '../src/model-update-data.js';

const providerList = [
  {
    providerId: 'ofc',
    displayName: 'AI网关 OFC',
    protocol: 'openai-completions',
    baseURL: 'https://gw.example/v1',
    apiKeyEnv: 'K1',
    models: [{ id: 'm1', name: 'M1' }]
  },
  {
    providerId: 'c',
    displayName: 'AI网关 C',
    protocol: 'openai-completions',
    baseURL: 'https://gw.example/v1',
    apiKeyEnv: 'K1',
    models: [{ id: 'm2', name: 'M2' }]
  },
  {
    providerId: 'a',
    displayName: 'AI网关 A',
    protocol: 'anthropic-messages',
    baseURL: 'https://gw.example',
    apiKeyEnv: 'K1',
    models: [{ id: 'claude', name: 'Claude' }]
  }
];

test('normalizes hidden model records and drops malformed entries', () => {
  assert.deepEqual(normalizeHiddenModels([
    { providerId: 'gateway', modelId: 'm1', reason: 42 },
    { providerId: 'gateway' },
    null
  ]), [{ providerId: 'gateway', protocol: '', modelId: 'm1', reason: '', hiddenAt: '' }]);
});

test('normalizes deleted model records per subscription', () => {
  assert.deepEqual(normalizeDeletedModels([
    { host: 'gw.example', apiKeyEnv: 'K1', modelId: 'gone-1' },
    { host: 'gw.example', modelId: 'gone-2', apiKeyEnv: 42 },
    { host: 'gw.example', modelId: '' },
    { modelId: 'no-host' },
    null
  ]), [
    { host: 'gw.example', apiKeyEnv: 'K1', modelId: 'gone-1' },
    { host: 'gw.example', apiKeyEnv: '', modelId: 'gone-2' }
  ]);
});

test('keeps provider and protocol boundaries while projecting custom models', () => {
  assert.deepEqual(providerModels({ providers: {
    first: { displayName: 'First', api: 'openai-completions', baseURL: 'https://one', models: [{ id: 'same', name: 'One' }] },
    second: { api: 'anthropic-messages', models: [{ id: 'same' }, { name: 'ignored' }] }
  }}), [
    { providerId: 'first', displayName: 'First', protocol: 'openai-completions', api: 'openai-completions', baseURL: 'https://one', apiKeyEnv: '', subscriptionKey: 'openai-completions\u0000\u0000https://one', models: [{ id: 'same', name: 'One' }] },
    { providerId: 'second', displayName: 'second', protocol: 'anthropic-messages', api: 'anthropic-messages', baseURL: '', apiKeyEnv: '', subscriptionKey: 'anthropic-messages\u0000\u0000', models: [{ id: 'same', name: 'same' }] }
  ]);
  assert.notEqual(modelKey('first', 'openai-completions', 'same'), modelKey('second', 'openai-completions', 'same'));
  assert.equal(hiddenKey('first', 'same'), modelKey('first', '', 'same'));
});

test('binds legacy groups to a Provider by displayName and keeps the rest as planned groups', () => {
  const groups = bindGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'AI网关 OFC', modelIds: ['m1'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: '主力组', modelIds: ['m2'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-responses', name: '规划中的 Responses 组', modelIds: [] }
  ], providerList);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].providerId, 'ofc');
  assert.equal(groups[0].planned, false);
  assert.equal(groups[0].name, 'AI网关 OFC');
  assert.equal(groups[1].planned, true);
  assert.match(groups[1].providerId, /^group-/);
  assert.equal(groups[2].planned, true);
  assert.match(groups[2].providerId, /^group-/);
  assert.equal(groups[1].providerId, generateGroupProviderId('gw.example', 'K1', 'openai-completions', '主力组'));
});

test('honours a stored providerId only in the Provider-backed shape', () => {
  const groups = bindGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: '改过名字的分组', providerId: 'c', providerBacked: true, planned: false, modelIds: ['m2'] },
    // A schema-defaulted legacy record: defaults must not turn its old
    // `providerId` into a binding.
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: '历史分组', providerId: 'c', providerBacked: false, planned: false, modelIds: [] }
  ], providerList);
  assert.equal(groups[0].providerId, 'c');
  assert.equal(groups[0].planned, false);
  assert.equal(groups[0].name, 'AI网关 C');
  // A legacy record's `providerId` was only a key; it must not hijack the
  // Provider dict entry.
  assert.equal(groups[1].planned, true);
  assert.notEqual(groups[1].providerId, 'c');
});

test('keeps a planned face alive even when the subscription has no route for it', () => {
  const groups = bindGroups([{
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'anthropic-messages',
    name: 'Claude 组', modelIds: ['claude-sonnet-5-5'], planned: true, providerId: 'claude-group'
  }], providerList.filter(provider => provider.protocol !== 'anthropic-messages'));
  assert.deepEqual(groups.map(group => group.name), ['Claude 组']);
  assert.equal(groups[0].planned, true);
  assert.equal(groups[0].providerId, 'claude-group');
});

test('merges records sharing a legacy identity and records sharing a providerId', () => {
  assert.deepEqual(normalizeGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'A', modelIds: ['a'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'A', modelIds: ['b'] }
  ]), [{
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions',
    name: 'A', color: '#5b8def', modelIds: ['a', 'b'], disabled: false, providerId: '', providerBacked: false, planned: false
  }]);
  assert.deepEqual(normalizeGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'A', providerId: 'p1', providerBacked: true, planned: false, modelIds: ['a'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'B', providerId: 'p1', providerBacked: true, planned: false, modelIds: ['b'] }
  ]), [{
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions',
    name: 'A', color: '#5b8def', modelIds: ['a', 'b'], disabled: false, providerId: 'p1', providerBacked: true, planned: false
  }]);
});

test('keeps same-named groups apart across protocols and subscriptions', () => {
  const groups = normalizeGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: '主力组', modelIds: ['a'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'anthropic-messages', name: '主力组', modelIds: ['b'] },
    { host: 'gw.example', apiKeyEnv: 'K2', protocol: 'openai-completions', name: '主力组', modelIds: ['c'] }
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].modelIds[0], 'a');
  assert.equal(groups[1].modelIds[0], 'b');
  assert.equal(groups[2].modelIds[0], 'c');
  assert.notEqual(
    groupIdentity('gw.example', 'K1', 'openai-completions', '主力组'),
    groupIdentity('gw.example', 'K1', 'anthropic-messages', '主力组')
  );
});

test('normalizes groups and preserves removed state as an overlay', () => {
  assert.deepEqual(normalizeGroups([{ host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', name: ' main ', color: '', modelIds: ['a', 'a', 2, ''] }]), [{
    host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions',
    name: 'main', color: '#5b8def', modelIds: ['a'], disabled: false, providerId: '', providerBacked: false, planned: false
  }]);
  assert.deepEqual(normalizeGroups([{ host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', name: '   ' }]), []);
  assert.deepEqual(normalizeGroups([{ host: '', apiKeyEnv: 'K', protocol: 'openai-completions', name: 'A' }]), [{
    host: '', apiKeyEnv: 'K', protocol: 'openai-completions',
    name: 'A', color: '#5b8def', modelIds: [], disabled: false, providerId: '', providerBacked: false, planned: false
  }]);
  assert.deepEqual(normalizeModelStates([{ providerId: 'p', protocol: 'openai-completions', modelId: 'a', availability: 'removed' }]), [{ providerId: 'p', protocol: 'openai-completions', modelId: 'a', availability: 'removed' }]);
});

test('diffs a snapshot against configured models while keeping hidden models out', () => {
  const snapshot = [{ id: 'keep' }, { id: 'new-1', name: 'New One' }, { id: 'hidden-back' }];
  const { added, removed } = diffModels(
    snapshot,
    ['keep', 'gone', 'hidden-gone', 'hidden-back'],
    ['hidden-back', 'hidden-gone']
  );
  assert.deepEqual(added.map(model => model.id), ['new-1']);
  assert.deepEqual(removed, ['gone']);
});

test('marks models missing from a snapshot as removed and clears the mark when they return', () => {
  const states = [
    { providerId: 'p1', protocol: 'openai-completions', modelId: 'back', availability: 'removed' },
    { providerId: 'other', protocol: 'openai-completions', modelId: 'gone', availability: 'removed' }
  ];
  const targets = [
    { providerId: 'p1', protocol: 'openai-completions', modelIds: ['keep', 'back', 'gone-now'] },
    { providerId: 'p1', protocol: 'openai-completions', modelIds: ['gone-now', 'keep'] }
  ];
  assert.deepEqual(reconcileModelStates(states, targets, new Set(['keep', 'back'])), [
    { providerId: 'other', protocol: 'openai-completions', modelId: 'gone', availability: 'removed' },
    { providerId: 'p1', protocol: 'openai-completions', modelId: 'gone-now', availability: 'removed' }
  ]);
});

test('removed models keep group moves and get a delete action instead of pending or hidden', () => {
  const options = [
    { id: 'group:openai-completions\u0000主力组', label: '主力组' },
    { id: 'group:openai-completions\u0000备用组', label: '备用组' },
    { id: 'pending', label: '待分配' },
    { id: 'hidden', label: '隐藏' }
  ];
  const removed = modelRowOptions(options, 'removed');
  assert.deepEqual(removed.map(option => option.id), [
    'group:openai-completions\u0000主力组',
    'group:openai-completions\u0000备用组',
    'delete'
  ]);
  assert.deepEqual(removed[2], { id: 'delete', label: '删除', danger: true });
  assert.equal(modelRowOptions(options, 'available'), options);
});

test('derives a display series from prefixed ids, versions and variants', () => {
  assert.equal(modelSeries('ofc/deepseek-v4.1-flash'), 'deepseek');
  assert.equal(modelSeries('deepseek/deepseek-v4-pro'), 'deepseek');
  assert.equal(modelSeries('deepseek/deepseek-chat'), 'deepseek');
  assert.equal(modelSeries('claude-sonnet-5-5'), 'claude');
  assert.equal(modelSeries('claude-3-5-sonnet'), 'claude');
  assert.equal(modelSeries('gpt-4o-mini'), 'gpt');
  assert.equal(modelSeries('qwen/Qwen3-235B'), 'qwen');
  assert.equal(modelSeries('qwen/Qwen3.6-Plus'), 'qwen');
  assert.equal(modelSeries('qwen3.7-max'), 'qwen');
  assert.equal(modelSeries('hunyuan2.0-turbos'), 'hunyuan');
  assert.equal(modelSeries('hunyuan-v1-large'), 'hunyuan');
  assert.equal(modelSeries('glm4.5'), 'glm');
  assert.equal(modelSeries('o3-mini'), 'o');
  assert.equal(modelSeries('moonshot-v1-8k'), 'moonshot');
  assert.equal(modelSeries(''), '其他');
});

test('nests providers as subscription → API key → protocol', () => {
  const tree = subscriptionTree([
    { providerId: 'a', displayName: 'A', protocol: 'openai-completions', apiKeyEnv: 'K1', baseURL: 'https://gw.example/v1', models: [] },
    { providerId: 'b', displayName: 'B', protocol: 'openai-responses', apiKeyEnv: 'K1', baseURL: 'https://gw.example/v1', models: [] },
    { providerId: 'c', displayName: 'C', protocol: 'openai-completions', apiKeyEnv: 'K2', baseURL: 'https://gw.example/v1/', models: [] },
    { providerId: 'd', displayName: 'D', protocol: 'openai-completions', apiKeyEnv: 'K1', baseURL: 'https://other.example/v1', models: [] }
  ]);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].host, 'gw.example');
  assert.deepEqual(tree[0].keys.map(k => k.apiKeyEnv), ['K1', 'K2']);
  assert.deepEqual(tree[0].keys[0].protocols.map(p => p.protocol), ['openai-completions', 'openai-responses']);
  assert.deepEqual(tree[0].keys[0].protocols[0].providers.map(p => p.providerId), ['a']);
  assert.equal(tree[1].host, 'other.example');
});

test('builds the listing URL each protocol actually asks', () => {
  assert.equal(modelListingUrl({ protocol: 'openai-completions', baseURL: 'https://gw.example/v1/' }), 'https://gw.example/v1/models');
  assert.equal(modelListingUrl({ protocol: 'openai-responses', baseURL: 'https://gw.example/v1' }), 'https://gw.example/v1/models');
  assert.equal(modelListingUrl({ protocol: 'anthropic-messages', baseURL: 'https://gw.example' }), 'https://gw.example/v1/models?limit=1000');
  assert.equal(modelListingUrl({ protocol: 'anthropic-messages', baseURL: 'https://gw.example/v1' }), 'https://gw.example/v1/models?limit=1000');
  assert.equal(modelListingUrl({ protocol: 'openai-completions', baseURL: '' }), '');
});
