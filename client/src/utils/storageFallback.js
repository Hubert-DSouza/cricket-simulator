// Safe transparent localStorage fallback for cross-origin iframes (e.g. CrazyGames)
try {
  if (typeof window !== 'undefined') {
    const testKey = '__storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
  }
} catch (e) {
  console.warn('[STORAGE] localStorage is restricted in this environment. Falling back to in-memory storage.', e);
  const memoryStore = {};
  const mockStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null,
    setItem: (key, value) => { memoryStore[key] = String(value); },
    removeItem: (key) => { delete memoryStore[key]; },
    clear: () => { for (const key in memoryStore) delete memoryStore[key]; },
    key: (index) => Object.keys(memoryStore)[index] || null,
    get length() { return Object.keys(memoryStore).length; }
  };

  // Attempt to override on Window.prototype first (which is configurable and intercepts all instances)
  let success = false;
  try {
    if (typeof Window !== 'undefined' && Window.prototype) {
      Object.defineProperty(Window.prototype, 'localStorage', {
        get: () => mockStorage,
        configurable: true
      });
      success = true;
    }
  } catch (protoErr) {
    // Ignore and proceed to window override
  }

  if (!success) {
    try {
      Object.defineProperty(window, 'localStorage', {
        get: () => mockStorage,
        configurable: true
      });
    } catch (winErr) {
      try {
        window.localStorage = mockStorage;
      } catch (assignErr) {
        console.error('[STORAGE] Critical: Could not mock localStorage', assignErr);
      }
    }
  }
}
