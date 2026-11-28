import {parseDocument} from './data.js';

/**
 * Fetches and validates one JGF document.
 * @param {string} url - URL relative to the application or an absolute URL.
 * @param {RequestInit} [options] - Optional request settings.
 * @param {typeof fetch} [fetchData=fetch] - Fetch implementation.
 * @returns {Promise<ReturnType<typeof parseDocument>>} Source and renderable graphs.
 */
export async function loadGraphDocument(url, options, fetchData = fetch) {
  const response = await fetchData(url, options);
  if (!response.ok) throw new Error(`Graph request failed (HTTP ${response.status}).`);
  return parseDocument(await response.text(), 'Graph response');
}

/**
 * Loads the example relative to the app location, including subdirectory hosting.
 * @param {typeof fetch} [fetchData=fetch] - Fetch implementation.
 * @returns {Promise<ReturnType<typeof parseDocument>>} Source and renderable graphs.
 */
export function loadDefaultSourceData(fetchData = fetch) {
  return loadGraphDocument('./data/default_jgf_data.json', undefined, fetchData);
}
