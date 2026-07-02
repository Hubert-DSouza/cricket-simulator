let backendUrl = import.meta.env.VITE_BACKEND_URL;

// If no backend URL is set, default to the current page's origin.
// In dev, this routes traffic through Vite's reverse proxy.
// In production, this automatically routes traffic to the host serving the client.
if (typeof window !== 'undefined' && !backendUrl) {
  backendUrl = window.location.origin;
}

if (!backendUrl) {
  backendUrl = "https://localhost:3001"; // Fallback dev port
}

export const BACKEND_URL = backendUrl;
export const IS_DEV = import.meta.env.DEV;
export const IS_PROD = import.meta.env.PROD;
