package edu.uw.dawgplan.service;

import edu.uw.dawgplan.model.ProfessorInfo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
public class ProfessorService {
    static final Duration FOUND_TTL = Duration.ofDays(7);
    static final Duration NOT_FOUND_TTL = Duration.ofHours(1);

    private static final Logger logger = LoggerFactory.getLogger(ProfessorService.class);

    private final ProfessorCache cache;
    private final ProfessorDataSource dataSource;

    public ProfessorService(ProfessorCache cache, ProfessorDataSource dataSource) {
        this.cache = cache;
        this.dataSource = dataSource;
    }

    public List<ProfessorInfo> lookup(List<String> names) {
        Map<String, String> uniqueNames = new LinkedHashMap<>();
        for (String name : names) {
            String displayName = NameNormalizer.displayName(name);
            if (displayName.isBlank()) {
                throw new IllegalArgumentException("Name must not be blank");
            }
            uniqueNames.putIfAbsent(NameNormalizer.key(displayName), displayName);
        }

        Map<String, ProfessorInfo> resultsByKey = new LinkedHashMap<>();
        uniqueNames.forEach((key, displayName) -> resultsByKey.put(key, lookupOne(key, displayName)));

        List<ProfessorInfo> results = new ArrayList<>(names.size());
        for (String name : names) {
            String displayName = NameNormalizer.displayName(name);
            results.add(resultsByKey.get(NameNormalizer.key(displayName)).withName(displayName));
        }
        return results;
    }

    private ProfessorInfo lookupOne(String key, String displayName) {
        Optional<ProfessorInfo> cachedResult = Optional.empty();
        try {
            cachedResult = cache.get(key);
        } catch (RuntimeException exception) {
            logger.warn("Professor cache read failed open for {}", key, exception);
        }

        if (cachedResult.isPresent()) {
            logger.info("Professor lookup cache HIT for {}", key);
            return cachedResult.get().withName(displayName);
        }

        logger.info("Professor lookup cache MISS for {}", key);
        ProfessorInfo info = dataSource.findByNormalizedName(key).withName(displayName);
        Duration ttl = info.found() ? FOUND_TTL : NOT_FOUND_TTL;
        try {
            cache.put(key, info, ttl);
        } catch (RuntimeException exception) {
            logger.warn("Professor cache write failed open for {}", key, exception);
        }
        return info;
    }
}
