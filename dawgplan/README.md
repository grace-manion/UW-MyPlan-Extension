# DawgPlan

DawgPlan is a Chrome Manifest V3 extension and Cloudflare Worker prototype for looking up instructor records while browsing UW MyPlan. Its bundled directory is the only data source today: the records are fictional demo entries, not real professor identities, ratings, or reviews. The extension clearly labels them as samples; no Rate My Professors or AI integration is included.

## Repository layout

```text
dawgplan/
├── extension/     # Chrome Web Store package contents
└── backend/       # Cloudflare Worker API
```

## Local development

Requirements: Node.js 20 or newer, npm, and Chrome.

```sh
cd dawgplan/backend
npm install
npm test
npm run dev
```

The Worker listens at `http://localhost:8787`. To load the extension locally, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dawgplan/extension`. The extension is configured for the local Worker URL.

## Deploy the Worker

1. Create a KV namespace for lookup caching:

   ```sh
   cd dawgplan/backend
   npx wrangler login
   npx wrangler kv namespace create DAWGPLAN_CACHE
   ```

2. Copy the returned namespace ID into `wrangler.toml` under a `[[kv_namespaces]]` binding:

   ```toml
   [[kv_namespaces]]
   binding = "PROFESSOR_CACHE"
   id = "YOUR_KV_NAMESPACE_ID"
   ```

3. Configure `CORS_ALLOWED_ORIGINS` to include the exact Chrome extension origin (`chrome-extension://<extension-id>`), then deploy:

   ```sh
   npx wrangler deploy
   ```

   The deployed API URL is based on the Worker name and your Cloudflare account subdomain.

Cloudflare can deploy from GitHub using its Workers Builds integration. Select this repository, set the project root to `dawgplan/backend`, and use `npm ci && npm run deploy` as the deploy command. Configure required variables and bindings in `wrangler.toml` or the Cloudflare dashboard; do not commit credentials.

After deployment, replace the local API URL in `extension/background.js` with the Worker endpoint and replace the local host permission in `extension/manifest.json` with that exact Worker origin. Rebuild the extension ZIP with the contents of `dawgplan/extension/` at the archive root.

## API

`POST /api/professors/lookup`

```json
{"names":["Ada Example","Example, Ada"]}
```

Requests accept 1–50 non-blank names, each at most 100 characters. `results` preserve input order. Unknown names return `found: false`; duplicate normalized names are looked up once. When more than one seed record matches a normalized name, the result is marked `ambiguous: true` and no candidate is selected.

The optional `PROFESSOR_CACHE` KV binding caches successful matches for seven days and misses for one hour. Cache read/write errors fail open and use the bundled seed data. No external API or secret is required for the current prototype.

### Example results (placeholders)

| Lookup | Result |
| --- | --- |
| A name in the demo seed | Sample directory match; no rating data |
| An unknown name | No match |
| `Jordan Sample` | Ambiguous demo records; no match selected |

These are illustrative behaviors, not live instructor data.

### Limitations

- The seed dataset consists of fictional demo identities and departments. There are no ratings, reviews, or real instructor matches.
- No RMP or generative-AI data source is implemented. Add an external source only after its terms and data rights have been reviewed.
- Instructor detection relies on common page labels and may not recognize every MyPlan layout.
- The extension defaults to the local Worker URL. Configure a deployed endpoint and exact host permission before publishing.
- KV caching is optional during local development; provision the namespace before deploying if cache persistence is desired.

See [PRIVACY.md](PRIVACY.md) for the prototype's privacy behavior.
