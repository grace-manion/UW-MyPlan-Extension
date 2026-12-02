package edu.uw.dawgplan.web;

import edu.uw.dawgplan.model.ProfessorInfo;
import edu.uw.dawgplan.model.ProfessorLookupRequest;
import edu.uw.dawgplan.model.ProfessorLookupResponse;
import edu.uw.dawgplan.service.ProfessorService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/professors")
public class ProfessorController {
    private final ProfessorService professorService;

    public ProfessorController(ProfessorService professorService) {
        this.professorService = professorService;
    }

    @PostMapping("/lookup")
    public ProfessorLookupResponse lookup(@Valid @RequestBody ProfessorLookupRequest request) {
        List<ProfessorInfo> results = professorService.lookup(request.names());
        return new ProfessorLookupResponse(results);
    }
}
