package edu.uw.dawgplan.web;

import edu.uw.dawgplan.model.ProfessorInfo;
import edu.uw.dawgplan.service.ProfessorService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(ProfessorController.class)
class ProfessorControllerTest {
    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private ProfessorService professorService;

    @Test
    void returnsLookupResultsInRequestOrder() throws Exception {
        when(professorService.lookup(anyList())).thenReturn(List.of(
                new ProfessorInfo("Ada Example", true, false, null, 0, "Computer Science", null),
                ProfessorInfo.notFound("Unknown Person")
        ));

        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"names":["Ada Example","Unknown Person"]}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(2))
                .andExpect(jsonPath("$.results[0].name").value("Ada Example"))
                .andExpect(jsonPath("$.results[1].found").value(false));
        verify(professorService).lookup(List.of("Ada Example", "Unknown Person"));
    }

    @Test
    void rejectsBlankOrOversizedBatchNames() throws Exception {
        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"names":["   "]}
                                """))
                .andExpect(status().isBadRequest());

        String oversizedName = "x".repeat(101);
        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"names\":[\"" + oversizedName + "\"]}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectsEmptyAndOversizedBatches() throws Exception {
        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"names":[]}
                                """))
                .andExpect(status().isBadRequest());

        String names = String.join(",", java.util.Collections.nCopies(51, "\"Ada Example\""));
        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"names\":[" + names + "]}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void acceptsMaximumBatchAndNameLengths() throws Exception {
        String hundredCharacterName = "A".repeat(100);
        String names = String.join(",", java.util.Collections.nCopies(50, "\"" + hundredCharacterName + "\""));
        when(professorService.lookup(anyList())).thenReturn(
                java.util.Collections.nCopies(50, ProfessorInfo.notFound(hundredCharacterName))
        );

        mockMvc.perform(post("/api/professors/lookup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"names\":[" + names + "]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(50));
        verify(professorService).lookup(argThat(requestedNames ->
                requestedNames.size() == 50 && requestedNames.getFirst().length() == 100
        ));
    }
}
