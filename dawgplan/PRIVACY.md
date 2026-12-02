# DawgPlan privacy policy

DawgPlan is a prototype. When enabled on `myplan.uw.edu`, its content script reads text from instructor-labeled page elements and sends batches of instructor names to the configured DawgPlan Worker API. The extension does not read or transmit course schedules, student identifiers, or other page content.

The API looks up names against its bundled fictional demonstration dataset. It does not currently contact Rate My Professors, an AI service, or another third-party data provider. If configured, Cloudflare KV may cache lookup results for up to seven days for matches and one hour for misses. Cache data is not user-account data. The prototype has no accounts, analytics, or telemetry.

Use the extension only with an API endpoint and data source you trust. A deployed version must update this policy to describe its actual hosting, retention, and data providers.
