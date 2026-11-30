import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextThemeMode,
  persistTheme,
  resolveInitialTheme,
  THEME_STORAGE_KEY,
  type StorageLike,
} from './theme';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('resolveInitialTheme reads persisted dark/light preference or falls back to system preference', () => {
  assert.equal(resolveInitialTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' }), false), 'dark');
  assert.equal(resolveInitialTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'light' }), true), 'light');
  assert.equal(resolveInitialTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'invalid' }), true), 'dark');
  assert.equal(resolveInitialTheme(createMemoryStorage(), false), 'light');
});

test('persistTheme writes theme and nextThemeMode toggles cleanly', () => {
  const storage = createMemoryStorage();
  const switched = nextThemeMode('light');
  assert.equal(switched, 'dark');
  persistTheme(switched, storage);
  assert.equal(resolveInitialTheme(storage, false), 'dark');
  assert.equal(nextThemeMode(switched), 'light');
});
