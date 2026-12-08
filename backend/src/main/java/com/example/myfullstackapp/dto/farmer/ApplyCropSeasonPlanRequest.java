package com.example.myfullstackapp.dto.farmer;

import java.util.List;

public record ApplyCropSeasonPlanRequest(
        String ownerId,
        String farmCode,
        List<PlannedSeasonInput> items
) {
    public record PlannedSeasonInput(
            String productName,
            String categoryCode,
            Integer startMonth,
            Integer endMonth,
            Double allocatedHectares,
            Double estimatedYieldKg,
            Double peakMultiplier,
            String notes
    ) {}
}
