import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

let dbInstance: Firestore | null = null;

function parseServiceAccount(): ServiceAccount {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error(
      'Falta FIREBASE_SERVICE_ACCOUNT_JSON en las variables de entorno.'
    );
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
  return dbInstance;
}
