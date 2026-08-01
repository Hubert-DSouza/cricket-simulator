// Safe transparent localStorage fallback for cross-origin iframes (e.g. CrazyGames)
let safeStorage;
let isRestricted = false;

// Store original native descriptor if present to avoid recursive loops
let nativeGetter = null;
try {
  if (typeof Window !== 'undefined' && Window.prototype) {
    const desc = Object.getOwnPropertyDescriptor(Window.prototype, 'localStorage');
    if (desc && desc.get) {
      nativeGetter = desc.get;
    }
  }
} catch (e) {}

try {
  if (typeof window !== 'undefined') {
    const testKey = '__storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    
    // Cache the native localStorage object using the getter to prevent infinite loop recursion
    const nativeLocalStorage = nativeGetter ? nativeGetter.call(window) : window.localStorage;
    
    // Native localStorage is working normally
    safeStorage = {
      getItem: (key) => nativeLocalStorage.getItem(key),
      setItem: (key, value) => nativeLocalStorage.setItem(key, value),
      removeItem: (key) => nativeLocalStorage.removeItem(key),
      clear: () => nativeLocalStorage.clear(),
      key: (index) => nativeLocalStorage.key(index),
      get length() { return nativeLocalStorage.length; }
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

// Expose safeLocalStorage globally
if (typeof window !== 'undefined') {
  window.safeLocalStorage = safeStorage;
}

// Override Window.prototype.localStorage with both getter and setter to prevent third-party crashes
try {
  if (typeof Window !== 'undefined' && Window.prototype) {
    Object.defineProperty(Window.prototype, 'localStorage', {
      get() {
        return safeStorage;
      },
      set(val) {
        console.warn('[STORAGE] Reassignment of window.localStorage prevented.');
      },
      configurable: true
    });
  }
} catch (protoErr) {
  // Ignore prototype errors
}
