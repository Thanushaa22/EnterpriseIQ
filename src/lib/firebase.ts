import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated Workspace provider requesting read-only Google Drive access
export const googleDriveAuthProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_DRIVE_SCOPES) {
  googleDriveAuthProvider.addScope(scope);
}
googleDriveAuthProvider.setCustomParameters({ prompt: 'consent select_account' });

// Cached strictly in memory (never localStorage or sessionStorage)
let cachedGoogleDriveAccessToken: string | null = null;
let isConnectingDrive = false;

onAuthStateChanged(auth, (user: User | null) => {
  if (!user && !isConnectingDrive) {
    cachedGoogleDriveAccessToken = null;
  }
});

export async function connectGoogleDrive(): Promise<{
  accessToken: string;
  email: string | null;
}> {
  try {
    isConnectingDrive = true;
    const result = await signInWithPopup(auth, googleDriveAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Unable to obtain Google Drive access token from sign-in.');
    }
    cachedGoogleDriveAccessToken = credential.accessToken;
    return {
      accessToken: cachedGoogleDriveAccessToken,
      email: result.user.email,
    };
  } finally {
    isConnectingDrive = false;
  }
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedGoogleDriveAccessToken;
}

export function clearGoogleDriveAccessToken(): void {
  cachedGoogleDriveAccessToken = null;
}
