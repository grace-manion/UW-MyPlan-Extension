const TITLE_PREFIX = /^(?:prof(?:essor)?|dr)\.?\s+/i;

export function displayName(value) {
  if (typeof value !== "string") {
    throw new TypeError("Name must be a string");
  }

  let name = value.trim().replace(/\s+/gu, " ");
  const firstComma = name.indexOf(",");
  if (firstComma >= 0 && firstComma === name.lastIndexOf(",")) {
    const lastName = name.slice(0, firstComma).trim();
    const firstName = name.slice(firstComma + 1).trim();
    if (lastName && firstName) {
      name = `${firstName} ${lastName}`;
    }
  }
  return name.replace(TITLE_PREFIX, "").replace(/\s+/gu, " ").trim();
}

export function normalizeName(value) {
  return displayName(value)
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}
