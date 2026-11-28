// Publish a site survey for everyone, straight from the organiser's phone. The phone keeps a
// GitHub key (fine-grained, this repo only, Contents read and write) and edits the geo block of
// src/data/market.json. That commit rebuilds and republishes the site in about a minute.
import { store } from './sensors.js';

const REPO = 'Ashley-Pettit/inverloch-market', FILE = 'src/data/market.json', API = 'https://api.github.com';
const KEY = 'ghKey';
export const KEY_URL = 'https://github.com/settings/personal-access-tokens/new';
export const hasKey = () => !!store.get(KEY);
export const forgetKey = () => store.del(KEY);

async function gh(path, opts = {}, key = store.get(KEY)) {
  let r;
  try {
    r = await fetch(API + path, { ...opts, cache: 'no-store', headers: {
      Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch (e) { throw new Error("Couldn't reach GitHub. Check your signal and try again."); }
  if (r.status === 401) throw new Error("GitHub didn't accept the key. It may be mistyped or expired. Make a new one in Organiser tools.");
  if (r.status === 403 || r.status === 404) throw new Error('The key can\'t change Stall Finder. It needs access to inverloch-market with Contents set to "Read and write".');
  if (r.status === 409 || r.status === 422) throw new Error('Someone else changed the map at the same moment. Try again.');
  if (!r.ok) throw new Error(`GitHub said no (${r.status}). Try again in a minute.`);
  return r.json();
}

const fromB64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
function toB64(text) {
  const bytes = new TextEncoder().encode(text); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Checks the key can read the repo, then saves it on this phone.
export async function saveKey(key) {
  key = key.trim();
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(key)) throw new Error('That doesn\'t look like a GitHub key. It should start with "github_pat_".');
  await gh(`/repos/${REPO}/contents/${FILE}?ref=main`, {}, key);
  store.set(KEY, key);
}

// Writes lat, lon and bearing into the geo block and commits. Returns the new short version id.
export async function publishGeo(r, pointCount) {
  const f = await gh(`/repos/${REPO}/contents/${FILE}?ref=main`);
  const text = fromB64(f.content);
  const at = text.indexOf('"geo"'), end = text.indexOf('}', at);
  if (at < 0 || end < 0) throw new Error("Couldn't find the map position in the data file.");
  let block = text.slice(at, end), hits = 0;
  const put = (name, val) => { block = block.replace(new RegExp(`("${name}":\\s*)(-?[\\d.]+|true|false)`), (m, p) => { hits++; return p + val; }); };
  put('lat', r.lat); put('lon', r.lon); put('bearing', r.bearing); put('surveyed', 'true');
  if (hits < 4) throw new Error("Couldn't update the map position in the data file.");
  const out = text.slice(0, at) + block + text.slice(end);
  if (out === text) return { same: true };
  const day = new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric' });
  const res = await gh(`/repos/${REPO}/contents/${FILE}`, { method: 'PUT', body: JSON.stringify({
    message: `Site survey ${day}: lat ${r.lat}, lon ${r.lon}, bearing ${r.bearing} (${pointCount} points, fit ${r.rms.toFixed(1)} m)`,
    content: toB64(out), sha: f.sha, branch: 'main' }) });
  return { version: res.commit.sha.slice(0, 7) };
}
