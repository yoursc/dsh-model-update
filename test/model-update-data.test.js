import test from 'node:test';
import assert from 'node:assert/strict';
import { groupIdentity, groupsForScope, hiddenKey, modelKey, normalizeGroups, normalizeHiddenModels, normalizeModelStates, providerModels } from '../src/model-update-data.js';

test('normalizes hidden model records and drops malformed entries', () => {
  assert.deepEqual(normalizeHiddenModels([
    { providerId: 'gateway', modelId: 'm1', reason: 42 },
    { providerId: 'gateway' },
    null
  ]), [{ providerId: 'gateway', protocol: '', modelId: 'm1', reason: '', hiddenAt: '' }]);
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

test('puts current DSH models into a display-name default group for the face', () => {
  const groups = groupsForScope({ modelGroups: [] }, {
    host: 'gw.example',
    apiKeyEnv: 'K1',
    protocol: 'openai-completions',
    displayName: 'AI网关 OFC',
    models: [{ id: 'm1' }, { id: 'm2' }]
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'AI网关 OFC');
  assert.equal(groups[0].host, 'gw.example');
  assert.equal(groups[0].apiKeyEnv, 'K1');
  assert.equal(groups[0].synthetic, true);
  assert.deepEqual(groups[0].modelIds, ['m1', 'm2']);
});

test('shares one group set across every route of the same protocol', () => {
  // Two routes, same host, same key, same protocol — the face owns one set.
  const models = [{ id: 'a' }, { id: 'b' }];
  const first = groupsForScope({ modelGroups: [] }, {
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', displayName: 'Route A', models
  });
  const second = groupsForScope({ modelGroups: [] }, {
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', displayName: 'Route B', models
  });
  assert.deepEqual(first.map(group => group.groupId), second.map(group => group.groupId));
  assert.equal(first[0].name, 'Route A');
});

test('allows several groups on one subscription face', () => {
  const stored = { modelGroups: [
    { host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', groupId: 'a', name: '主力组', modelIds: ['m1'] },
    { host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', groupId: 'b', name: '便宜组', modelIds: ['m2'] },
    { host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', groupId: 'c', name: '实验组', modelIds: [] }
  ] };
  const groups = groupsForScope(stored, {
    host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions',
    models: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }]
  });
  assert.deepEqual(groups.map(group => group.name), ['openai-completions', '主力组', '便宜组', '实验组']);
  // The face default only takes what no explicit group claimed.
  assert.deepEqual(groups[0].modelIds, ['m3']);
  assert.deepEqual(groups[1].modelIds, ['m1']);
});

test('keeps subscriptions apart even when the protocol matches', () => {
  const stored = { modelGroups: [{
    host: 'gw.example', apiKeyEnv: 'K2', protocol: 'openai-completions',
    groupId: 'mine', name: '另一个 Key 的分组', modelIds: ['a']
  }] };
  const groups = groupsForScope(stored, {
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', models: [{ id: 'a' }]
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].synthetic, true);
  assert.deepEqual(groups[0].modelIds, ['a']);
});

test('keeps a planned face alive even when the subscription has no route for it', () => {
  const stored = { modelGroups: [{
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'anthropic-messages',
    groupId: 'planned', name: 'Claude 组', modelIds: ['claude-sonnet-5-5']
  }] };
  const groups = groupsForScope(stored, {
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'anthropic-messages', models: []
  });
  assert.deepEqual(groups.map(group => group.name), ['Claude 组']);
  assert.deepEqual(groups[0].modelIds, ['claude-sonnet-5-5']);
});

test('merges duplicate group records sharing a name', () => {
  assert.deepEqual(normalizeGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'A', modelIds: ['a'] },
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'A', modelIds: ['b'] }
  ]), [{
    host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions',
    name: 'A', color: '#5b8def', modelIds: ['a', 'b'], disabled: false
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
  assert.deepEqual(normalizeGroups([{ host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', name: ' main ', color: '', modelIds: ['a', 'a', 2] }]), [{
    host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions',
    name: 'main', color: '#5b8def', modelIds: ['a'], disabled: false
  }]);
  assert.deepEqual(normalizeGroups([{ host: 'h', apiKeyEnv: 'K', protocol: 'openai-completions', name: '   ' }]), []);
  assert.deepEqual(normalizeModelStates([{ providerId: 'p', protocol: 'openai-completions', modelId: 'a', availability: 'removed' }]), [{ providerId: 'p', protocol: 'openai-completions', modelId: 'a', availability: 'removed' }]);
});

test('nests providers as subscription → API key → protocol', async () => {
  const { subscriptionTree } = await import('../src/model-update-data.js');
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

test('builds the listing URL each protocol actually asks', async () => {
  const { modelListingUrl } = await import('../src/model-update-data.js');
  assert.equal(modelListingUrl({ protocol: 'openai-completions', baseURL: 'https://gw.example/v1/' }), 'https://gw.example/v1/models');
  assert.equal(modelListingUrl({ protocol: 'openai-responses', baseURL: 'https://gw.example/v1' }), 'https://gw.example/v1/models');
  assert.equal(modelListingUrl({ protocol: 'anthropic-messages', baseURL: 'https://gw.example' }), 'https://gw.example/v1/models?limit=1000');
  assert.equal(modelListingUrl({ protocol: 'anthropic-messages', baseURL: 'https://gw.example/v1' }), 'https://gw.example/v1/models?limit=1000');
  assert.equal(modelListingUrl({ protocol: 'openai-completions', baseURL: '' }), '');
});
