export const MAX_COMMENT_LENGTH = 2000;
export const REPORT_REASONS = new Set([
  "abusive",
  "hateful",
  "personal_information",
  "misleading",
  "other",
]);

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]*){10,}/;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/i;
const CONTROL_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function validateReviewSubmission(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "invalid_request" };
  }
  if (
    typeof body.professorId !== "string"
    || !/^[A-Za-z0-9._:-]{1,128}$/.test(body.professorId)
  ) {
    return { error: "invalid_professor_id" };
  }
  if (!isIntegerInRange(body.teachingRating, 1, 5)
    || !isIntegerInRange(body.gradingRating, 1, 5)
    || !isIntegerInRange(body.difficultyRating, 1, 5)
    || !isIntegerInRange(body.hoursPerWeek, 0, 20)) {
    return { error: "invalid_ratings" };
  }
  if (body.firsthandAttestation !== true) {
    return { error: "firsthand_attestation_required" };
  }
  if (body.comment !== undefined && typeof body.comment !== "string") {
    return { error: "invalid_comment" };
  }

  const comment = (body.comment ?? "").trim();
  if (comment.length > MAX_COMMENT_LENGTH || CONTROL_PATTERN.test(comment)) {
    return { error: "invalid_comment" };
  }
  if (EMAIL_PATTERN.test(comment) || PHONE_PATTERN.test(comment) || URL_PATTERN.test(comment)) {
    return { error: "personal_information_or_links_not_allowed" };
  }

  return {
    value: {
      professorId: body.professorId,
      teachingRating: body.teachingRating,
      gradingRating: body.gradingRating,
      difficultyRating: body.difficultyRating,
      hoursPerWeek: body.hoursPerWeek,
      comment,
    },
  };
}

export function validateReport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "invalid_request" };
  }
  if (!REPORT_REASONS.has(body.reason)) {
    return { error: "invalid_report_reason" };
  }
  return { value: { reason: body.reason } };
}

function isIntegerInRange(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}
