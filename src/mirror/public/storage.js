const tabs = new Set(['steps', 'health', 'usage']);

export function readStoredValue(storage, key, fallback) {
  try { return storage().getItem(key) ?? fallback; } catch { return fallback; }
}

export function writeStoredValue(storage, key, value) {
  try { storage().setItem(key, value); } catch { /* storage unavailable */ }
}

export function removeStoredValue(storage, key) {
  try { storage().removeItem(key); } catch { /* storage unavailable */ }
}

export function rememberedTab(storage) {
  const saved = readStoredValue(storage, 'mirror-tab', 'steps');
  return tabs.has(saved) ? saved : 'steps';
}

export function rememberTab(storage, tab) {
  if (tabs.has(tab)) writeStoredValue(storage, 'mirror-tab', tab);
}
