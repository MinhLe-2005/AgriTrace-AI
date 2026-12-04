package com.example.myfullstackapp.dto.farmer;

import java.util.List;

public record CropSeasonPlanResponse(
        String ownerId,
        String farmCode,
        String farmName,
        double totalAreaHectares,
        double totalAllocatedHectares,
        double perennialHectares,
        double shortCycleHectares,
        String climateZone,
        String climateSummary,
        int existingSeasonsCount,
        int analyzedOrdersCount,
        boolean needsReplan,
        List<String> replanReasons,
        String executiveSummary,
        String generatedAt,
        List<PlannedCropItem> items,
        List<String> overlapWarnings,
        List<RotationSuggestion> rotationSuggestions
) {
    public record PlannedCropItem(
            String productName,
            String categoryCode,
            String cropGroup,
            String cropGroupLabel,
            double allocatedHectares,
            int startMonth,
            int endMonth,
            int durationMonths,
            boolean crossYear,
            double estimatedYieldKg,
            double demandMultiplier,
            double recent30dSalesKg,
            double historicalHarvestKg,
            String reason,
            boolean newlyDetected,
            List<String> monthlyPhases
    ) {}

    public record RotationSuggestion(
            String windowLabel,
            int startMonth,
            int endMonth,
            String suggestedCrop,
            double suggestedHectares,
            String benefit
    ) {}
}
