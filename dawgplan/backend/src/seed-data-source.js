import seedData from "../seed-professors.json" with { type: "json" };

import { displayName, normalizeName } from "./name-normalizer.js";

const professorsByName = new Map();

for (const professor of seedData.professors) {
  if (typeof professor.name !== "string" || typeof professor.department !== "string") {
    throw new Error("Every seed professor must have a name and department");
  }
  const key = normalizeName(professor.name);
  const matches = professorsByName.get(key) ?? [];
  matches.push(professor);
  professorsByName.set(key, matches);
}

export function findByNormalizedName(normalizedName, requestedName = normalizedName) {
  const matches = professorsByName.get(normalizeName(normalizedName));
  const name = displayName(requestedName);
  if (!matches?.length) {
    return notFound(name);
  }
  if (matches.length > 1) {
    return ambiguous(name);
  }

  const professor = matches[0];
  return {
    name,
    found: true,
    ambiguous: false,
    rating: professor.rating ?? null,
    ratingCount: professor.ratingCount ?? 0,
    department: professor.department,
    profileUrl: professor.profileUrl ?? null,
  };
}

function notFound(name) {
  return {
    name,
    found: false,
    ambiguous: false,
    rating: null,
    ratingCount: 0,
    department: null,
    profileUrl: null,
  };
}

function ambiguous(name) {
  return {
    ...notFound(name),
    ambiguous: true,
  };
}
