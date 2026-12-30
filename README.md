# inSync

Listen to music with your bestie.

Different places. Same song.

## [♪ Open inSync](https://sinyibong3-code.github.io/insync/)

**Live app · No installation required**

Create a room, share its invite link with a friend, and add an embeddable YouTube or YouTube Music video to listen together.

A mobile-first two-person music listening room. Create a room, share its invite code, and listen together with YouTube's official embedded player. A shared queue, play/pause/seek/skip, and chat synchronize through a Cloudflare Worker and D1 database.

## GitHub Pages frontend

The public frontend is available at `index.html` (and `docs/index.html` for the optional `/docs` publishing source). The GitHub Pages site uses the `main` branch. Open **https://sinyibong3-code.github.io/insync/**. The [original hosted app](https://insync-listening-room.frizzypage65.chatgpt.site/) remains available as a fallback.

GitHub Pages serves the frontend only. It connects to the existing inSync room API at the original hosting URL so that room membership, playback and chat remain synchronized across both addresses. If you fork this project and use your own deployment, change the API URL in `index.html` and `docs/index.html` and the allowed Pages origin in `worker/index.js`.

## Run your own instance

Requires Node.js 24+, npm, and a Cloudflare account for hosting.

1. Clone this repository and install the development dependency.

   ```sh
   git clone https://github.com/sinyibong3-code/insync.git
   cd insync
   npm install
   ```

2. Sign in to Cloudflare and create a D1 database.

   ```sh
   npx wrangler login
   npx wrangler d1 create insync
   ```

3. Copy `wrangler.example.jsonc` to `wrangler.jsonc` and replace the database ID placeholder with the ID printed by Wrangler. Keep the binding name `DB`.
4. Initialize the local database and run the app.

   ```sh
   npx wrangler d1 execute insync --local --file=drizzle/0000_rooms.sql
   npm run dev
   ```

   Open the local URL printed by Wrangler. To test the two-person room, use two independent browser sessions.

5. To host the app remotely for friends, initialize the remote database once and deploy.

   ```sh
   npx wrangler d1 execute insync --remote --file=drizzle/0000_rooms.sql
   npm run deploy
   ```

   Share the resulting Worker URL. Review your Cloudflare account's usage limits and access settings before opening your deployment to the public.

   See [Cloudflare's D1 setup guide](https://developers.cloudflare.com/d1/get-started/).

## How to listen together

- Enter your name and create a room. Send the invite URL or room code to the second listener.
- Add an embeddable YouTube video URL (including compatible YouTube Music video links).
- Each listener may need to enable playback manually. Use the shared room controls for synchronization.
- Add tracks to the queue or send room messages.

## Tests

```sh
npm test
```

The test checks room creation, joining, capacity, token access, queue changes, playback state, chat, skipping, leaving, and client-side JavaScript syntax using an in-memory SQLite adapter. It does not simulate actual YouTube playback or verify audio synchronization across separate devices.

## Limitations and privacy

- Uses YouTube's visible embedded player; it does not connect to or control the native YouTube Music app, download audio, or unlock Premium features.
- Playback is approximately synchronized using server timestamps and polling. Ads, buffering, autoplay restrictions, and video availability can cause differences.
- Rooms hold two active listeners and expire after 24 hours of inactivity. Room codes are access credentials; share them only with intended listeners.
- Chat is access-controlled but not end-to-end encrypted. This is a prototype, not a hardened public service. Add abuse prevention, rate limiting, periodic expired-data cleanup, and monitoring before large-scale deployment.
- GitHub Pages alone cannot host the server and database; deploy the Worker using the steps above.
