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
