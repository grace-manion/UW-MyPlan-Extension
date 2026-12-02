package edu.uw.dawgplan.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class NameNormalizerTest {
    @Test
    void normalizesCommaOrderWhitespaceAndTitles() {
        assertEquals("Ada Example", NameNormalizer.displayName("  Example,   Prof. Ada  "));
    }

    @Test
    void lookupKeyIgnoresCaseAndDiacritics() {
        assertEquals(NameNormalizer.key("Jose Garcia"), NameNormalizer.key("  GARCÍA, José "));
    }
}
