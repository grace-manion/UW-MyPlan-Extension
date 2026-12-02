package edu.uw.dawgplan.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.uw.dawgplan.model.ProfessorInfo;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Component
public class SeedDataSource implements ProfessorDataSource {
    private final Map<String, List<ProfessorInfo>> professorsByName;

    public SeedDataSource(
            ObjectMapper objectMapper,
            @Value("classpath:seed-professors.json") Resource seedFile
    ) throws IOException {
        JsonNode professorNodes = objectMapper.readTree(seedFile.getInputStream()).path("professors");
        if (!professorNodes.isArray()) {
            throw new IllegalStateException("Seed data must contain a professors array");
        }

        professorsByName = new HashMap<>();
        for (JsonNode node : professorNodes) {
            String name = requiredText(node, "name");
            String department = requiredText(node, "department");
            String key = NameNormalizer.key(name);
            ProfessorInfo info = new ProfessorInfo(
                    NameNormalizer.displayName(name),
                    true,
                    false,
                    node.hasNonNull("rating") ? node.get("rating").doubleValue() : null,
                    node.path("ratingCount").asInt(0),
                    department,
                    node.hasNonNull("profileUrl") ? node.get("profileUrl").asText() : null
            );
            professorsByName.computeIfAbsent(key, ignored -> new ArrayList<>()).add(info);
        }
    }

    @Override
    public ProfessorInfo findByNormalizedName(String normalizedName) {
        String key = NameNormalizer.key(normalizedName);
        List<ProfessorInfo> matches = professorsByName.get(key);
        if (matches == null || matches.isEmpty()) {
            return ProfessorInfo.notFound(NameNormalizer.displayName(normalizedName));
        }
        if (matches.size() != 1) {
            return ProfessorInfo.ambiguous(NameNormalizer.displayName(normalizedName));
        }
        return matches.getFirst();
    }

    private static String requiredText(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || !value.isTextual() || value.asText().isBlank()) {
            throw new IllegalStateException("Seed professor is missing required field: " + field);
        }
        return value.asText();
    }
}
