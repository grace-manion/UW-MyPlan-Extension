package edu.uw.dawgplan.service;

import edu.uw.dawgplan.model.ProfessorInfo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.doThrow;

@ExtendWith(MockitoExtension.class)
class ProfessorServiceTest {
    @Mock
    private ProfessorCache cache;

    @Mock
    private ProfessorDataSource dataSource;

    private ProfessorService service;

    @BeforeEach
    void setUp() {
        service = new ProfessorService(cache, dataSource);
    }

    @Test
    void deduplicatesLookupsAndPreservesInputOrder() {
        ProfessorInfo ada = new ProfessorInfo("Ada Example", true, false, null, 0, "Computer Science", null);
        ProfessorInfo unknown = ProfessorInfo.notFound("Unknown Person");
        when(cache.get(anyString())).thenReturn(Optional.empty());
        when(dataSource.findByNormalizedName("ada example")).thenReturn(ada);
        when(dataSource.findByNormalizedName("unknown person")).thenReturn(unknown);

        List<ProfessorInfo> results = service.lookup(
                List.of("Ada Example", "Unknown Person", "Example, Ada", "  UNKNOWN   PERSON ")
        );

        assertEquals(4, results.size());
        assertEquals(List.of("Ada Example", "Unknown Person", "Ada Example", "UNKNOWN PERSON"),
                results.stream().map(ProfessorInfo::name).toList());
        assertEquals(List.of(true, false, true, false),
                results.stream().map(ProfessorInfo::found).toList());
        verify(dataSource, times(1)).findByNormalizedName("ada example");
        verify(dataSource, times(1)).findByNormalizedName("unknown person");
        verify(cache).put("ada example", ada, ProfessorService.FOUND_TTL);
        verify(cache).put("unknown person", unknown, ProfessorService.NOT_FOUND_TTL);
    }

    @Test
    void returnsCachedValueWithoutCallingDataSource() {
        ProfessorInfo cached = new ProfessorInfo("Ada Example", true, false, null, 0, "Computer Science", null);
        when(cache.get("ada example")).thenReturn(Optional.of(cached));

        List<ProfessorInfo> results = service.lookup(List.of("Ada Example"));

        assertEquals("Ada Example", results.getFirst().name());
        verify(dataSource, never()).findByNormalizedName(anyString());
    }

    @Test
    void cacheFailuresDoNotPreventSeedLookup() {
        ProfessorInfo seed = new ProfessorInfo("Ada Example", true, false, null, 0, "Computer Science", null);
        when(cache.get(anyString())).thenThrow(new IllegalStateException("Redis unavailable"));
        when(dataSource.findByNormalizedName("ada example")).thenReturn(seed);
        doThrow(new IllegalStateException("Redis unavailable"))
                .when(cache).put(anyString(), any(ProfessorInfo.class), any());

        List<ProfessorInfo> results = service.lookup(List.of("Ada Example"));

        assertEquals(seed, results.getFirst());
    }

    @Test
    void negativeResultsUseShortCacheTtl() {
        ProfessorInfo missing = ProfessorInfo.notFound("Unknown Person");
        when(cache.get(anyString())).thenReturn(Optional.empty());
        when(dataSource.findByNormalizedName("unknown person")).thenReturn(missing);

        service.lookup(List.of("Unknown Person"));

        verify(cache).put("unknown person", missing, ProfessorService.NOT_FOUND_TTL);
    }
}
