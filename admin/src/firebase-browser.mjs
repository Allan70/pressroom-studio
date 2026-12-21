// Bundle only the Firebase app and Auth APIs needed by the staff console.
export { initializeApp } from 'firebase/app';
export {
  GoogleAuthProvider, browserPopupRedirectResolver, initializeAuth,
  inMemoryPersistence, signInWithPopup, signOut,
} from 'firebase/auth';
