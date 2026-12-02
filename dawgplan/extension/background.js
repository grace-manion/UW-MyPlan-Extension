const WORKER_ORIGIN = "http://localhost:8787";
const API_URL = `${WORKER_ORIGIN}/api/professors/lookup`;
const REQUEST_TIMEOUT_MS = 4000;

function isValidNameBatch(names) {
  return Array.isArray(names)
    && names.length >= 1
    && names.length <= 50
    && names.every((name) =>
      typeof name === "string" && name.trim().length > 0 && name.length <= 100
    );
}

async function lookupProfessors(names) {
  if (!isValidNameBatch(names)) {
    return { ok: false, error: "invalid_input" };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names }),
        signal: controller.signal,
      });
    } catch (error) {
      return {
        ok: false,
        error: error && error.name === "AbortError" ? "timeout" : "network",
      };
    }

    if (!response.ok) {
      return { ok: false, error: "bad_response" };
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      return {
        ok: false,
        error: error && error.name === "AbortError" ? "timeout" : "bad_response",
      };
    }

    if (
      !payload
      || !Array.isArray(payload.results)
      || payload.results.length !== names.length
      || payload.results.some((item) =>
        !item
        || typeof item.name !== "string"
        || typeof item.found !== "boolean"
        || typeof item.ambiguous !== "boolean"
      )
    ) {
      return { ok: false, error: "bad_response" };
    }

    return { ok: true, results: payload.results };
  } finally {
    clearTimeout(timeoutId);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) {
    return false;
  }

  if (message.type === "dp:open-review") {
    if (typeof message.professorId !== "string"
      || !/^[A-Za-z0-9._:-]{1,128}$/.test(message.professorId)) {
      return false;
    }
    chrome.tabs.create({
      url: `${WORKER_ORIGIN}/review.html?professorId=${encodeURIComponent(message.professorId)}`,
    }).catch(() => {});
    return false;
  }
  if (message.type !== "dp:lookup") {
    return false;
  }

  lookupProfessors(message.names)
    .then(sendResponse)
    .catch(() => sendResponse({ ok: false, error: "network" }));
  return true;
});
