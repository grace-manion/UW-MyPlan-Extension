package edu.uw.dawgplan.service;

import edu.uw.dawgplan.model.ProfessorInfo;

public interface ProfessorDataSource {
    ProfessorInfo findByNormalizedName(String normalizedName);
}
