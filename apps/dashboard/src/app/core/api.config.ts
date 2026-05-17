const browserHostname =
  typeof window !== 'undefined' ? window.location.hostname : 'localhost';

export const API_BASE_URL = `http://${browserHostname}:3000/api`;
