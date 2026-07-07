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

export const isCrazyGames = () => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname;
  const referrer = document.referrer || '';
  const search = window.location.search;

  // Allow developer simulation via local URL query param: ?sim_crazygames=true
  if (search.includes('sim_crazygames')) {
    return true;
  }

  return (
    hostname.includes('crazygames') ||
    hostname.includes('crazy.games') ||
    referrer.includes('crazygames') ||
    referrer.includes('crazy.games')
  );
};

export const getCrazyGamesFallbackUrl = (roomCode, role = '') => {
  if (typeof window === 'undefined') return '';
  const referrer = document.referrer || '';
  let baseUrl = 'https://www.crazygames.com/game/swing-cricket';
  
  if (
    referrer.includes('crazygames.com/preview/') || 
    referrer.includes('crazy.games/preview/') ||
    referrer.includes('crazygames.com/game/') || 
    referrer.includes('crazy.games/game/')
  ) {
    baseUrl = referrer;
  }
  
  try {
    const urlObj = new URL(baseUrl);
    urlObj.searchParams.set('room', roomCode);
    if (role) {
      urlObj.searchParams.set('role', role);
    }
    return urlObj.toString();
  } catch (e) {
    const separator = baseUrl.includes('?') ? '&' : '?';
    let url = `${baseUrl}${separator}room=${roomCode}`;
    if (role) {
      url += `&role=${role}`;
    }
    return url;
  }
};
