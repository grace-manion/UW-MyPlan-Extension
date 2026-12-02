package edu.uw.dawgplan.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.uw.dawgplan.model.ProfessorInfo;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Optional;

@Component
public class ProfessorCache {
    private static final String KEY_PREFIX = "dawgplan:professor:";

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;

    public ProfessorCache(StringRedisTemplate redisTemplate, ObjectMapper objectMapper) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
    }

    public Optional<ProfessorInfo> get(String normalizedName) {
        String value = redisTemplate.opsForValue().get(KEY_PREFIX + normalizedName);
        if (value == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(objectMapper.readValue(value, ProfessorInfo.class));
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Could not deserialize cached professor data", exception);
        }
    }

    public void put(String normalizedName, ProfessorInfo professorInfo, Duration ttl) {
        try {
            String value = objectMapper.writeValueAsString(professorInfo);
            redisTemplate.opsForValue().set(KEY_PREFIX + normalizedName, value, ttl);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Could not serialize professor data for cache", exception);
        }
    }
}
