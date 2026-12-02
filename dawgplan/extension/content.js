(() => {
  const INSTRUCTOR_SELECTOR = [
    '[class*="instructor" i]',
    '[id*="instructor" i]',
    '[data-testid*="instructor" i]',
    '[data-label*="instructor" i]',
    '[aria-label*="instructor" i]',
  ].join(",");
  const INLINE_LABEL_SELECTOR = "td, th, dd, dt, label, span, div, p, li";
  const LABEL_PREFIX = /^\s*instructor(?:s|\(s\))?(?=\s|:|$)\s*(?::\s*|\s+)?/i;
  const TITLE_PREFIX = /^(?:prof(?:essor)?|dr)\.?\s+/i;

  function displayName(value) {
    let name = value.trim().replace(/\s+/g, " ");
    const commaName = name.match(/^([^,]+),\s*(.+)$/);
    if (commaName) {
      name = `${commaName[2]} ${commaName[1]}`;
    }
    return name.replace(TITLE_PREFIX, "").replace(/\s+/g, " ").trim();
  }

  function nameKey(value) {
    return displayName(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function isPersonName(value) {
    const name = displayName(value);
    const words = name.split(/\s+/);
    return name.length > 1
      && name.length <= 100
      && words.length >= 2
      && words.every((word) => /^[\p{L}][\p{L}.'’-]*$/u.test(word));
  }

  function extractNames(text, explicitInstructorElement) {
    let value = text.trim();
    const hasLabel = LABEL_PREFIX.test(value);
    if (!hasLabel && !explicitInstructorElement) {
      return [];
    }
    value = value.replace(LABEL_PREFIX, "");
    return value
      .split(/\s*(?:;|\||\n|\band\b)\s*/i)
      .map(displayName)
      .filter(isPersonName);
  }

  function addCandidate(candidates, element, text, explicit) {
    if (!(element instanceof HTMLElement) || element.closest(".dp-wrap")) {
      return;
    }
    const names = extractNames(text, explicit);
    if (!names.length) {
      return;
    }
    const existing = candidates.get(element) || new Set();
    names.forEach((name) => existing.add(name));
    candidates.set(element, existing);
  }

  function collectCandidates() {
    const candidates = new Map();
    document.querySelectorAll(INSTRUCTOR_SELECTOR).forEach((element) => {
      const text = element.getAttribute("aria-label")
        || element.getAttribute("data-label")
        || element.textContent
        || "";
      addCandidate(candidates, element, text, true);
    });

    document.querySelectorAll(INLINE_LABEL_SELECTOR).forEach((element) => {
      const text = (element.textContent || "").trim();
      if (!LABEL_PREFIX.test(text)) {
        return;
      }

      const inlineNames = extractNames(text, false);
      if (inlineNames.length) {
        addCandidate(candidates, element, text, false);
        return;
      }

      const valueElement = element.nextElementSibling;
      if (valueElement) {
        addCandidate(candidates, valueElement, valueElement.textContent || "", true);
      }
    });
    return candidates;
  }

  function makeResultCard(result) {
    const wrapper = document.createElement("span");
    wrapper.className = "dp-wrap";

    const badge = document.createElement("span");
    badge.className = "dp-badge";
    badge.tabIndex = 0;
    badge.setAttribute("aria-label", result.ambiguous
      ? result.demo === false ? "DawgPlan: ambiguous curated records" : "DawgPlan: ambiguous sample records"
      : result.found
        ? result.demo === false ? "DawgPlan: curated instructor" : "DawgPlan: sample record"
        : "DawgPlan: no sample match");
    badge.textContent = result.ambiguous ? "DawgPlan · ambiguous"
      : result.found
        ? result.demo === false ? "DawgPlan · instructor" : "DawgPlan · sample"
        : "DawgPlan · no match";

    const card = document.createElement("span");
    card.className = "dp-card";
    if (result.ambiguous) {
      card.textContent = result.demo === false
        ? "Multiple curated records match this name. No instructor was selected."
        : "Multiple demo records match this name. No record was selected.";
    } else if (result.found) {
      const department = result.department ? ` · ${result.department}` : "";
      card.textContent = result.demo === false
        ? `Curated instructor directory match${department}.`
        : `Sample directory match${department}. No rating data is available.`;
    } else {
      card.textContent = "No match in the DawgPlan demo directory.";
    }

    if (result.professorId && result.demo !== true) {
      const reviewButton = document.createElement("button");
      reviewButton.className = "dp-review-button";
      reviewButton.type = "button";
      reviewButton.textContent = "Reviews";
      reviewButton.setAttribute("aria-label", `View or submit reviews for ${result.name}`);
      reviewButton.addEventListener("click", () => {
        chrome.runtime.sendMessage({
          type: "dp:open-review",
          professorId: result.professorId,
        }).catch(() => {});
      });
      card.append(document.createElement("br"), reviewButton);
    }

    wrapper.append(badge, card);
    return wrapper;
  }

  function renderResults(candidates, results) {
    const resultsByKey = new Map(results.map((result) => [nameKey(result.name), result]));
    candidates.forEach((names, element) => {
      element.dataset.dpDone = "true";
      names.forEach((name) => {
        const result = resultsByKey.get(nameKey(name));
        if (!result) {
          return;
        }
        element.insertAdjacentElement("afterend", makeResultCard(result));
      });
    });
  }

  async function lookupBatch(names) {
    try {
      return await chrome.runtime.sendMessage({ type: "dp:lookup", names });
    } catch {
      return null;
    }
  }

  async function processPage() {
    const candidates = new Map(
      [...collectCandidates()].filter(([element]) => !element.dataset.dpDone),
    );
    if (!candidates.size) {
      return;
    }
    candidates.forEach((_names, element) => {
      element.dataset.dpDone = "pending";
    });

    const namesByKey = new Map();
    candidates.forEach((names) => names.forEach((name) => {
      const key = nameKey(name);
      if (!namesByKey.has(key)) {
        namesByKey.set(key, name);
      }
    }));
    const names = [...namesByKey.values()];
    const results = [];
    let completed = false;
    try {
      for (let index = 0; index < names.length; index += 50) {
        const response = await lookupBatch(names.slice(index, index + 50));
        if (!response || !response.ok || !Array.isArray(response.results)) {
          return;
        }
        results.push(...response.results);
      }
      renderResults(candidates, results);
      completed = true;
    } finally {
      if (!completed) {
        candidates.forEach((_names, element) => {
          if (element.dataset.dpDone === "pending") {
            delete element.dataset.dpDone;
          }
        });
      }
    }
  }

  let debounceTimer;
  const observer = new MutationObserver((mutations) => {
    if (mutations.every((mutation) => mutation.target instanceof Element
      && mutation.target.closest(".dp-wrap"))) {
      return;
    }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      processPage().catch(() => {});
    }, 180);
  });

  processPage().catch(() => {});
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
