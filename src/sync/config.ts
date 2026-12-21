/**
 * Which Firebase project holds shared trips. These values are not secret:
 * they only name the project. What keeps trips private is firestore.rules.
 * null = sharing is switched off in this build.
 */
export const firebaseConfig: {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
} | null = {
  apiKey: 'AIzaSyB9AGofrotXqzygpUgI51EyM81X16B1TXA',
  authDomain: 'my-travel-companion-c0baa.firebaseapp.com',
  projectId: 'my-travel-companion-c0baa',
  storageBucket: 'my-travel-companion-c0baa.firebasestorage.app',
  messagingSenderId: '608147607060',
  appId: '1:608147607060:web:222144cbb1e284b667e101',
};

export const sharingAvailable = firebaseConfig !== null;
