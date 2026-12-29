# Little Moments

A responsive photo, video, and message space. Express serves the app and API; MongoDB stores accounts and memory metadata; Cloudinary stores authenticated media.

## Deploy on Render

1. **Rotate any credentials that have been exposed.** Create a new Cloudinary API secret and change the MongoDB Atlas database user's password. Update the MongoDB connection string with the new password. Do not add credentials to source files or Git.
2. This repository is a single Express web service: it serves the frontend from `public/` and the API from the same origin. If the backend service already exists on Render, connect this repository to that service (or update its connected repository) and deploy it; do not create a separate Static Site. The root-level `index.html` is not served by the Express app.
3. In the Render service's **Environment** page, verify the variables listed in `.env.example` are configured. At minimum, the server requires `MONGODB_URI`, `SESSION_SECRET`, and the three Cloudinary variables. Admin login uses `ADMIN_EMAIL` and `ADMIN_PASSWORD`; Spotify features use the Spotify variables. Keep credentials in Render and do not commit them.
4. In the Spotify Developer Dashboard, add `https://lovebaby.onrender.com/auth/spotify/callback` to the app's Redirect URIs exactly as written. Set `SPOTIFY_CLIENT_ID` and a newly rotated `SPOTIFY_CLIENT_SECRET` in Render's Environment page. The secret is used only by the server-side catalog search and never sent to browser code. The account connection still uses Authorization Code with PKCE.
5. In MongoDB Atlas, allowlist the outbound IP ranges shown for your Render service. Use a dedicated database user with access only to this app's database.
6. Deploy and open the Render URL. Sign in and choose **Connect Spotify** to authorize your account.

### Manual Render setup

For a new deployment, create a **Web Service** connected to the repo. Set **Build Command** to `npm install --omit=dev`, **Start Command** to `npm start`, and **Health Check Path** to `/healthz`. Add the environment variables listed in `.env.example` in Render's Environment settings. This repository does not include a `package-lock.json`, so `npm ci` will fail. Do not make this a Static Site: the Express API is required for login, uploads, sharing and Spotify OAuth.

## How privacy works

- By default, every signed-in member can see each member's memories. New members must acknowledge this when registering. Existing accounts also use this default unless the admin changes access.
- The admin portal at `/Admin/login` can see every account and memory, suspend accounts, delete memories, and set each album to all members, selected members, or its owner only. Restricted albums lose their public view and contributor links.
- Admins can upload photos and videos into the shared Admin gallery and edit the animated story title, subtitle, personal message, and included memories. The story editor defaults to all eligible memories; choosing individual items saves a fixed selection. Save the story, then create or copy its revocable `/story/...` link. The same link reflects later edits. The page includes photo, video, and note filters, full-screen media viewing, downloads, and per-memory share links. Restricted or suspended albums cannot be included in a public story.
- Admins and members can search Spotify songs and attach a selection to story photos/videos; members can edit only songs on their own visible memories. The story editor also supports an optional story-wide song. Playback is user-started through Spotify embeds and is never autoplayed or synchronized with photos. The admin can choose any photo or video as the signed-in app background. Members see it only when their album permissions allow them to view that memory.
- Members can download photos/videos or notes and create a share link for an individual memory. Account sessions are persistent for 30 days and renew while the member uses the app; signing out or an admin suspension ends the session.
- The web app includes an installable mobile PWA shell. Offline caching is limited to app files; private API data and media responses are not cached by the service worker.
- Users can add notes, photos, and videos. Cloudinary stores authenticated media; the Express API checks member access before streaming it. Legacy records try supported Cloudinary delivery types so older uploads can load too.
- **Create share link** publishes an album to anyone with that URL. Anyone who has already viewed or saved media may keep their own copy.
- **Create upload link** makes a separate, revocable `/add/...` link. Anyone with it can view the album's photos/videos and add more; notes and account controls remain private. Contributors can download existing photos/videos and create read-only share links for individual memories. The admin can revoke these links by restricting the album.
- Uploads accept supported image/video files up to 100 MB, with an hourly rate limit. Do not upload media you do not have permission to share.

Local setup: copy `.env.example` to `.env`, replace every placeholder with your rotated credentials, then run `npm install` and `npm start`.

## Birthday Surprise

1. Sign in at `/Admin/login` and open **Birthday Surprise · 1 Jan 2027**.
2. Set the heading, letter and closing note. The default unlock time is 1 January 2027 at 12:00 AM IST. Enable the surprise and save.
3. Upload photos and videos, or import eligible shared memories. Edit captions and dates, reorder items, or replace and delete uploads. Imported memories remain subject to their original privacy settings.
4. Choose the default synthesized “Happy Birthday” melody, an HTTPS audio file URL, or upload audio. Set the volume and save. The default melody is transcribed from the 1915 public-domain [Golden Book of Favorite Songs](https://commons.wikimedia.org/wiki/File:Golden_Book_Of_Favorite_Songs.pdf).
5. Enable admin preview and save to test the countdown and reveal using the preview links. Preview requires an admin session. Share the public `/birthday` URL when ready.

The countdown uses the server clock and updates without a refresh. Browsers may require a tap to enable sound. The public page provides a sound button if autoplay is blocked. The optional passcode is checked on the server after unlock. Birthday uploads use the existing Cloudinary and MongoDB configuration.
