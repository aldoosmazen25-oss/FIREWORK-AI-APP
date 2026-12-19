import { getFreshIdToken, testFirestoreConnection } from './firebase';
import { handleFirestoreApiRequest } from './firestore-data';

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  void testFirestoreConnection();

  const firestoreResult = await handleFirestoreApiRequest<T>(path, options);
  if (firestoreResult.handled) {
    return firestoreResult.data as T;
  }

  const idToken = await getFreshIdToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (idToken) {
    headers.set('Authorization', `Bearer ${idToken}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(payload.error || `Request failed (${response.status})`) as Error & {
      errors?: Record<string, string>;
      status?: number;
      errorCode?: string;
      errorCategory?: string;
    };
    err.errors = payload.errors;
    err.status = response.status;
    err.errorCode = typeof payload.errorCode === 'string' ? payload.errorCode : undefined;
    err.errorCategory = typeof payload.errorCategory === 'string' ? payload.errorCategory : undefined;
    throw err;
  }

  return payload as T;
}
