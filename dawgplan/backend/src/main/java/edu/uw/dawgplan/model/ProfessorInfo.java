package edu.uw.dawgplan.model;

public record ProfessorInfo(
        String name,
        boolean found,
        boolean ambiguous,
        Double rating,
        int ratingCount,
        String department,
        String profileUrl
) {
    public ProfessorInfo withName(String requestedName) {
        return new ProfessorInfo(
                requestedName,
                found,
                ambiguous,
                rating,
                ratingCount,
                department,
                profileUrl
        );
    }

    public static ProfessorInfo notFound(String name) {
        return new ProfessorInfo(name, false, false, null, 0, null, null);
    }

    public static ProfessorInfo ambiguous(String name) {
        return new ProfessorInfo(name, false, true, null, 0, null, null);
    }
}
