export interface PublicFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

// Public Firebase Web SDK identifiers for the provisioned walkathawa Firestore database.
// Included as default fallback so external deployments (e.g. Cloudflare) work with zero env vars.
export const PUBLIC_FIREBASE_CONFIG: PublicFirebaseConfig = {
  projectId: 'advance-sandbox-gmzf6',
  appId: '1:448261670736:web:e522dae37b9cb1face0e55',
  apiKey: 'AIzaSyC52g5zyvwkpuqYuP2SlW9yqU50KXxm3DE',
  authDomain: 'advance-sandbox-gmzf6.firebaseapp.com',
  firestoreDatabaseId: 'walkathawa',
  storageBucket: 'advance-sandbox-gmzf6.firebasestorage.app',
  messagingSenderId: '448261670736',
};
