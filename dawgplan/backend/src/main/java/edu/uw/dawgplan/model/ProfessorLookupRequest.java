package edu.uw.dawgplan.model;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ProfessorLookupRequest(
        @NotNull
        @Size(min = 1, max = 50)
        List<@NotBlank @Size(max = 100) String> names
) {}
