let backendUrl = import.meta.env.VITE_BACKEND_URL;

// In local development, route all API/Socket.IO traffic through Vite's reverse proxy (same host/port).
// This leverages the proxy configuration in vite.config.js (which has secure: false to bypass SSL issues).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  backendUrl = window.location.origin;
}

if (!backendUrl) {
  backendUrl = "https://localhost:3001"; // Fallback dev port
}

export const BACKEND_URL = backendUrl;
export const IS_DEV = import.meta.env.DEV;
export const IS_PROD = import.meta.env.PROD;
