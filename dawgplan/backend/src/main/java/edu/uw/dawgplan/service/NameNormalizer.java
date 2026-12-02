package edu.uw.dawgplan.service;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

public final class NameNormalizer {
    private static final Pattern TITLE_PREFIX =
            Pattern.compile("^(?:prof(?:essor)?|dr)\\.?\\s+", Pattern.CASE_INSENSITIVE);
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");
    private static final Pattern DIACRITICS = Pattern.compile("\\p{M}+");

    private NameNormalizer() {}

    public static String displayName(String value) {
        if (value == null) {
            throw new IllegalArgumentException("Name must not be null");
        }

        String name = WHITESPACE.matcher(value.trim()).replaceAll(" ");
        int comma = name.indexOf(',');
        if (comma >= 0 && comma == name.lastIndexOf(',')) {
            String lastName = name.substring(0, comma).trim();
            String firstName = name.substring(comma + 1).trim();
            if (!lastName.isEmpty() && !firstName.isEmpty()) {
                name = firstName + " " + lastName;
            }
        }
        name = TITLE_PREFIX.matcher(name).replaceFirst("");
        return WHITESPACE.matcher(name.trim()).replaceAll(" ");
    }

    public static String key(String value) {
        String decomposed = Normalizer.normalize(displayName(value), Normalizer.Form.NFD);
        return DIACRITICS.matcher(decomposed).replaceAll("").toLowerCase(Locale.ROOT);
    }
}
