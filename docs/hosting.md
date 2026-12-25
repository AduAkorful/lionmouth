# Hosting Lionmouth

The app is on Vercel, the backend on Render, and its database at Turso. All three have a free plan that is enough for this.

```text
browser ──> lionmouth.vercel.app            the app's files, and nothing else
        ──> lionmouth-api.onrender.com      the backend: apps/api
                └──> Turso                  its database
```

On your own computer none of this is needed. `pnpm start` serves the app and the API together, and keeps the database in a file.

## The first time

Sign in to the three command-line tools with `vercel login`, `render login` and `turso auth login`. What gets hosted is what is on GitHub, so push first.

1. Make the database and the backend:

   ```bash
   ./scripts/host-api.sh
   ```

2. Build the app and put it online:

   ```bash
   vercel deploy --prod
   ```

3. Let an uptime monitor open `https://lionmouth-api.onrender.com/api/health` every five minutes. Render's free servers stop after a quarter of an hour without visitors. A stopped server opens no answers and sends no reminders until someone visits, and then takes up to a minute to start.

After that, a push to `main` updates both. Render only builds the backend again if something it uses has changed.

To host a copy of your own, change the backend's address in `vercel.json`, and the names in `scripts/host-api.sh`. A test fails if `vercel.json` contradicts itself, or allows a page anything else than our own server does.

## Settings

The backend's settings are explained in [`apps/api/src/config.ts`](../apps/api/src/config.ts). These matter when it is hosted. The script sets the first three.

| Setting | What it is for |
|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Where the database is kept. Render's free servers have a disk that is wiped at every restart |
| `VISITOR_HEADER` | `CF-Connecting-IP` on Render. Without it all visitors seem to be one, and share one limit |
| `WALLETCONNECT_PROJECT_ID` | Lets signers use a wallet on their phone |
| `CONTACT` | Lets iPhones, iPads and Safari get reminders |

## What the free plans mean

- **Render:** all free servers of one account share 750 hours a month, and one that never sleeps uses up to 744. If others are kept awake too, all of them stop until the next month. A server has a tenth of a processor, so it takes about 25 seconds to start, and opening the answers to a request takes up to ten.
- **A new version:** for a few seconds two servers run. The new one takes over the database, and the old one refuses changes and asks people to try again. Games of the thief demo end.
- **Turso:** 10 million rows written a month. A server with nothing to do writes about 1.3 million.
