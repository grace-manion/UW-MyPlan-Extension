# DawgPlan privacy policy

DawgPlan is a prototype. Do not enable public review collection until its Cloudflare services and human moderation process are configured.

## Information processed

When enabled on `myplan.uw.edu`, the extension reads instructor-labeled text and sends instructor names to the configured DawgPlan Worker for lookup. It does not read or transmit course schedules, student identifiers, or unrelated page content. The bundled lookup seed entries are fictional demo records and are not eligible for reviews.

For a curated instructor with a stable D1 ID, a review submission may include integer teaching, grading, and difficulty ratings (1–5), estimated workload hours per week (0–20), and an optional course-related comment (up to 2,000 characters). The Worker also stores a random review ID, moderation status, flag state, timestamps, and bounded moderator notes. There are no reviewer accounts and the service does not collect reviewer names or email addresses. Common email-address, phone-number, and URL patterns in comments are rejected.

Reports contain the review ID, a fixed reason category, and status/timestamps. The reporter's identity is not stored. A report immediately hides the review while it is queued for moderation; the review is retained, not deleted.

## Screening, hosting, and AI

Cloudflare Turnstile tokens are sent to Cloudflare Siteverify to validate review submissions and reports. Tokens are not stored. Cloudflare rate limiting uses a one-way digest of the request IP as a short-lived limiter key; DawgPlan does not write raw IP addresses or the digest to its database, cache, or application logs. Cloudflare processes network requests under its own policies.

Written comments are sent to Cloudflare Workers AI for a content-safety check before storage. Unsafe comments are rejected, and an unavailable or inconclusive screening result fails closed. Accepted reviews remain private until approved by a human moderator. Automated screening can make mistakes and does not replace human review.

AI summaries, when available, are generated only from at least three published, unflagged reviews. Review text is sent to Cloudflare Workers AI for summary generation and output screening. The summary includes the eligible review count and date range, is labeled AI-generated, and is cached in Cloudflare KV for up to 24 hours. Review text and prompts are not written to application logs. Cloudflare hosts the Worker, D1 database, KV cache, Turnstile, and Workers AI; configure and review the applicable Cloudflare service terms before launch.

## Retention and controls

D1 contains curated instructor records, submitted reviews, moderation metadata, and report categories. This prototype does not automatically expire D1 records. Records must be removed or changed by an authorized administrator; there is no user account or automated deletion workflow. Cached AI summaries expire after 24 hours and are versioned so moderation changes cannot serve a stale summary.

Only published and unflagged reviews appear publicly. Pending, hidden, rejected, and flagged reviews are excluded from public listings, aggregates, and AI summaries. Moderation endpoints are protected by a server-side Worker secret that is never included in the extension.

Use the extension only with a Worker endpoint and review data source you trust. Update this policy if hosting, data collection, retention, or providers change.
