import test from 'node:test';
import assert from 'node:assert/strict';

// The browser bundle calls `window.__ModuleLoader__.load(...)` at import time,
// so provide a tiny loader shim and a React stub before importing it.
const React = {
  createElement: () => null,
  useCallback: fn => fn,
  useState: value => [value, () => {}],
  useEffect: () => {},
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot()
};

let moduleExports;
globalThis.window = {
  __ModuleLoader__: {
    load: ({ id, factory }) => {
      assert.equal(id, 'dsh-model-update');
      moduleExports = factory(name => {
        assert.equal(name, 'react');
        return React;
      });
    }
  }
};

await import('../lib/client.js');
const { apply, inject } = moduleExports;

function fakeForm(value) {
  return {
    getSnapshot: () => ({ status: 'ready', writable: true, value }),
    subscribe: () => () => {},
    set: async () => true
  };
}

test('client bundle registers only the settings section', async () => {
  const registrations = [];
  const ctx = {
    get: () => ({ discoverModels: async () => ({ ok: true, value: [] }) }),
    configForms: {
      get: name => fakeForm(name === 'model-update' ? {} : { providers: {} })
    },
    slots: {
      inject: (name, register) => { register(); },
      register: (options, Component) => {
        registrations.push({ options, Component });
        return () => {};
      }
    }
  };

  await apply(ctx);

  assert.deepEqual(inject, ['slots', 'configForms', 'settingsSchema']);
  assert.equal(registrations.length, 1);
  const [{ options, Component }] = registrations;
  assert.equal(options.name, 'settings.section');
  assert.equal(options.id, 'model-update');
  assert.equal(typeof Component, 'function');
  assert.equal(options.label, '模型更新');
});
