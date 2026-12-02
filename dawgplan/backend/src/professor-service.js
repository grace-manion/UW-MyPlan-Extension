import { displayName, normalizeName } from "./name-normalizer.js";
import { findByNormalizedName } from "./seed-data-source.js";

export const FOUND_TTL_SECONDS = 7 * 24 * 60 * 60;
export const NOT_FOUND_TTL_SECONDS = 60 * 60;

const CACHE_PREFIX = "dawgplan:professor:";

export async function lookupProfessors(
  names,
  { cache, dataSource = findByNormalizedName, logger = console } = {},
) {
  const namesByKey = new Map();
  for (const name of names) {
    const display = displayName(name);
    if (!display) {
      throw new TypeError("Name must not be blank");
    }
    namesByKey.set(normalizeName(display), display);
  }

  const resultByKey = new Map();
  for (const [key, name] of namesByKey) {
    const cacheKey = `${CACHE_PREFIX}${key}`;
    let result = await readCached(cache, cacheKey, key, logger);
    if (result) {
      logger.info(`Professor lookup cache HIT for ${key}`);
    } else {
      logger.info(`Professor lookup cache MISS for ${key}`);
      result = { ...dataSource(key, name), name };
      await writeCached(
        cache,
        cacheKey,
        result,
        result.found ? FOUND_TTL_SECONDS : NOT_FOUND_TTL_SECONDS,
        key,
        logger,
      );
    }
    resultByKey.set(key, result);
  }

  return names.map((name) => {
    const display = displayName(name);
    return { ...resultByKey.get(normalizeName(display)), name: display };
  });
}

async function readCached(cache, cacheKey, nameKey, logger) {
  if (!cache) {
    return null;
  }
  try {
    const cachedValue = await cache.get(cacheKey);
    if (cachedValue === null || cachedValue === undefined) {
      return null;
    }
    const result = JSON.parse(cachedValue);
    if (
      !result
      || typeof result.name !== "string"
      || typeof result.found !== "boolean"
      || typeof result.ambiguous !== "boolean"
    ) {
      throw new Error("Invalid professor cache entry");
    }
    return result;
  } catch (error) {
    logger.warn(`Professor cache read failed open for ${nameKey}`, error);
    return null;
  }
}

async function writeCached(cache, cacheKey, result, ttl, nameKey, logger) {
  if (!cache) {
    return;
  }
  try {
    await cache.put(cacheKey, JSON.stringify(result), { expirationTtl: ttl });
  } catch (error) {
    logger.warn(`Professor cache write failed open for ${nameKey}`, error);
  }
}
