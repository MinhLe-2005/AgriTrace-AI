package com.example.myfullstackapp.dto.warehouse;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class WarehouseNetworkDto {
    private WarehouseNetworkDto() {}

    public record ManagerOption(UUID id, String fullName, String email, List<String> roles) {}

    public record RegionSummary(
            String region,
            int warehouseCount,
            int activeWarehouseCount,
            BigDecimal capacityKg,
            BigDecimal onHandKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            BigDecimal occupancyPercent,
            long openAlerts,
            long expiringLots) {}

    public record WarehouseSummary(
            UUID id,
            String code,
            String name,
            String region,
            String province,
            String warehouseType,
            String location,
            String contactPhone,
            UUID managerId,
            String managerName,
            boolean active,
            BigDecimal capacityTons,
            BigDecimal capacityKg,
            BigDecimal allocatedCapacityTons,
            BigDecimal tempTargetC,
            BigDecimal humidityTarget,
            BigDecimal onHandKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            BigDecimal occupancyPercent,
            int zoneCount,
            int locationCount,
            int activeLocationCount,
            long expiringLotCount,
            long heldLotCount,
            long openAlertCount,
            long criticalAlertCount,
            long pendingDraftCount,
            long inTransitIncomingCount,
            BigDecimal latestTempC,
            BigDecimal latestHumidity,
            int sensorOnlineCount,
            int sensorTotalCount) {}

    public record NetworkOverviewResponse(
            Instant generatedAt,
            int totalWarehouses,
            int activeWarehouses,
            int totalZones,
            int totalLocations,
            BigDecimal totalCapacityKg,
            BigDecimal totalOnHandKg,
            BigDecimal totalReservedKg,
            BigDecimal totalAvailableKg,
            BigDecimal networkOccupancyPercent,
            long totalExpiringLots,
            long totalHeldLots,
            long totalOpenAlerts,
            long totalCriticalAlerts,
            long totalInTransitTransfers,
            List<RegionSummary> regions,
            List<WarehouseSummary> warehouses) {}

    public record NetworkStockItem(
            UUID balanceId,
            UUID warehouseId,
            String warehouseCode,
            String warehouseName,
            String region,
            UUID zoneId,
            String zoneCode,
            String zoneName,
            String zoneType,
            UUID locationId,
            String locationCode,
            String locationName,
            String lotId,
            String lotCode,
            String productId,
            String productName,
            LocalDate expiryDate,
            BigDecimal quantityKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            boolean held,
            Instant receivedAt) {
        public NetworkStockItem(
                UUID balanceId,
                UUID warehouseId,
                String warehouseCode,
                String warehouseName,
                String region,
                UUID zoneId,
                String zoneCode,
                String zoneName,
                String zoneType,
                UUID locationId,
                String locationCode,
                String locationName,
                String lotId,
                String lotCode,
                String productId,
                LocalDate expiryDate,
                BigDecimal quantityKg,
                BigDecimal reservedKg,
                BigDecimal availableKg,
                boolean held,
                Instant receivedAt) {
            this(
                    balanceId,
                    warehouseId,
                    warehouseCode,
                    warehouseName,
                    region,
                    zoneId,
                    zoneCode,
                    zoneName,
                    zoneType,
                    locationId,
                    locationCode,
                    locationName,
                    lotId,
                    lotCode,
                    productId,
                    productId,
                    expiryDate,
                    quantityKg,
                    reservedKg,
                    availableKg,
                    held,
                    receivedAt);
        }
    }
}
