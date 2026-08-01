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

export const isSimulatedCrazyGames = () => {
  if (typeof window === 'undefined') return false;
  const search = window.location.search;
  return search.includes('sim_crazygames') || search.includes('crazy_games_sim');
};

export const isCrazyGames = () => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname;
  const referrer = document.referrer || '';
  const search = window.location.search;

  // Allow developer simulation via local URL query params: ?sim_crazygames=true or ?crazy_games_sim=true
  if (isSimulatedCrazyGames()) {
    return true;
  }

  return (
    hostname.includes('crazygames') ||
    hostname.includes('crazy.games') ||
    referrer.includes('crazygames') ||
    referrer.includes('crazy.games') ||
    search.includes('qaTool') ||
    search.includes('sdk_debug') ||
    search.includes('submissionId')
  );
};

export const getCrazyGamesFallbackUrl = (roomCode, role = '') => {
  if (typeof window === 'undefined') return '';
  const searchParams = new URLSearchParams(window.location.search);
  const submissionId = searchParams.get('submissionId');
  const gameBuildId = searchParams.get('gameBuildId');
  
  let baseUrl = 'https://www.crazygames.com/game/swing-cricket';
  
  // If we are in the CrazyGames developer preview, we will have submissionId in the iframe URL
  if (submissionId) {
    baseUrl = `https://www.crazygames.com/preview/${submissionId}`;
  }
  
  try {
    const urlObj = new URL(baseUrl);
    urlObj.searchParams.set('room', roomCode);
    
    if (submissionId && gameBuildId) {
      urlObj.searchParams.set('gameBuildId', gameBuildId);
      urlObj.searchParams.set('qaTool', 'true');
      urlObj.searchParams.set('role', 'developer');
    }
    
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
