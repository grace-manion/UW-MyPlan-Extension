# DawgPlan

DawgPlan is a Chrome Manifest V3 extension and Spring Boot API prototype for looking up instructor records while browsing UW MyPlan. Its bundled directory is the only data source today: the records are fictional demo entries, not real professor identities, ratings, or reviews. The extension clearly labels them as samples; no Rate My Professors or AI integration is included.

## Run from a clean clone

Requirements: Java 21, Chrome, and (optionally) Docker for Redis.

1. Start Redis if you want to exercise the cache:

   ```sh
   docker run --rm --name dawgplan-redis -p 6379:6379 redis:7-alpine
   ```

2. Start the API in a second terminal:

   ```sh
   cd dawgplan/backend
   ./mvnw spring-boot:run
   ```

   Redis is optional; the API serves seed data when Redis is unavailable. The default API URL is `http://localhost:8080`.

3. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dawgplan/extension`.

4. Visit `https://myplan.uw.edu/`. For a production extension build, set `CORS_ALLOWED_ORIGINS` to the exact `chrome-extension://<extension-id>` origin shown by Chrome. The local default also allows local development origins and Chrome extension origins.

Run backend tests with:

```sh
cd dawgplan/backend
./mvnw test
```

### API

`POST /api/professors/lookup`

```json
{"names":["Ada Example","Example, Ada"]}
```

Requests accept 1–50 non-blank names, each at most 100 characters. `results` preserve input order. Unknown names return `found: false`; duplicate normalized names are looked up once. When more than one seed record matches a normalized name, the result is marked `ambiguous: true` and no candidate is selected.

### Architecture

```text
UW MyPlan page
    └── content.js: finds instructor labels, batches names, renders dp-* UI
          └── background.js: validates and POSTs one batch to the API (4 s timeout)
                └── Spring Boot API: normalize → Redis cache → seed-only source
```

Only the extension service worker makes network requests. Cache reads/writes fail open: a Redis outage falls back to the seed source. Successful matches are cached for seven days and misses for one hour.

### Demo

**Demo video:** _Placeholder — add a recording after the prototype is deployed._

**Example results (placeholders):**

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
- The default API endpoint is local. A hosted deployment requires an explicit endpoint/host-permission change and matching CORS configuration.
- Redis is optional for local operation; without it, lookups are not cached.

See [PRIVACY.md](PRIVACY.md) for the prototype's privacy behavior.