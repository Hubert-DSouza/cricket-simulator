// Safe transparent localStorage fallback for cross-origin iframes (e.g. CrazyGames)
let safeStorage;
let isRestricted = false;

try {
  if (typeof window !== 'undefined') {
    const testKey = '__storage_test__';
    const nativeStorage = window.localStorage;
    nativeStorage.setItem(testKey, testKey);
    nativeStorage.removeItem(testKey);
    
    // Native localStorage is working normally
    safeStorage = {
      getItem: (key) => nativeStorage.getItem(key),
      setItem: (key, value) => nativeStorage.setItem(key, value),
      removeItem: (key) => nativeStorage.removeItem(key),
      clear: () => nativeStorage.clear(),
      key: (index) => nativeStorage.key(index),
      get length() { return nativeStorage.length; }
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
}

// ALWAYS redefine Window.prototype.localStorage to have a getter and setter
// to prevent third-party scripts from throwing when attempting to assign to it.
try {
  if (typeof Window !== 'undefined' && Window.prototype) {
    Object.defineProperty(Window.prototype, 'localStorage', {
      get: () => safeStorage,
      set: (val) => { safeStorage = val; },
      configurable: true
    });
  }
} catch (protoErr) {
  console.warn('[STORAGE] Failed to redefine Window.prototype.localStorage:', protoErr);
}

// Expose safeLocalStorage globally
if (typeof window !== 'undefined') {
  window.safeLocalStorage = safeStorage;
}
