import test from 'node:test';
import assert from 'node:assert/strict';
import { groupsForProvider, hiddenKey, modelKey, normalizeGroups, normalizeHiddenModels, normalizeModelStates, providerModels } from '../src/model-update-data.js';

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

test('puts current DSH models into a display-name default group', () => {
  const groups = groupsForProvider({ modelGroups: [] }, { providerId: 'aigateway-official', protocol: 'openai-completions', displayName: 'AI网关 OFC', models: [{ id: 'm1' }, { id: 'm2' }] });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'AI网关 OFC');
  assert.equal(groups[0].synthetic, true);
  assert.deepEqual(groups[0].modelIds, ['m1', 'm2']);
});

test('merges duplicate group records by groupId', () => {
  assert.deepEqual(normalizeGroups([
    { providerId: 'p', protocol: 'openai-completions', groupId: 'default', name: 'A', modelIds: ['a'] },
    { providerId: 'p', protocol: 'openai-completions', groupId: 'default', name: 'A', modelIds: ['b'] }
  ]), [{ providerId: 'p', protocol: 'openai-completions', groupId: 'default', name: 'A', color: '#5b8def', modelIds: ['a', 'b'], disabled: false }]);
});

test('normalizes groups and preserves removed state as an overlay', () => {
  assert.deepEqual(normalizeGroups([{ providerId: 'p', protocol: 'openai-completions', groupId: 'main', name: '', color: '', modelIds: ['a', 'a', 2] }]), [{ providerId: 'p', protocol: 'openai-completions', groupId: 'main', name: 'main', color: '#5b8def', modelIds: ['a'], disabled: false }]);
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
