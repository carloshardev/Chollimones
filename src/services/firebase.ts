import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

let dbInstance: Firestore | null = null;

function parseServiceAccount(): ServiceAccount {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    throw new Error(
      'Falta FIREBASE_SERVICE_ACCOUNT_JSON en las variables de entorno.'
    );
  }
  // Por si se pegó con comillas simples o dobles envolviendo todo el JSON
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith('"') && raw.endsWith('"'))
  ) {
    raw = raw.slice(1, -1);
  }
  const parsed = JSON.parse(raw) as ServiceAccount & { private_key?: string };
  if (parsed.private_key) {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  return parsed;
}

export function getDb(): Firestore {
  if (dbInstance) {
    return dbInstance;
  }

  if (getApps().length === 0) {
    initializeApp({
      credential: cert(parseServiceAccount()),
    });
  }

  dbInstance = getFirestore();
  dbInstance.settings({ ignoreUndefinedProperties: true });
  return dbInstance;
}
