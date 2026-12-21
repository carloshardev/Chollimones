import {
  normalizeUserDoc,
  type UserDoc,
} from '../../src/config/userTypes.js';
import {
  DEALS_CACHE_COLLECTION,
  DEALS_CACHE_DOC_ID,
  MAX_CACHE_ENTRIES,
  pruneDealsCache,
  toDealCacheKey,
  type DealCacheMap,
} from '../../src/services/dealsCache.js';

interface ServiceAccountJson {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface FirestoreValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  clientEmail: string;
}

let cachedToken: CachedToken | null = null;

export function parseServiceAccountJson(rawInput: string): ServiceAccountJson {
  let raw = rawInput.trim();
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith('"') && raw.endsWith('"'))
  ) {
    raw = raw.slice(1, -1);
  }
  const parsed = JSON.parse(raw) as Partial<ServiceAccountJson>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON incompleto (faltan project_id, client_email o private_key).'
    );
  }
  return {
    project_id: parsed.project_id,
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, '\n'),
  };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeJson(obj: unknown): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getAccessToken(sa: ServiceAccountJson): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedToken &&
    cachedToken.clientEmail === sa.client_email &&
    cachedToken.expiresAtMs - nowMs > 5 * 60 * 1000
  ) {
    return cachedToken.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
  const claimSet = base64UrlEncodeJson({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  });

  const signingInput = `${header}.${claimSet}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`Error OAuth Firebase (${tokenResp.status}): ${errText}`);
  }

  const tokenData = (await tokenResp.json()) as {
    access_token: string;
    expires_in?: number;
  };

  cachedToken = {
    accessToken: tokenData.access_token,
    expiresAtMs: nowMs + (tokenData.expires_in ?? 3600) * 1000,
    clientEmail: sa.client_email,
  };

  return cachedToken.accessToken;
}

export function fromFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value) return undefined;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('arrayValue' in value) {
    return (value.arrayValue?.values ?? []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in value) {
    const out: Record<string, unknown> = {};
    const fields = value.mapValue?.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export class FirestoreRestClient {
  private readonly sa: ServiceAccountJson;
  private readonly baseUrl: string;

  constructor(serviceAccountJson: string) {
    this.sa = parseServiceAccountJson(serviceAccountJson);
    this.baseUrl = `https://firestore.googleapis.com/v1/projects/${this.sa.project_id}/databases/(default)/documents`;
  }

  async getActiveUsers(): Promise<UserDoc[]> {
    const token = await getAccessToken(this.sa);
    const resp = await fetch(`${this.baseUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'users' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'paused' },
              op: 'EQUAL',
              value: { booleanValue: false },
            },
          },
        },
      }),
    });

    if (!resp.ok) {
      throw new Error(`Firestore runQuery error (${resp.status}): ${await resp.text()}`);
    }

    const rows = (await resp.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreValue> };
    }>;

    const users: UserDoc[] = [];
    for (const row of rows) {
      if (!row.document?.name) continue;
      const docId = row.document.name.split('/').pop();
      const chatId = Number(docId);
      if (!Number.isFinite(chatId)) continue;

      const decoded: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row.document.fields ?? {})) {
        decoded[k] = fromFirestoreValue(v);
      }
      users.push(normalizeUserDoc(chatId, decoded as Partial<UserDoc>));
    }

    return users;
  }

  async loadDealsCache(): Promise<DealCacheMap> {
    const token = await getAccessToken(this.sa);
    const url = `${this.baseUrl}/${DEALS_CACHE_COLLECTION}/${DEALS_CACHE_DOC_ID}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (resp.status === 404) {
      return {};
    }

    if (!resp.ok) {
      throw new Error(`Firestore get cache error (${resp.status}): ${await resp.text()}`);
    }

    const doc = (await resp.json()) as {
      fields?: Record<string, FirestoreValue>;
    };

    const rawItems = fromFirestoreValue(doc.fields?.items) as
      | Record<string, { p?: number | null; t?: number }>
      | undefined;

    if (!rawItems || typeof rawItems !== 'object') {
      return {};
    }

    const cache: DealCacheMap = {};
    for (const [k, entry] of Object.entries(rawItems)) {
      if (entry && typeof entry.t === 'number') {
        cache[k] = {
          p: typeof entry.p === 'number' ? entry.p : null,
          t: entry.t,
        };
      }
    }
    return cache;
  }

  async saveDealsBatch(
    entries: Array<{ id: string; price: number | null }>,
    cache: DealCacheMap,
    dedupDays = 7
  ): Promise<void> {
    if (entries.length === 0) return;

    const nowMs = Date.now();
    const delta: DealCacheMap = {};

    for (const entry of entries) {
      const key = toDealCacheKey(entry.id);
      const record = { p: entry.price, t: nowMs };
      cache[key] = record;
      delta[key] = record;
    }

    const token = await getAccessToken(this.sa);
    const docUrl = `${this.baseUrl}/${DEALS_CACHE_COLLECTION}/${DEALS_CACHE_DOC_ID}`;

    const { pruned, removedCount } = pruneDealsCache(cache, dedupDays, nowMs);
    const needsPrune =
      removedCount >= 50 || Object.keys(cache).length > MAX_CACHE_ENTRIES;

    if (needsPrune) {
      const resp = await fetch(docUrl, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            items: toFirestoreValue(pruned),
            updatedAt: toFirestoreValue(nowMs),
          },
        }),
      });
      if (!resp.ok) {
        throw new Error(`Firestore prune error (${resp.status}): ${await resp.text()}`);
      }
      return;
    }

    const params = new URLSearchParams();
    params.append('updateMask.fieldPaths', 'updatedAt');
    for (const key of Object.keys(delta)) {
      params.append('updateMask.fieldPaths', `items.${key}`);
    }

    const resp = await fetch(`${docUrl}?${params.toString()}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          items: toFirestoreValue(delta),
          updatedAt: toFirestoreValue(nowMs),
        },
      }),
    });

    if (!resp.ok) {
      throw new Error(`Firestore patch error (${resp.status}): ${await resp.text()}`);
    }
  }
}
