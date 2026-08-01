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
  try {
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      writable: true,
      configurable: true
    });
  } catch (err) {
    window.localStorage = mockStorage;
  }
}

import React, { Component } from 'react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import './utils/soundEffects'

// Global window error listener for unhandled errors
window.addEventListener('error', (event) => {
  console.error('[UNCAUGHT ERROR]', event.error || event.message, event.filename, event.lineno, event.colno);
});

window.addEventListener('unhandledrejection', (event) => {
  console.error('[UNHANDLED PROMISE REJECTION]', event.reason);
});

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[REACT ERROR BOUNDARY]', error, errorInfo);
    this.setState({ errorInfo });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '24px',
          backgroundColor: '#1e1b4b',
          color: '#ff4d5a',
          fontFamily: 'monospace',
          minHeight: '100vh',
          boxSizing: 'border-box',
          overflow: 'auto',
          zIndex: 999999,
          position: 'fixed',
          inset: 0
        }}>
          <h2 style={{ fontSize: '1.5rem', marginBottom: '12px' }}>⚠️ RUNTIME ERROR CAUGHT:</h2>
          <pre style={{ backgroundColor: '#0f172a', padding: '16px', borderRadius: '8px', color: '#f87171', overflowX: 'auto', fontSize: '0.9rem' }}>
            {this.state.error && this.state.error.toString()}
            {'\n\n'}
            {this.state.errorInfo && this.state.errorInfo.componentStack}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

