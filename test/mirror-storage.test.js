import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readStoredValue, writeStoredValue, removeStoredValue, rememberedTab, rememberTab } from '../src/mirror/public/storage.js';

function memory() {
  const values = new Map();
  return {
    values,
    storage: () => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    }),
  };
}

test('remembers each normal Mirror tab', () => {
  const store = memory();
  for (const tab of ['steps', 'health', 'usage']) {
    rememberTab(store.storage, tab);
    assert.equal(store.values.get('mirror-tab'), tab);
    assert.equal(rememberedTab(store.storage), tab);
  }
});

test('does not replace the saved tab with the temporary block view', () => {
  const store = memory();
  rememberTab(store.storage, 'health');
  rememberTab(store.storage, 'block');
  assert.equal(rememberedTab(store.storage), 'health');
});

test('falls back to Steps for missing and invalid saved tabs', () => {
  const store = memory();
  assert.equal(rememberedTab(store.storage), 'steps');
  for (const tab of ['block', 'unknown']) {
    store.values.set('mirror-tab', tab);
    assert.equal(rememberedTab(store.storage), 'steps');
  }
});

test('storage access failures do not interrupt stored preference and key operations', () => {
  const store = memory();
  writeStoredValue(store.storage, 'mirror-key', 'watcher');
  assert.equal(readStoredValue(store.storage, 'mirror-key', ''), 'watcher');
  removeStoredValue(store.storage, 'mirror-key');
  assert.equal(readStoredValue(store.storage, 'mirror-key', ''), '');

  const denied = () => { throw new Error('storage blocked'); };
  assert.equal(rememberedTab(denied), 'steps');
  assert.doesNotThrow(() => rememberTab(denied, 'usage'));
  assert.equal(readStoredValue(denied, 'mirror-key', ''), '');
  assert.doesNotThrow(() => writeStoredValue(denied, 'mirror-key', 'key'));
  assert.doesNotThrow(() => removeStoredValue(denied, 'mirror-key'));

  const brokenMethods = () => ({
    getItem() { throw new Error('storage blocked'); },
    setItem() { throw new Error('storage blocked'); },
    removeItem() { throw new Error('storage blocked'); },
  });
  assert.equal(readStoredValue(brokenMethods, 'mirror-tab', 'steps'), 'steps');
  assert.doesNotThrow(() => writeStoredValue(brokenMethods, 'mirror-key', 'key'));
  assert.doesNotThrow(() => removeStoredValue(brokenMethods, 'mirror-key'));
});
