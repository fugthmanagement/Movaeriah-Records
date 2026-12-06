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
    requestPasswordReset: email => requestPasswordReset(authSdk, auth, email),
    changePassword: (current, next) => changePassword(authSdk, auth, current, next),
    signOut: () => authSdk.signOut(auth),
    refreshClaims: () => auth.currentUser?.getIdToken(true)
  };
}

export const RESET_NOTICE = 'If that email has a password account, Firebase will send a reset link. Check spam if you don’t see it.';

export async function requestPasswordReset(sdk, auth, email) {
  email = String(email).trim();
  if (!email) throw new Error('Enter your sign-in email.');
  try {
    await sdk.sendPasswordResetEmail(auth, email);
  } catch (error) {
    // Do not disclose whether this address, account, or targeted rate limit exists.
    if (!['auth/user-not-found', 'auth/user-disabled', 'auth/invalid-credential',
      'auth/invalid-email', 'auth/too-many-requests'].includes(error.code)) {
      throw new Error('Password reset is temporarily unavailable. Please try again later.');
    }
  }
  return RESET_NOTICE;
}

export async function changePassword(sdk, auth, current, next) {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Sign in with email and password first.');
  if (!current || !next || next.length < 6) throw new Error('Enter your current password and a new password of at least six characters.');
  const credential = sdk.EmailAuthProvider.credential(user.email, current);
  try {
    await sdk.reauthenticateWithCredential(user, credential);
  } catch (error) {
    if (['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(error.code)) {
      throw new Error('Current password didn’t match. Try again or reset it from the sign-in screen.');
    }
    throw new Error('Could not verify this sign-in. Sign in again and retry.');
  }
  if (auth.currentUser !== user) throw new Error('Your sign-in changed. Sign in again and retry.');
  try {
    await sdk.updatePassword(user, next);
  } catch (error) {
    if (['auth/weak-password', 'auth/password-does-not-meet-requirements'].includes(error.code)) {
      throw new Error('Use a stronger password that meets the project’s password policy.');
    }
    throw new Error('Password couldn’t be changed. Sign in again and retry.');
  }
}

export function bindResetForm(form, client, showStatus) {
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter ?? form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const account = client();
      if (!account) throw new Error('Sign-in is still starting. Please try again.');
      showStatus(await account.requestPasswordReset(new FormData(form).get('email')));
      form.reset();
    } catch (error) {
      showStatus(error.message || 'Password reset is temporarily unavailable.');
    } finally {
      button.disabled = false;
    }
  };
}
