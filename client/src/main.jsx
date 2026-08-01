import './utils/storageFallback'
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
            {this.state.error ? (
              typeof this.state.error === 'object'
                ? (this.state.error.stack || this.state.error.message || JSON.stringify(this.state.error, null, 2))
                : String(this.state.error)
            ) : 'Unknown Error'}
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

