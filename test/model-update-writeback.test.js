import test from 'node:test';
import assert from 'node:assert/strict';
import { bindGroups } from '../src/model-update-data.js';
import { applyWritebackPlan, groupsAfterWriteback, planWriteback, verifyWriteback } from '../src/model-update-writeback.js';

function baseProviders() {
  return {
    ofc: {
      displayName: 'AI网关 OFC',
      api: 'openai-completions',
      baseURL: 'https://gw.example/v1',
      apiKeyEnv: 'K1',
      headers: { 'X-Test': '1' },
      modelOverrides: { m1: { name: 'override' } },
      models: [
        { id: 'm1', name: 'M1', contextWindow: 128000 },
        { id: 'm2', name: 'M2' }
      ]
    },
    claude: {
      displayName: 'AI网关 A',
      api: 'anthropic-messages',
      baseURL: 'https://gw.example',
      apiKeyEnv: 'K1',
      models: [{ id: 'claude', name: 'Claude' }]
    }
  };
}

const snapshot = models => [{
  host: 'gw.example',
  apiKeyEnv: 'K1',
  fetchedAt: '2026-11-10T00:00:00.000Z',
  models
}];

function group(overrides) {
  const merged = {
    host: 'gw.example',
    apiKeyEnv: 'K1',
    protocol: 'openai-completions',
    name: '主力组',
    color: '#5b8def',
    modelIds: [],
    disabled: false,
    providerId: '',
    planned: false,
    ...overrides
  };
  if (!('providerBacked' in merged)) merged.providerBacked = !merged.planned && Boolean(merged.providerId);
  return merged;
}

test('updates only models and preserves the full model entries', () => {
  const providers = baseProviders();
  const plan = planWriteback({
    providers,
    groups: [group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: ['m2', 'm1', 'new-model'] })],
    snapshots: snapshot([{ id: 'new-model', name: 'New Model' }])
  });
  assert.deepEqual(plan.changes.errors, []);
  assert.equal(plan.ops.length, 1);
  assert.deepEqual(plan.ops[0], {
    op: 'set',
    path: ['providers', 'ofc', 'models'],
    value: [
      { id: 'm2', name: 'M2' },
      { id: 'm1', name: 'M1', contextWindow: 128000 },
      { id: 'new-model', name: 'New Model' }
    ]
  });
  assert.deepEqual(plan.changes.updates[0].addedIds, ['new-model']);
  assert.deepEqual(plan.changes.updates[0].removedIds, []);
  // Untouched Provider, untouched fields.
  assert.equal(providers.ofc.baseURL, 'https://gw.example/v1');
});

test('hidden models leave their Provider on writeback, like deleted ones', () => {
  const hiddenOnly = planWriteback({
    providers: baseProviders(),
    groups: [group({ providerId: 'ofc', modelIds: ['m2'] })],
    hiddenModels: [{ providerId: 'ofc', protocol: 'openai-completions', modelId: 'm1' }]
  });
  assert.deepEqual(hiddenOnly.ops, [{
    op: 'set',
    path: ['providers', 'ofc', 'models'],
    value: [{ id: 'm2', name: 'M2' }]
  }]);
  assert.deepEqual(hiddenOnly.changes.updates[0].removedIds, ['m1']);

  const providers = baseProviders();
  providers.ofc.models.push({ id: 'm3', name: 'M3' });
  const plan = planWriteback({
    providers,
    groups: [group({ providerId: 'ofc', modelIds: ['m2'] })],
    hiddenModels: [{ providerId: 'ofc', protocol: 'openai-completions', modelId: 'm1' }],
    deletedModels: [{ host: 'gw.example', apiKeyEnv: 'K1', modelId: 'm3' }]
  });
  assert.equal(plan.ops.length, 1);
  assert.deepEqual(plan.ops[0].path, ['providers', 'ofc', 'models']);
  assert.deepEqual(plan.ops[0].value.map(model => model.id), ['m2']);
  assert.deepEqual(plan.changes.updates[0].removedIds, ['m1', 'm3']);
});

test('a planned group creates a Provider from the same-protocol template', () => {
  const providers = baseProviders();
  const plan = planWriteback({
    providers,
    groups: [group({
      providerId: 'group-spare',
      name: '备用组',
      planned: true,
      modelIds: ['m2', 'new-model']
    })],
    snapshots: snapshot([{ id: 'new-model', name: 'New Model' }])
  });
  assert.deepEqual(plan.changes.errors, []);
  // ofc loses m2 because the new group claims it.
  assert.equal(plan.ops.length, 2);
  const op = plan.ops.find(item => item.path.join('/') === 'providers/group-spare');
  assert.deepEqual(op.path, ['providers', 'group-spare']);
  assert.equal(op.value.displayName, '备用组');
  assert.equal(op.value.api, 'openai-completions');
  assert.equal(op.value.baseURL, 'https://gw.example/v1');
  assert.equal(op.value.apiKeyEnv, 'K1');
  assert.deepEqual(op.value.headers, { 'X-Test': '1' });
  assert.equal(op.value.modelOverrides, undefined);
  assert.deepEqual(op.value.models, [
    { id: 'm2', name: 'M2' },
    { id: 'new-model', name: 'New Model' }
  ]);
  assert.equal(op.value.providerId, undefined);
  assert.deepEqual(plan.changes.updates[0].removedIds, ['m2']);
});

test('a planned group claims its models out of an untouched Provider', () => {
  const providers = baseProviders();
  const plan = planWriteback({
    providers,
    groups: [group({ providerId: 'group-spare', name: '备用组', planned: true, modelIds: ['m2'] })]
  });
  assert.deepEqual(plan.changes.errors, []);
  const update = plan.changes.updates.find(item => item.providerId === 'ofc');
  assert.deepEqual(update.removedIds, ['m2']);
  assert.deepEqual(update.afterIds, ['m1']);
  const create = plan.changes.creates[0];
  assert.deepEqual(create.modelIds, ['m2']);
  const opsByPath = new Map(plan.ops.map(op => [op.path.join('/'), op]));
  assert.deepEqual(opsByPath.get('providers/ofc/models').value.map(model => model.id), ['m1']);
  assert.equal(opsByPath.get('providers/group-spare').value.models[0].id, 'm2');
});

test('a model moved across protocols keeps its capacities but drops the source compat profile', () => {
  const providers = baseProviders();
  providers.ofc.models[0].compat = { supportsTemperature: false };
  const plan = planWriteback({
    providers,
    groups: [group({
      providerId: 'group-anthropic',
      name: '跨协议组',
      protocol: 'anthropic-messages',
      planned: true,
      modelIds: ['m1']
    })]
  });
  const op = plan.ops.find(item => item.path.join('/') === 'providers/group-anthropic');
  assert.equal(op.value.baseURL, 'https://gw.example');
  assert.equal(op.value.apiKeyEnv, 'K1');
  assert.deepEqual(op.value.models, [{ id: 'm1', name: 'M1', contextWindow: 128000 }]);
});

test('empty and unwritable planned groups are skipped instead of written', () => {
  const empty = planWriteback({
    providers: baseProviders(),
    groups: [group({ providerId: 'group-empty', name: '空组', planned: true, modelIds: [] })]
  });
  assert.deepEqual(empty.ops, []);
  assert.equal(empty.changes.skipped[0].kind, 'planned-empty');
  assert.equal(empty.changes.errors.length, 0);

  const noRoute = planWriteback({
    providers: baseProviders(),
    groups: [group({
      providerId: 'group-responses',
      name: 'Responses 组',
      protocol: 'openai-responses',
      planned: true,
      modelIds: ['m2']
    })]
  });
  assert.deepEqual(noRoute.ops, []);
  assert.equal(noRoute.changes.skipped[0].kind, 'no-route');
  assert.equal(noRoute.changes.errors.length, 0);
});

test('a model with no source blocks writing instead of inventing an entry', () => {
  const plan = planWriteback({
    providers: baseProviders(),
    groups: [group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: ['m2', 'unknown-model'] })]
  });
  assert.equal(plan.ops.length, 0);
  assert.deepEqual(plan.changes.errors, [{
    kind: 'missing-model',
    providerId: 'ofc',
    groupName: 'AI网关 OFC',
    modelIds: ['unknown-model'],
    message: '分组「AI网关 OFC」引用了来源未知的模型：unknown-model'
  }]);
});

test('a deleted group and an emptied group both remove their Provider; unrelated catalog routes stay', () => {
  const providers = baseProviders();
  providers.catalog = { displayName: '内置', api: 'openai-completions', baseURL: 'https://catalog.example', apiKeyEnv: 'K1' };
  const plan = planWriteback({
    providers,
    groups: [
      group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: [] }),
      group({ providerId: 'claude', name: 'AI网关 A', protocol: 'anthropic-messages', modelIds: [], disabled: true }),
      // A catalog route with no explicit models must survive even when its
      // group is empty: there is nothing in DSH to clear.
      group({ providerId: 'catalog', name: '内置', protocol: 'openai-completions', modelIds: [] })
    ]
  });
  const byProvider = new Map(plan.changes.deletes.map(item => [item.providerId, item]));
  assert.equal(byProvider.get('ofc').reason, 'group-empty');
  assert.equal(byProvider.get('claude').reason, 'group-deleted');
  assert.equal(byProvider.has('catalog'), false);
  assert.deepEqual(plan.ops.map(op => [op.op, op.path]), [
    ['unset', ['providers', 'ofc']],
    ['unset', ['providers', 'claude']]
  ]);
});

test('groupsAfterWriteback drops tombstones, turns empty providers into planned shells and closes creates', () => {
  const groups = [
    group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: [] }),
    group({ providerId: 'claude', name: 'AI网关 A', protocol: 'anthropic-messages', modelIds: [], disabled: true }),
    group({ providerId: 'group-spare', name: '备用组', planned: true, modelIds: ['m2'] })
  ];
  const plan = {
    changes: {
      creates: [{ providerId: 'group-spare' }],
      deletes: [
        { providerId: 'ofc', reason: 'group-empty', host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'AI网关 OFC', groupName: 'AI网关 OFC', color: '#5b8def' },
        { providerId: 'claude', reason: 'group-deleted', host: 'gw.example', apiKeyEnv: 'K1', protocol: 'anthropic-messages', name: 'AI网关 A', groupName: 'AI网关 A' }
      ],
      updates: [],
      errors: [],
      skipped: []
    }
  };
  const next = groupsAfterWriteback(groups, plan);
  assert.equal(next.some(item => item.providerId === 'claude'), false);
  const shell = next.find(item => item.providerId === 'ofc');
  assert.equal(shell.planned, true);
  assert.deepEqual(shell.modelIds, []);
  assert.equal(next.find(item => item.providerId === 'group-spare').planned, false);
});

test('groupsAfterWriteback keeps a shell for an emptied Provider that was never stored', () => {
  const plan = {
    changes: {
      creates: [],
      deletes: [{ providerId: 'born', reason: 'group-empty', host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'Born', groupName: 'Born', color: '#123456' }],
      updates: [],
      errors: [],
      skipped: []
    }
  };
  const next = groupsAfterWriteback([], plan);
  assert.deepEqual(next, [{
    host: 'gw.example',
    apiKeyEnv: 'K1',
    protocol: 'openai-completions',
    name: 'Born',
    color: '#123456',
    modelIds: [],
    disabled: false,
    providerId: 'born',
    providerBacked: false,
    planned: true
  }]);
});

test('verifyWriteback compares the read-back model id lists and Provider presence', () => {
  const plan = {
    changes: {
      updates: [{ providerId: 'ofc', afterIds: ['m1', 'm2'] }],
      creates: [{ providerId: 'group-spare', modelIds: ['m2'] }],
      deletes: [{ providerId: 'gone' }],
      errors: [],
      skipped: []
    }
  };
  const ok = {
    ofc: { models: [{ id: 'm1' }, { id: 'm2' }] },
    'group-spare': { models: [{ id: 'm2' }] }
  };
  assert.deepEqual(verifyWriteback(plan, ok), []);
  const broken = {
    ofc: { models: [{ id: 'm2' }, { id: 'm1' }] },
    gone: { models: [] }
  };
  const mismatches = verifyWriteback(plan, broken);
  assert.deepEqual(mismatches.map(item => item.providerId).sort(), ['gone', 'group-spare', 'ofc']);
});

test('bindGroups and planWriteback agree on a migrated legacy group', () => {
  const providers = baseProviders();
  const bound = bindGroups([
    { host: 'gw.example', apiKeyEnv: 'K1', protocol: 'openai-completions', name: 'AI网关 OFC', modelIds: ['m1'] }
  ], Object.entries(providers).map(([providerId, provider]) => ({
    providerId,
    displayName: provider.displayName,
    protocol: provider.api,
    baseURL: provider.baseURL,
    apiKeyEnv: provider.apiKeyEnv,
    models: (provider.models || []).map(model => ({ id: model.id, name: model.name }))
  })));
  assert.equal(bound[0].providerId, 'ofc');
  const plan = planWriteback({ providers, groups: bound });
  assert.deepEqual(plan.changes.updates[0].removedIds, ['m2']);
});

function applyOpsToProviders(providers, ops) {
  for (const op of ops) {
    if (op.path[0] !== 'providers') continue;
    if (op.op === 'unset') {
      delete providers[op.path[1]];
      continue;
    }
    if (op.path.length === 2) {
      providers[op.path[1]] = op.value;
    } else if (op.path[2] === 'models') {
      providers[op.path[1]] = { ...(providers[op.path[1]] || {}), models: op.value };
    }
  }
}

test('applyWritebackPlan fenced-mutates, verifies read-back and persists the group cleanup', async () => {
  const providers = baseProviders();
  const groups = [group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: ['m1'] })];
  const plan = planWriteback({ providers, groups });
  const doc = { providers: structuredClone(providers) };
  const writes = [];
  let mutateArgs;
  const providerForm = {
    mutate: async (ops, revision) => {
      mutateArgs = { ops, revision };
      applyOpsToProviders(doc.providers, ops);
      return true;
    },
    getSnapshot: () => ({ value: doc })
  };
  const outcome = await applyWritebackPlan({
    plan,
    revision: 7,
    providerForm,
    form: { set: async (field, value) => { writes.push([field, value]); return true; } },
    groups
  });
  assert.equal(outcome.status, 'applied');
  assert.equal(outcome.persisted, true);
  assert.equal(mutateArgs.revision, 7);
  assert.deepEqual(mutateArgs.ops, plan.ops);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'modelGroups');
  assert.deepEqual(writes[0][1].find(item => item.providerId === 'ofc').modelIds, ['m1']);
});

test('applyWritebackPlan stops before persisting anything when the Provider write is refused', async () => {
  const providers = baseProviders();
  const groups = [group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: ['m1'] })];
  const plan = planWriteback({ providers, groups });
  const writes = [];
  const outcome = await applyWritebackPlan({
    plan,
    revision: 7,
    providerForm: {
      mutate: async () => false,
      getSnapshot: () => ({ value: { providers } })
    },
    form: { set: async (field, value) => { writes.push([field, value]); return true; } },
    groups
  });
  assert.equal(outcome.status, 'refused');
  assert.equal(writes.length, 0);
});

test('applyWritebackPlan reports a read-back mismatch', async () => {
  const providers = baseProviders();
  const groups = [group({ providerId: 'ofc', name: 'AI网关 OFC', modelIds: ['m1'] })];
  const plan = planWriteback({ providers, groups });
  const wrote = [];
  const outcome = await applyWritebackPlan({
    plan,
    revision: 7,
    providerForm: {
      // Accepted but the document still shows the old models.
      mutate: async () => true,
      getSnapshot: () => ({ value: { providers: structuredClone(providers) } })
    },
    form: { set: async (field, value) => { wrote.push([field, value]); return true; } },
    groups
  });
  assert.equal(outcome.status, 'mismatch');
  assert.deepEqual(outcome.mismatches.map(item => item.providerId), ['ofc']);
  assert.equal(outcome.persisted, true);
  assert.equal(wrote.length, 1);
});
