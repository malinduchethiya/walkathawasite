# Security Summary

- **Files audited**: 37 project files (frontend components, routing/SEO utilities, Express server, Firestore rules, configuration, ad/verification residue, and test suites).
- **Issues identified & resolved**:

| Severity | Finding | Resolution |
| :--- | :--- | :--- |
| **Critical** | Injected ExoClick popunder/tracking script (`a.pemsrv.com`, `s.pemsrv.com`, `popMagic`) and ad-network domain verification files in `index.html`, root, and `public/`. | Removed `<script>` / `<meta name="6a97888e-site-verification">` tags from `index.html` and deleted the 4 ad verification HTML files (`4cbd1d3674...html`, `b0ff635734...html`). |
| **Critical** | Passwordless local admin bypass (`Continue as Local Admin` / `signInLocally(ADMIN_EMAIL)`) and client-side email login in `AuthContext.tsx` and `AdminPanel.tsx` allowed unauthenticated impersonation of `merlinfiverr0@gmail.com`. | Replaced mock local auth with real Firebase Authentication Google Sign-In (`signInWithPopup` + `emailVerified` gate) synced with Firestore rules. |
| **High** | Mock/local storage repository (`localRepository.ts`), hardcoded starter dataset (`starterStories.ts`), unreachable views (`ProfileView.tsx`, `StoryEditor.tsx`, `saved`), and broken `firebase` imports prevented real backend execution. | Installed `firebase` SDK, wired `App.tsx`, `StoryReader.tsx`, and `AdminPanel.tsx` directly to `src/firebase/repository.ts`, and deleted all dead local-only modules and UI branches. |
| **Medium** | `server.ts` and `scripts/update-sitemap.ts` served stale dev-domain URLs (`ais-dev-...run.app`) and fake starter story IDs from static `public/sitemap.xml` instead of live Firestore data. | Added `src/utils/firestoreSitemap.ts` to query Firestore REST `runQuery` for published stories and active categories using canonical `https://www.walkathawa.site`, and regenerated `public/sitemap.xml` (721 URLs). |
| **Low** | Unused dependencies (`@google/genai`, `motion`), unused `GEMINI_API_KEY` env entry, unused 157 KB PNG asset, and inline `style` progress bar in `AdminPanel.tsx`. | Removed unused packages, env key, and image directory; replaced inline width styling with a Tailwind-styled native `<progress>` element; hardened Express headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `app.disable('x-powered-by')`). |

- **Safeguards verified**:
  - `firestore.rules` enforces default-deny catch-all, `email_verified == true` for writes and admin reads (`merlinfiverr0@gmail.com`), strict field allowlists (`hasOnly`), and `https://` / `/` image URL validation (`npx eslint firestore.rules` exited `0`).
  - Transitive dependency audit (`bun audit`) reported 0 direct runtime vulnerabilities in application code and 4 transitive advisories (`@grpc/grpc-js` under `firebase` Node gRPC transport; `cross-spawn` under `eslint` dev tooling).
  - All 26 unit tests (`npx --yes tsx --test src/utils/storyUtils.test.ts src/utils/seoFiles.test.ts firestore.rules.test.ts`), TypeScript lint (`tsc --noEmit`), and Vite production build (`npm run build`) pass with zero errors.
  - Headless Chromium inspection confirmed 691 live Firestore stories render cleanly on desktop and mobile with 0 console errors/warnings and zero third-party ad requests.

---

## PoC Verification

1. **Blocked Adware/Beacon Network Requests (`/`)**:
   - **Pre-fix vector**: Loading `/` triggered external connections to `a.pemsrv.com/popunder1000.js`, `s.pemsrv.com/venor.php`, and `s.pemsrv.com/v1/link.php` via injected inline script in `index.html`.
   - **Verification**: Inspected network requests in headless Chromium via `playwright-cli requests` after restart; only local app assets and `firestore.googleapis.com` RPC channels appeared (`0` external ad/tracker requests, `0` console errors).

2. **Blocked Admin Impersonation Bypass (`/admin`)**:
   - **Pre-fix vector**: Clicking `"Continue as Local Admin"` in `AdminPanel.tsx` invoked `signInLocally('merlinfiverr0@gmail.com')`, writing a synthetic admin session into `localStorage` without Firebase credential verification.
   - **Verification**: Audited `src/context/AuthContext.tsx` and rendered `http://localhost:3000/admin` in Chromium (`r1-admin.png`); the admin gate renders solely `"Sign in with Google"` backed by `signInWithPopup(auth, googleProvider)` and enforces `isAdminAccount(email, emailVerified)` plus server-side Firestore rule `isBootstrappedAdmin()` (`request.auth.token.email_verified == true && request.auth.token.email == 'merlinfiverr0@gmail.com'`).

3. **Verified Live Firestore Sitemap & Canonical SEO (`/sitemap.xml`, `/robots.txt`)**:
   - **Pre-fix vector**: `GET /sitemap.xml` returned static file entries pointing to `ais-dev-h5eoiqoa5gra46iybbx3ie-603157994353.asia-east1.run.app`.
   - **Verification**: Executed `npm run sitemap` (`721 total URLs: 1 homepage, 691 stories, 29 categories`) and queried `http://localhost:3000/robots.txt` and `http://localhost:3000/sitemap.xml` via `curl`; both returned `200 OK` with `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and canonical `https://www.walkathawa.site` URLs.
