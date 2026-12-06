# Production desk setup

Open workspace.html on the same origin as the studio to share the Firebase session without a second admin login. The self-selected Artist, Producer, Songwriter, Composer and Management roles do not grant any permission.

1. Deploy the updated Firestore and Storage rules using the Firebase CLI and the existing Movaeriah Firebase project. Test the access rules with test accounts before production rollout. Storage's Firestore rule lookups may prompt to enable the service agent’s Firestore access on initial deploy. Configure bucket CORS for the Vercel origin and allow the domain in Firebase Auth wherever required.
2. Use a trusted Firebase Admin SDK environment connected to movaeriah-records. Verify the exact management account and UID, then preserve its existing custom claims and add admin: true. Never infer admin from an editable profile or an email hardcoded in client JS.
3. To approve a producer, verify their UID and use the same trusted SDK to add producer: true while preserving existing claims. Have users sign out and back in after changes.

## Smoke test

- Create an ordinary Artist test account; submit a short original recording. Confirm the request appears under My submissions.
- Use another ordinary account. Producer and Management focus must not grant access to the request or audio. Confirm guest access also fails.
- Sign in as an approved producer. Claim the request before audio becomes available, then deliver an audio result. Confirm another approved producer cannot open the claimed request or recording.
- Sign in as the artist and preview the delivered audio. Confirm it is not published in the public marketplace and one artist cannot open another artist’s studio.
- Sign in as the admin; Admin is default. Switching views should not alter server permissions.

The production desk does not publish music or send anything to distributors. Audio files must be browser supported and under 50 MB. Queue listings show up to 60 matches per view. A failed upload can leave a private draft; it can be deleted from My submissions.

For a controlled smoke test, enable `productionQueueEnabled` in `workspace-rollout.mjs` on localhost. After checking production rules with separate test accounts, enable it for the website and redeploy. The initial deployment ships with audio uploads off.

## Account recovery and management access

- **Existing sign-in:** open the Production Desk or Studio sign-in page, choose **Forgot password?**, and enter your exact Firebase sign-in email. Follow the provider’s one-time link from the inbox, choose a new password, then sign in again with it. The form intentionally responds the same way even if that address is not registered. If no mail arrives, check spam and confirm the exact address in Firebase Console → Authentication → Users. In Authentication, enable email/password and enable email enumeration protection where available.
- **Signed in:** open Production Desk → Your workspace → **Change password**. Enter your current password, a new one, and confirm it. The current password is verified before changing it. Do not email passwords or store them in project files.
- **First management sign-in:** verify the intended email in Firebase Console → Authentication → Users. If there is no record, create the account using **Add user** or the Studio sign-up screen. If using the console, generate a unique strong temporary password in a password manager, keep it private, and reset it through the verified mailbox. Creating a user or choosing the Management view never grants admin access.
- In a trusted environment, initialize Firebase Admin for the exact project ID **movaeriah-records** with existing application default credentials that have Firebase Authentication admin permission. Verify the user’s UID and email match the intended management account and confirm its owner controls that mailbox. Preserve any existing claims before adding the admin claim. Do not run Admin SDK code from a browser, create a public admin endpoint, or paste a service-account key into this app or repository.

```js
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

initializeApp({ credential: applicationDefault(), projectId: 'movaeriah-records' });
const auth = getAuth();
const expectedUid = process.env.VERIFIED_MANAGEMENT_UID;
const expectedEmail = process.env.VERIFIED_MANAGEMENT_EMAIL?.trim().toLowerCase();
if (!expectedUid || !expectedEmail) throw new Error('Verify the UID and email before continuing.');
const account = await auth.getUser(expectedUid);
if (account.disabled || account.email?.toLowerCase() !== expectedEmail) {
  throw new Error('Active account UID and email do not match.');
}
await auth.setCustomUserClaims(account.uid, { ...account.customClaims, admin: true });
```

Sign out and back in after granting the claim; **Admin** becomes the default view. Use a separate approved test producer with a trusted producer claim to test the queue. Do not grant admin to ordinary artists or producers.

### Rules rollout, without opening the bucket

From the project checkout, preview the checked-in **firestore.rules** and **storage.rules**, and back up any currently deployed custom rules before replacing them. Run the Firebase CLI authenticated as the project owner:

```bash
firebase deploy --project movaeriah-records --only firestore:rules,storage
```

This deploys rules, not Firebase Hosting. If working in the console instead, confirm the project ID, open **Firestore Database → Rules**, paste the repo’s **firestore.rules**, review and publish. Repeat with **Storage → Rules** using **storage.rules**. Do not use test mode or wildcard public read/write. For queue rules that read Firestore from Storage, complete the project’s service permission prompt if shown. Check both updated tabs, then run the separate-account smoke tests before enabling the queue. Use exact Vercel/localhost origins in Storage CORS as needed for browser playback, not wildcard origins.

### Headphones and microphone

Connect headphones before recording, grant browser microphone permission when prompted, and play the backing track. Choose **Microphone and playback devices** in the Booth. Use the input selector when the browser exposes microphones. Use the output selector or system output controls when the browser cannot route output itself. A Bluetooth headset may be forced into a lower-quality call profile when its microphone is active; for more predictable stereo, use wired headphones or a separate mic. The microphone is not played back live, and built-in or open playback speakers can still bleed physically into the microphone.
