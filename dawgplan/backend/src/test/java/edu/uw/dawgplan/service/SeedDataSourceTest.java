package edu.uw.dawgplan.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import edu.uw.dawgplan.model.ProfessorInfo;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SeedDataSourceTest {
    @Test
    void doesNotChooseBetweenAmbiguousSeedRecords() throws Exception {
        SeedDataSource dataSource = new SeedDataSource(
                new ObjectMapper(),
                new ClassPathResource("seed-professors.json")
        );

        ProfessorInfo result = dataSource.findByNormalizedName("Jordan Sample");

        assertFalse(result.found());
        assertTrue(result.ambiguous());
        assertNull(result.department());
    }

    @Test
    void seedMatchesDoNotInventRatings() throws Exception {
        SeedDataSource dataSource = new SeedDataSource(
                new ObjectMapper(),
                new ClassPathResource("seed-professors.json")
        );

        ProfessorInfo result = dataSource.findByNormalizedName("ada example");

        assertTrue(result.found());
        assertNull(result.rating());
        assertNull(result.profileUrl());
    }
}
