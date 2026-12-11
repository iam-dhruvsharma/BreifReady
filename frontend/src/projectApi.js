import { createClient } from '@supabase/supabase-js';

const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_API_URL } = import.meta.env;
const apiUrl = (VITE_API_URL || 'http://127.0.0.1:8765').replace(/\/+$/, '');

export const supabase = VITE_SUPABASE_URL && VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)
  : null;

export async function projectRequest(path, { method = 'GET', payload, signal } = {}) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Sign in to access your projects.');

  const headers = { Authorization: 'Bearer ' + data.session.access_token };
  if (payload !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(apiUrl + path, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal,
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.detail === 'string' ? result.detail : 'Request failed (' + response.status + ').');
  }
  return result;
}
