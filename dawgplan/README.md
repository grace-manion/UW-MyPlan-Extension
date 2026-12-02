# DawgPlan

DawgPlan is a Chrome Manifest V3 extension and Cloudflare Worker prototype for instructor lookups and student-submitted course reviews. **Review features are not ready for public launch** until a curated instructor registry, D1/KV, Turnstile, rate limits, Workers AI, and an active human moderation process are configured.

The bundled lookup seed data is fictional demo content. It is not a real instructor directory and is never reviewable. Reviews can only be submitted for instructors that an administrator has independently verified and entered into D1 with a stable ID.

## Repository layout

```text
dawgplan/
├── extension/     # Chrome Web Store package contents
└── backend/       # Cloudflare Worker, D1 migrations, and hosted review page
```

## Local development

Requirements: Node.js 20 or newer, npm, and Chrome.

```sh
cd dawgplan/backend
npm ci
npm test
npx wrangler deploy --dry-run
npm run dev
```

The Worker listens at `http://localhost:8787`. To load the extension locally, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dawgplan/extension`. The extension uses the local Worker URL. Lookup and fictional demo records work without D1; review features remain unavailable until their Cloudflare bindings and secrets are configured.

`npm run dev` uses `wrangler.local.toml`, which has no remote AI or database binding and can run without Cloudflare credentials. It is for the existing lookup and static-page smoke tests; review submission remains disabled. `npm run dev:cloud` uses `wrangler.toml` and requires Cloudflare authentication for Workers AI and any configured remote bindings.

## Configure review services

1. Create a Cloudflare D1 database and two KV namespaces. Add the returned IDs to the commented bindings in `backend/wrangler.toml`:

   ```sh
   cd dawgplan/backend
   npx wrangler login
   npx wrangler d1 create dawgplan-reviews
   npx wrangler kv namespace create DAWGPLAN_LOOKUP_CACHE
   npx wrangler kv namespace create DAWGPLAN_SUMMARY_CACHE
   ```

   Bind the D1 database as `DB`, the KV namespaces as `PROFESSOR_CACHE` and `SUMMARY_CACHE`, and set the matching D1 migration directory to `migrations`. Pick rate-limit namespace IDs that are unique in your Cloudflare account.

2. Apply the schema locally and remotely:

   ```sh
   npx wrangler d1 migrations apply dawgplan-reviews --local
   npx wrangler d1 migrations apply dawgplan-reviews --remote
   ```

   The migration creates an empty verified-professor registry. Only add an instructor after independently verifying the identity and name. The ID must be stable and unique; `normalized_name` must follow DawgPlan's normalization rules. Never populate this table from typed public submissions or the fictional seed JSON.

3. Configure a Turnstile widget for the review page. Set its public site key as `TURNSTILE_SITE_KEY` in Wrangler and save its secret server-side:

   ```sh
   npx wrangler secret put TURNSTILE_SECRET_KEY
   ```

   For local development, store test credentials in the ignored `backend/.dev.vars` file. Do not commit that file or real credentials.

4. Generate a long random admin token and store it as a Worker secret. It must be at least 32 bytes. It is used only by the protected moderation API; never put it in the extension, review page, or repository:

   ```sh
   openssl rand -hex 32
   npx wrangler secret put ADMIN_API_TOKEN
   ```

5. Configure the `AI` binding (Workers AI), the `REVIEW_RATE_LIMITER` and `REPORT_RATE_LIMITER` bindings, and both KV namespaces. Configure `CORS_ALLOWED_ORIGINS` with the exact deployed extension origin. The rate-limit bindings are approximate per Cloudflare location; they are not account authentication.

## Review workflow and safeguards

- The extension offers a review link only for a curated D1 instructor with a stable ID. A public request cannot create or select an instructor by name.
- Teaching, grading, and difficulty use integer ratings from 1–5. Workload is an integer estimate from 0–20 hours per week, not a rating. The browser form and Worker validate the same ranges.
- Comments are optional and limited to 2,000 characters. Email addresses, phone numbers, links, and control characters are rejected. Comments must be firsthand course feedback.
- Cloudflare Turnstile is verified server-side. Cloudflare edge rate limits are applied to submissions and reports using a one-way digest of the request IP; DawgPlan does not write IP addresses or digests to D1, KV, or logs.
- Written comments are checked with Cloudflare's Llama Guard model before storage. Clearly unsafe content is rejected; if the screening service is unavailable or returns an unclear result, the comment is not saved. This automated filter is not perfect, so **all new reviews remain private until a human moderator approves them**. Never treat model screening as a substitute for moderation.
- Public pages show only published, unflagged reviews. Aggregate ratings and AI summaries are withheld until at least three eligible reviews exist. Summaries use only approved, unflagged D1 reviews, include the count and date range, are safety-screened, labeled AI-generated, and cached in KV for up to 24 hours. Review text is not logged as part of AI prompts.
- Anyone can report a published review with a fixed reason category. A report immediately flags and hides it from public lists and summaries without deleting it. A moderator can approve, hide, restore, or reject reviews through the authenticated admin API.

## API

- `POST /api/professors/lookup` — preserved lookup API; returns the same-order results and only returns a `professorId` for a curated D1 record. Fictional demo results have `demo: true` and no review ID.
- `GET /api/professors/{id}` — curated instructor profile.
- `GET /api/professors/{id}/reviews?limit=20&offset=0` — paginated published/unflagged reviews and aggregates. Aggregate scores are `null` until there are at least three eligible reviews.
- `GET /api/professors/{id}/summary` — AI-generated summary or `Not enough approved reviews.`.
- `POST /api/reviews` — validated ratings, optional comment, firsthand attestation, and one-use Turnstile token. New reviews are pending.
- `POST /api/reviews/{reviewId}/report` — a fixed report reason and Turnstile token.
- `GET /api/admin/reviews?status=pending|flagged` and `POST /api/admin/reviews/{reviewId}/moderation` — require `Authorization: Bearer <ADMIN_API_TOKEN>`. Available actions: `approve`, `hide`, `restore`, and `reject`. The token is a Worker secret, not an extension credential.

Example submission body (use a real Turnstile token; this sample token cannot pass verification):

```json
{
  "professorId": "curated-stable-id",
  "teachingRating": 4,
  "gradingRating": 3,
  "difficultyRating": 2,
  "hoursPerWeek": 6,
  "comment": "The weekly examples helped me follow the material.",
  "firsthandAttestation": true,
  "turnstileToken": "one-use-token"
}
```

## Deploy and package

Cloudflare Workers Builds can deploy the backend from this repository with `dawgplan/backend` as the root directory. Configure all bindings, variables, and secrets first. Do not deploy until the database, Turnstile, abuse safeguards, and moderation operator are ready.

After deployment, change `WORKER_ORIGIN` in `extension/background.js` to the Worker origin and replace the local host permission in `extension/manifest.json` with that origin. Package the **contents** of `dawgplan/extension/` so `manifest.json` is at the ZIP root; the Worker is deployed separately and is not included in the Chrome Web Store ZIP.

## Limitations

- Fictional seed records are demos only and have no ratings, reviews, or real instructor identities.
- The curated D1 registry starts empty. No public registration, external rating-site scraping, or real instructor identity guessing is implemented.
- Review collection, AI screening/summaries, and admin moderation are a prototype and require live Cloudflare configuration and an operating human review process.
- The automated language filter may miss abuse or reject benign text. Reviews are never published automatically.
- No reviewer account or identity is collected. D1 reviews and report records have no automatic expiration in this prototype.

See [PRIVACY.md](PRIVACY.md) for collection, processing, and retention details.
