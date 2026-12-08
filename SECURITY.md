# Security policy

NEXTORA handles accounts, profiles and messages for people who have just moved to the UAE, so we take reports seriously.

## Reporting a vulnerability
Please **do not open a public issue**. Use GitHub's private reporting instead: open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do with it.

We aim to reply within 7 days. Please give us a reasonable time to fix the problem before you share it publicly.

## In scope
- The app and web code in this repository, the Firestore security rules (`firestore.rules`) and the AI Worker (`worker/`).
- The live sites built from `main` (Vercel and GitHub Pages).

## Out of scope
- Third-party services themselves (Firebase, Cloudflare, Vercel, GitHub, Google Gemini). Report those to the provider.
- Findings that need a rooted device or physical access to a phone.

## How the project protects data
- All data access is enforced by Firestore security rules, covered by over 100 automated tests (`npm test`).
- No secrets live in this repository. The Gemini key exists only as a Cloudflare Worker secret. The Firebase web keys in `config/` are public by design.
- Contact details are shared only when both people agree; posts with phone numbers, emails or links are blocked.
