# NEXTORA V7: human tasks (demo list)

Everything here needs a person. The AI will not create, guess or fake any of it.
All items are on **free** plans. Never paste a key or password into chat, an issue or the repo.

Status: `[ ]` not started, `[x]` done (add who and when).

| # | Task | Why | Link | Cost | Done when | Status |
|---|---|---|---|---|---|---|
| 1 | Install **Expo Go** on the iPhone (App Store, search "Expo Go") | The demo runs in Expo Go by scanning a QR code; no app build needed | App Store | Free | Expo Go opens on the phone | [ ] |
| 2 | Create a free **Cloudflare** account, then run `npx wrangler login` | The Gemini key lives only in a Cloudflare Worker, never in the app | https://dash.cloudflare.com/sign-up | Free plan | `npx wrangler whoami` shows your account | [x] 2026-12-08: worker deployed (checked: `/ask` answers 401 without a token) |
| 3 | Create a **Gemini API key** in Google AI Studio | Powers Ask NEXTORA through the worker | https://aistudio.google.com/apikey | Free tier (limits NOT VERIFIED) | A key is shown in AI Studio (do not copy it anywhere but the terminal prompt in step 4) | [x] 2026-12-08: worker is live, so the key is set (key itself not checked) |
| 4 | Run `npm run setup:worker` | Deploys the worker and stores the key with `wrangler secret put GEMINI_API_KEY` (hidden prompt) | — | Free | `npm run check:worker` passes with a Firebase ID token | [x] 2026-12-08: worker deployed to nextora-ai.*.workers.dev |
| 5 | Run `firebase login`, then `npm run deploy:rules -- --project nextora-dev-68159` | Puts the V7 security rules live; the script runs the tests first and stops if any fail | https://console.firebase.google.com | Spark (free) | Command ends with "Deploy complete"; Firestore > Rules in the console shows the new date | [x] 2026-12-08: reported by the team ("rules live") |
| 6 | Put the public web config for `nextora-dev-68159` into `config/firebase.dev.json` | The app reads it to reach Firebase (it is public, not a secret) | Firebase console > Project settings > Your apps > Web | Free | The app no longer shows "Backend not set up".  | [x] 2026-12-08: config/firebase.dev.json has all six keys (checked) |
| 7 | Sign up test users in the app (email + password) | Needed for matching, chats, forum and the moderator | — | Free | Users appear in Firebase console > Authentication | [x] 2026-12-08: reported by the team. NOTE: the `persona-*`, `dbg*`, `rv-*`, `ld-*` @example.com users were created by mistake by e2e runs and should be deleted |
| 8 | Set the **moderator role** (steps below) | Moderation powers come only from `roles/{uid}`, set by a human | Firebase console > Firestore | Free | That user sees moderator actions in the app | [ ] |
| 9 | Supply **real content** (`data/seed/*.json`) and **native-speaker reviews** | The app shows only checked content; production offers only reviewed languages | — | Free | `npm run seed:content -- --env dev` loads your files; in `locales/meta.ts` each reviewed language has `reviewedBy`, `reviewedOn` and `released: true` | [ ] |
| 10 | Add `nextora-psi.vercel.app` and `adityajaindxb.github.io` to **Authentication > Settings > Authorized domains** | "Email me a sign-in link" returns to the live site; Firebase only allows listed domains (today: localhost and the firebaseapp/web.app domains) | Firebase console > Authentication > Settings | Free | Both domains are listed; a sign-in link sent from each live site opens and signs in | [x] 2026-12-08: reported by the team (not re-tested here) |
| 11 | Turn on **Google** in Authentication > Sign-in method (pick a support email) | "Continue with Google" is built; until this is on, it shows "This sign-in option isn't switched on yet" | Firebase console > Authentication > Sign-in method | Free | Google sign-in works on both live sites | [x] 2026-12-08: reported by the team (not re-tested here) |
| 12 | Turn on **Apple** in Authentication > Sign-in method (Services ID, key, Key ID, Team ID; add Firebase's `__/auth/handler` URL to the Services ID) | "Continue with Apple" is built and waits on this | Apple Developer + Firebase console | **PAID**: Apple Developer Program $99/yr | Apple sign-in works on both live sites | [ ] |
| 13 | Native-speaker review of the 13 AI-drafted languages (te, pa, gu, mr, kn, si, ps, fa, zh, fr, id, sw, am) | They are machine drafts; production offers only reviewed ones | — | Free | `reviewedBy`, `reviewedOn`, `released: true` set in `locales/meta.ts` | [ ] |
| 14 | Check the privacy, consent, account-deletion and moderator text in every language, including `hi`, `ar`, `ur`, `ml`, `ta`, `bn`, `ne`, `tl`, `ru` | It was rewritten in December 2026 to match what the app does; the translations are machine drafts | — | Free | A native speaker (and ideally someone legal, for the English) has signed it off | [ ] |
| 15 | **Approve meetup hosts**: in `roles/{uid}` add the field `host`, type **boolean**, `true` | Only approved people, moderators and admins can create meetups. Current volunteers can't host until this is done | Firebase console > Firestore | Free | The person sees the host button after reopening the app | [ ] |

## Step 8 in detail: make a user a moderator

1. Firebase console > project `nextora-dev-68159` > **Authentication** > Users. Copy the **User UID** of the test user.
2. Go to **Firestore Database** > Data.
3. Click **Start collection** (or open `roles` if it exists). Collection ID: `roles`.
4. Document ID: paste the UID.
5. Add field: name `role`, type **string**, value `moderator`. Save.
6. In the app, sign out and back in as that user.

## Releasing the security changes (dev project)

Do these in order. Nothing here has been run against `nextora-dev-68159`.

1. `git checkout rules-step1`, then `npm run deploy:rules -- --project nextora-dev-68159`. These rules only add what the new app needs; the app that is live now keeps working. Then wait until Firestore > Indexes shows everything as **Enabled**, including the single-field settings for `votes.uid` and `rsvps.uid`. Until then the new app's directory and account deletion fail.
2. Merge the `fix/rules-security` pull request. `main` needs a pull request with passing `app` and `worker` checks. Merging publishes the website.
3. `cd worker && npx wrangler deploy` (creates the `RateLimiter` Durable Object).
4. Check the website headers: `curl -sI https://nextora-psi.vercel.app` should list `content-security-policy`, `x-frame-options`, `x-content-type-options`, `referrer-policy` and `permissions-policy`.
5. Do task 15, then from `fix/rules-security` or `main` run `npm run deploy:rules -- --project nextora-dev-68159`.

Between steps 2 and 5, moderators can still read chats through the database rules, and deleting an account still removes the whole chat for both people, although the new privacy text says otherwise. Keep that gap short.

After step 5, anyone still on the old app (an open tab, an old Expo Go copy) can't post, reply, message, send requests or host until they reload or update. The old app also can't delete an account that has a conversation: it stops with an error and keeps the account.

Any later change to `firestore.rules` or the indexes must be deployed to both `nextora-dev-68159` and `nextora-prod`.

People appear in the directory only after they open the new app once.

## Moving the website to `nextora-prod`

Already done (2026-12-17): the rules and indexes from `fix/rules-security` are deployed there, the two website domains are authorised, and email and Google sign-in are on. It holds no data.

Before changing `WEB_FIREBASE` to `'prod'` in `scripts/buildWeb.mjs`:

- [ ] Turn on Apple sign-in there (task 12), or expect the Apple button to show "isn't switched on".
- [ ] Load real content (task 9). Production refuses placeholder entries.
- [ ] Make the moderator and approve hosts again (tasks 8 and 15) in `nextora-prod`.
- [ ] Tell users that accounts, chats and posts do not move across: everyone signs up again.

Then merge that one-line change. iOS and Android builds are not affected by this setting.

## Deferred (not in the demo)

| Item | Reason |
|---|---|
| Google sign-in on native | Web works now; native needs a development build (Expo Go sends people to the web app) |
| Email-link sign-in | Needs deep links / a link domain on native |
| Sign in with Apple on native | Web is built (needs task 12); native needs a development build |
| FCM push notifications | Needs a development build and APNs setup |
| App Check | Needs native attestation providers / dev build |
| EAS builds | Not needed for an Expo Go demo |
| Store listing | Needs paid developer accounts and builds |
| Legal docs (privacy policy, terms) | Need a qualified person to write and approve them |
| Blaze plan | Pay-as-you-go; V7 stays on free Spark (no Cloud Functions, no Storage) |
