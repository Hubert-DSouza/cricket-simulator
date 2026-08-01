// Safe transparent localStorage fallback for cross-origin iframes (e.g. CrazyGames)
let safeStorage;
let isRestricted = false;

try {
  if (typeof window !== 'undefined') {
    const testKey = '__storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    
    // Native localStorage is working normally
    safeStorage = {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
      removeItem: (key) => window.localStorage.removeItem(key),
      clear: () => window.localStorage.clear(),
      key: (index) => window.localStorage.key(index),
      get length() { return window.localStorage.length; }
    };
  }
} catch (e) {
  isRestricted = true;
}

if (isRestricted || !safeStorage) {
  console.warn('[STORAGE] Native localStorage is restricted in this environment. Falling back to in-memory storage.');
  const memoryStore = {};
  safeStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null,
    setItem: (key, value) => { memoryStore[key] = String(value); },
    removeItem: (key) => { delete memoryStore[key]; },
    clear: () => { for (const key in memoryStore) delete memoryStore[key]; },
    key: (index) => Object.keys(memoryStore)[index] || null,
    get length() { return Object.keys(memoryStore).length; }
  };

  // Attempt prototype override as a secondary fallback for third-party libraries
  try {
    if (typeof Window !== 'undefined' && Window.prototype) {
      Object.defineProperty(Window.prototype, 'localStorage', {
        get: () => safeStorage,
        configurable: true
      });
    }
  } catch (protoErr) {
    // Ignore prototype errors
  }
}

// Expose safeLocalStorage globally
if (typeof window !== 'undefined') {
  window.safeLocalStorage = safeStorage;
}
