const backendUrl =
  import.meta.env.VITE_BACKEND_URL ??
  (import.meta.env.DEV ? "http://localhost:3001" : null);

if (!backendUrl) {
  throw new Error("VITE_BACKEND_URL is not configured. Please define it in your environment variables.");
}

export const BACKEND_URL = backendUrl;
export const IS_DEV = import.meta.env.DEV;
export const IS_PROD = import.meta.env.PROD;
