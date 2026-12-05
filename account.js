import { firebaseConfig } from './config.js';

export async function connectAccount(onChange, onError, onServices) {
  const [appSdk, authSdk, firestoreSdk, storageSdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js')
  ]);
  const app = appSdk.initializeApp(firebaseConfig);
  const auth = authSdk.getAuth(app);
  await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
  const services = {
    db: firestoreSdk.getFirestore(app),
    firestoreSdk,
    storage: storageSdk.getStorage(app),
    storageSdk
  };
  onServices?.(services);
  authSdk.onIdTokenChanged(auth, async user => {
    try {
      if (!user) return await onChange(null);
      const token = await user.getIdTokenResult();
      await onChange({
        uid: user.uid,
        email: user.email || '',
        admin: token.claims.admin === true,
        local: false
      });
    } catch (error) {
      onError(error);
    }
  }, onError);
  return {
    signIn: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
    createAccount: (email, password) => authSdk.createUserWithEmailAndPassword(auth, email, password),
    signOut: () => authSdk.signOut(auth),
    refreshClaims: () => auth.currentUser?.getIdToken(true)
  };
}
