import { firebaseConfig } from './config.js';

export async function connectAccount(onChange, onError) {
  if (!firebaseConfig) {
    await onChange({ uid: 'local', email: '', admin: true, local: true });
    return null;
  }
  const [app, sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')
  ]);
  const auth = sdk.getAuth(app.initializeApp(firebaseConfig));
  await sdk.setPersistence(auth, sdk.browserLocalPersistence);
  sdk.onIdTokenChanged(auth, async user => {
    try {
      if (!user) return await onChange(null);
      const token = await user.getIdTokenResult();
      await onChange({ uid: user.uid, email: user.email, admin: token.claims.admin === true, local: false });
    } catch (error) { onError(error); }
  }, onError);
  return {
    signIn: (email, password) => sdk.signInWithEmailAndPassword(auth, email, password),
    signOut: () => sdk.signOut(auth)
  };
}
