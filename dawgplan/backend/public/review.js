const params = new URLSearchParams(location.search);
const professorId = params.get("professorId") || "";
const professorName = document.querySelector("#professor-name");
const department = document.querySelector("#professor-department");
const aggregate = document.querySelector("#aggregate");
const reviewsContainer = document.querySelector("#reviews");
const summaryContainer = document.querySelector("#summary");
const form = document.querySelector("#review-form");
const submitButton = document.querySelector("#submit-button");
const formStatus = document.querySelector("#form-status");

const REASONS = [
  ["abusive", "Abusive language or harassment"],
  ["hateful", "Hateful language"],
  ["personal_information", "Personal information"],
  ["misleading", "Misleading or unsupported claim"],
  ["other", "Other concern"],
];
let siteKey = null;
let turnstileWidget;
let pendingChallenge;

function showStatus(target, text, isError = false) {
  target.textContent = text;
  target.dataset.state = isError ? "error" : "success";
}

function safeId(value) {
  return /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

async function loadProfessor() {
  if (!safeId(professorId)) {
    throw new Error("This review page needs a valid instructor ID from DawgPlan.");
  }
  const response = await fetch(`/api/professors/${encodeURIComponent(professorId)}`);
  const profile = await response.json();
  if (!response.ok) {
    throw new Error(profile.error === "professor_not_found"
      ? "This instructor is not in the curated review directory."
      : "Instructor information is temporarily unavailable.");
  }
  professorName.textContent = profile.name;
  department.textContent = profile.department || "";
}

async function loadReviews() {
  const [reviewsResponse, summaryResponse] = await Promise.all([
    fetch(`/api/professors/${encodeURIComponent(professorId)}/reviews`),
    fetch(`/api/professors/${encodeURIComponent(professorId)}/summary`),
  ]);
  const reviewPayload = await reviewsResponse.json();
  if (!reviewsResponse.ok) {
    throw new Error("Approved reviews are temporarily unavailable.");
  }
  renderAggregate(reviewPayload);
  renderReviews(reviewPayload.reviews || []);
  const summaryPayload = await summaryResponse.json();
  if (summaryResponse.ok) {
    renderSummary(summaryPayload);
  } else {
    summaryContainer.hidden = false;
    summaryContainer.textContent = "The AI-generated summary is temporarily unavailable.";
  }
}

function renderAggregate(payload) {
  if (payload.averages) {
    const ratings = payload.averages;
    aggregate.textContent = `${payload.reviewCount} approved reviews · Teaching ${ratings.teaching}/5 · `
      + `Grading ${ratings.grading}/5 · Difficulty ${ratings.difficulty}/5 · `
      + `${ratings.hoursPerWeek} estimated hours/week`;
  } else {
    aggregate.textContent = `${payload.reviewCount} approved reviews. Aggregate ratings appear after 3 reviews.`;
  }
}

function renderSummary(payload) {
  summaryContainer.replaceChildren();
  if (!payload.available) {
    summaryContainer.hidden = false;
    summaryContainer.textContent = payload.message || "Not enough approved reviews.";
    return;
  }
  const label = document.createElement("p");
  label.className = "summary-label";
  label.textContent = `AI-generated summary · latest ${payload.reviewsAnalyzed} of `
    + `${payload.reviewCount} approved reviews · `
    + `${formatDate(payload.dateRange.from)}–${formatDate(payload.dateRange.to)}`;
  const text = document.createElement("p");
  text.textContent = payload.summary;
  summaryContainer.append(label, text);
  summaryContainer.hidden = false;
}

function renderReviews(reviews) {
  reviewsContainer.replaceChildren();
  if (!reviews.length) {
    const message = document.createElement("p");
    message.className = "muted";
    message.textContent = "No approved reviews yet.";
    reviewsContainer.append(message);
    return;
  }
  for (const review of reviews) {
    const card = document.createElement("article");
    card.className = "review-card";
    const date = document.createElement("p");
    date.className = "muted";
    date.textContent = formatDate(review.created_at);
    const ratings = document.createElement("div");
    ratings.className = "review-ratings";
    ratings.textContent = `Teaching ${review.teaching_rating}/5 · Grading ${review.grading_rating}/5 · `
      + `Difficulty ${review.difficulty_rating}/5 · ${review.hours_per_week} estimated hours/week`;
    card.append(date, ratings);
    if (review.comment) {
      const comment = document.createElement("p");
      comment.className = "review-comment";
      comment.textContent = review.comment;
      card.append(comment);
    }
    card.append(makeReportControl(review.id));
    reviewsContainer.append(card);
  }
}

function makeReportControl(reviewId) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Report this review";
  const controls = document.createElement("div");
  controls.className = "report-controls";
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Reason for reporting");
  for (const [value, label] of REASONS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Send report";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const turnstileToken = await requestTurnstileToken();
      const response = await fetch(`/api/reviews/${encodeURIComponent(reviewId)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: select.value, turnstileToken }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error === "turnstile_failed"
          ? "The security check did not pass. Please try again."
          : "The report could not be sent. Please try again later.");
      }
      showStatus(status, "Reported. The review is hidden while it is checked.");
      button.textContent = "Reported";
      details.closest(".review-card")?.remove();
      try {
        await loadReviews();
      } catch {
        showStatus(formStatus, "Report sent. Refresh the page to update the approved review list.", true);
      }
    } catch (error) {
      showStatus(status, error.message || "The report could not be sent.", true);
    } finally {
      button.disabled = false;
      resetTurnstile();
    }
  });
  controls.append(select, button, status);
  details.append(summary, controls);
  return details;
}

async function setupTurnstile() {
  const response = await fetch("/api/review-config");
  const config = await response.json();
  siteKey = config.turnstileSiteKey;
  if (!siteKey) {
    showStatus(formStatus, "Review submissions are unavailable: the security check is not configured.", true);
    return;
  }

  await loadTurnstileScript();
  turnstileWidget = window.turnstile.render("#turnstile-container", {
    sitekey: siteKey,
    size: "invisible",
    callback(token) {
      pendingChallenge?.resolve(token);
      pendingChallenge = null;
    },
    "error-callback"() {
      pendingChallenge?.reject(new Error("Security check unavailable. Please try again later."));
      pendingChallenge = null;
    },
    "expired-callback"() {
      pendingChallenge?.reject(new Error("Security check expired. Please try again."));
      pendingChallenge = null;
    },
  });
  submitButton.disabled = false;
}

function loadTurnstileScript() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error("Security check could not be loaded."));
    document.head.append(script);
  });
}

function requestTurnstileToken() {
  return new Promise((resolve, reject) => {
    if (!window.turnstile || turnstileWidget === undefined) {
      reject(new Error("Security check is unavailable."));
      return;
    }
    const timeout = setTimeout(() => {
      pendingChallenge = null;
      reject(new Error("Security check timed out. Please try again."));
    }, 12000);
    pendingChallenge = {
      resolve(token) {
        clearTimeout(timeout);
        resolve(token);
      },
      reject(error) {
        clearTimeout(timeout);
        reject(error);
      },
    };
    window.turnstile.execute(turnstileWidget);
  });
}

function resetTurnstile() {
  if (window.turnstile && turnstileWidget !== undefined) {
    window.turnstile.reset(turnstileWidget);
  }
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "unknown date" : date.toLocaleDateString();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) {
    return;
  }
  submitButton.disabled = true;
  showStatus(formStatus, "Submitting for review…");
  try {
    const turnstileToken = await requestTurnstileToken();
    const formData = new FormData(form);
    const response = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        professorId,
        teachingRating: Number(formData.get("teachingRating")),
        gradingRating: Number(formData.get("gradingRating")),
        difficultyRating: Number(formData.get("difficultyRating")),
        hoursPerWeek: Number(formData.get("hoursPerWeek")),
        comment: formData.get("comment"),
        firsthandAttestation: formData.get("firsthandAttestation") === "on",
        turnstileToken,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      const message = result.error === "comment_not_allowed"
        ? "That comment cannot be accepted. Remove abusive, hateful, private, or unsupported material."
        : result.error === "personal_information_or_links_not_allowed"
          ? "Remove personal contact information and links from the comment."
        : result.error === "content_moderation_unavailable"
          ? "Automated language screening is unavailable. The review was not saved; try later."
            : ["turnstile_failed", "turnstile_unavailable"].includes(result.error)
              ? "The security check failed or is unavailable. Please try again later."
              : result.error === "rate_limited"
                ? "Please wait before submitting again."
                : result.error === "rate_limiting_unavailable"
                  ? "Spam protection is unavailable. The review was not saved; try later."
                  : "The review could not be submitted. Please check the form and try again.";
      throw new Error(message);
    }
    form.reset();
    showStatus(formStatus, "Submitted. Your review is private until a moderator approves it.");
  } catch (error) {
    showStatus(formStatus, error.message || "The review could not be submitted.", true);
  } finally {
    resetTurnstile();
    submitButton.disabled = false;
  }
});

async function initialize() {
  try {
    await loadProfessor();
    await Promise.all([loadReviews(), setupTurnstile()]);
  } catch (error) {
    showStatus(formStatus, error.message || "DawgPlan is temporarily unavailable.", true);
    submitButton.disabled = true;
  }
}

initialize();
