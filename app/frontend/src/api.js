// Empty: requests go through the Vite proxy (see vite.config.js).
export const API = '';
// Some features exist only in the offline app (see offline/api.js).
export const OFFLINE = false;

export async function api(url, options, fallback) {
  const response = await fetch(API + url, options);
  const body = await response.text();
  let result;
  try {
    result = JSON.parse(body);
  } catch {
    throw Error(`The backend did not answer properly (HTTP ${response.status}). Is it running?`);
  }
  if (!response.ok) {
    const error = Error(typeof result.detail === 'string' ? result.detail : fallback);
    error.status = response.status;
    throw error;
  }
  return result;
}

export const sendJson = body => ({
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(body),
});

export const subjectName = q => q.subject === 'Unknown' ? 'No subject' : q.subject;
