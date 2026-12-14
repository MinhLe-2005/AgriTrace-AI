package com.example.myfullstackapp.dto.warehouse;

import com.example.myfullstackapp.entity.WarehouseDocument;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;

public final class WarehouseOperations {
    public record UnitConversionInput(
            @NotBlank @Size(max = 255) String productId,
            @NotBlank @Size(max = 32) String unit,
            @NotNull @DecimalMin("0.000001") @Digits(integer = 8, fraction = 6)
                    BigDecimal kgPerUnit) {}

    public record UnitConversionView(
            String productId,
            String unit,
            BigDecimal kgPerUnit,
            String updatedBy,
            Instant updatedAt) {}

    private WarehouseOperations() {}

    public record LineInput(
            @NotNull String lotId,
            @NotNull UUID locationId,
            UUID targetLocationId,
            @NotNull @DecimalMin("0") @Digits(integer = 11, fraction = 3) BigDecimal quantityKg,
            @DecimalMin("0") @Digits(integer = 11, fraction = 3) BigDecimal damagedKg,
            @Size(max = 500) String defectReason,
            @Size(max = 500) String defectEvidenceUrl) {
        public LineInput(
                String lotId, UUID locationId, UUID targetLocationId, BigDecimal quantityKg) {
            this(lotId, locationId, targetLocationId, quantityKg, BigDecimal.ZERO, null, null);
        }

        public LineInput(
                String lotId,
                UUID locationId,
                UUID targetLocationId,
                BigDecimal quantityKg,
                BigDecimal damagedKg,
                String defectReason) {
            this(lotId, locationId, targetLocationId, quantityKg, damagedKg, defectReason, null);
        }

        public BigDecimal safeDamagedKg() {
            return damagedKg == null ? BigDecimal.ZERO : damagedKg;
        }
    }

    public record DocumentInput(
            UUID targetWarehouseId,
            UUID reservationId,
            @Size(max = 500) String note,
            @NotEmpty @Size(max = 100) List<@Valid LineInput> lines,
            Boolean inTransit,
            @Size(max = 64) String shipmentCode) {
        public DocumentInput(UUID targetWarehouseId, UUID reservationId, String note,
                List<@Valid LineInput> lines, Boolean inTransit) {
            this(targetWarehouseId, reservationId, note, lines, inTransit, null);
        }

        public DocumentInput(
                UUID targetWarehouseId,
                UUID reservationId,
                String note,
                List<@Valid LineInput> lines) {
            this(targetWarehouseId, reservationId, note, lines, false);
        }
    }

    public record LineView(
            UUID id,
            String lotId,
            UUID locationId,
            UUID targetLocationId,
            BigDecimal quantityKg,
            BigDecimal expectedKg,
            BigDecimal receivedKg,
            BigDecimal damagedKg,
            String defectReason,
            String defectEvidenceUrl,
            String lotCode,
            String productName) {
        public LineView(
                UUID id,
                String lotId,
                UUID locationId,
                UUID targetLocationId,
                BigDecimal quantityKg,
                BigDecimal expectedKg,
                BigDecimal receivedKg) {
            this(id, lotId, locationId, targetLocationId, quantityKg, expectedKg, receivedKg, BigDecimal.ZERO, null, null, null, null);
        }

        public LineView(
                UUID id,
                String lotId,
                UUID locationId,
                UUID targetLocationId,
                BigDecimal quantityKg,
                BigDecimal expectedKg,
                BigDecimal receivedKg,
                BigDecimal damagedKg,
                String defectReason) {
            this(id, lotId, locationId, targetLocationId, quantityKg, expectedKg, receivedKg, damagedKg, defectReason, null, null, null);
        }

        public LineView(
                UUID id,
                String lotId,
                UUID locationId,
                UUID targetLocationId,
                BigDecimal quantityKg,
                BigDecimal expectedKg,
                BigDecimal receivedKg,
                BigDecimal damagedKg,
                String defectReason,
                String defectEvidenceUrl) {
            this(id, lotId, locationId, targetLocationId, quantityKg, expectedKg, receivedKg, damagedKg, defectReason, defectEvidenceUrl, null, null);
        }
    }

    public record DocumentView(
            UUID id,
            UUID warehouseId,
            UUID targetWarehouseId,
            WarehouseDocument.Type type,
            WarehouseDocument.Status status,
            UUID reservationId,
            String note,
            String handoverReference,
            String createdBy,
            String confirmedBy,
            Instant createdAt,
            Instant confirmedAt,
            List<LineView> lines,
            String handoverBy,
            Instant handedOverAt,
            boolean inTransit,
            String receivedBy,
            Instant receivedAt,
            String receivingNote,
            String shipmentCode) {}

    public record TransferReceiveLine(
            @NotNull UUID lineId,
            @NotNull @DecimalMin("0.000") @Digits(integer = 12, fraction = 3) BigDecimal receivedKg,
            UUID targetLocationId) {
        public TransferReceiveLine(UUID lineId, BigDecimal receivedKg) {
            this(lineId, receivedKg, null);
        }
    }

    public record TransferReceiveInput(
            @NotEmpty @Size(max = 100) List<@Valid TransferReceiveLine> lines,
            @Size(max = 500) String note) {}

    public record BalanceView(
            UUID id,
            UUID warehouseId,
            UUID locationId,
            String lotId,
            String productId,
            String lotCode,
            LocalDate expiryDate,
            BigDecimal quantityKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            boolean held,
            Instant receivedAt,
            String productName) {
        public BalanceView(
                UUID id,
                UUID warehouseId,
                UUID locationId,
                String lotId,
                String productId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal quantityKg,
                BigDecimal reservedKg,
                BigDecimal availableKg,
                boolean held,
                Instant receivedAt) {
            this(
                    id,
                    warehouseId,
                    locationId,
                    lotId,
                    productId,
                    lotCode,
                    expiryDate,
                    quantityKg,
                    reservedKg,
                    availableKg,
                    held,
                    receivedAt,
                    productId);
        }
    }

    public record InventoryPage(List<BalanceView> rows, boolean hasNext) {}

    public record InventoryLabel(
            UUID balanceId, String lotId, String lotCode, String productId, String productName) {
        public InventoryLabel(UUID balanceId, String lotId, String lotCode, String productId) {
            this(balanceId, lotId, lotCode, productId, productId);
        }
    }
    public record ProductOption(String productId, String productName) {}
    public record LotLabel(String lotId, String lotCode, String productId) {}

    public record InventoryLabelRequest(
            @NotNull @Size(max = 100) List<@NotNull UUID> balanceIds,
            @NotNull @Size(max = 100) List<@NotBlank @Size(max = 100) String> lotIds) {}

    public record MovementView(
            UUID id,
            String lotId,
            UUID locationId,
            UUID documentId,
            String type,
            BigDecimal deltaKg,
            BigDecimal balanceAfterKg,
            String actor,
            Instant occurredAt) {}

    public record ReserveInput(
            @NotNull @Positive Long orderId,
            @NotNull @NotBlank String productId,
            @NotNull @DecimalMin("0.001") @Digits(integer = 11, fraction = 3) BigDecimal quantityKg,
            @Min(1) @Max(1440) int ttlMinutes) {}

    public record OrderDemandLine(
            String productId,
            BigDecimal demandKg,
            BigDecimal remainingKg,
            String issue,
            String productName) {
        public OrderDemandLine(
                String productId, BigDecimal demandKg, BigDecimal remainingKg, String issue) {
            this(productId, demandKg, remainingKg, issue, productId);
        }
    }

    public record EligibleOrder(
            long id, String orderCode, String status, List<OrderDemandLine> lines) {}

    public record AllocationView(
            UUID balanceId,
            String lotId,
            UUID locationId,
            String lotCode,
            LocalDate expiryDate,
            BigDecimal quantityKg,
            BigDecimal dispatchedKg,
            String productId,
            String productName) {
        public AllocationView(
                UUID balanceId,
                String lotId,
                UUID locationId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal quantityKg,
                BigDecimal dispatchedKg) {
            this(balanceId, lotId, locationId, lotCode, expiryDate, quantityKg, dispatchedKg, null, null);
        }

        public AllocationView(
                UUID balanceId,
                String lotId,
                UUID locationId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal quantityKg) {
            this(balanceId, lotId, locationId, lotCode, expiryDate, quantityKg, BigDecimal.ZERO, null, null);
        }
    }

    public record ReservationView(
            UUID id,
            Long orderId,
            String status,
            Instant expiresAt,
            List<AllocationView> lines,
            String orderCode,
            String orderStatus) {
        public ReservationView(
                UUID id,
                Long orderId,
                String status,
                Instant expiresAt,
                List<AllocationView> lines,
                String orderCode) {
            this(id, orderId, status, expiresAt, lines, orderCode, null);
        }
    }

    public record FefoInput(
            @NotNull String productId,
            @NotNull @DecimalMin("0.001") @Digits(integer = 11, fraction = 3)
                    BigDecimal quantityKg) {}

    public record InspectionInput(
            @NotNull UUID balanceId,
            @NotNull Boolean held,
            @NotBlank @Size(max = 500) String note) {}

    public record InspectionView(
            UUID id, UUID balanceId, boolean held, String note, String actor, Instant createdAt) {}

    public record HandoverInput(@NotBlank @Size(max = 150) String reference,
                                @Size(max = 64) String shipmentCode) {
        public HandoverInput(String reference) { this(reference, null); }
    }

    public record QuickOutboundHandoverInput(
            @NotNull UUID reservationId,
            @Size(max = 150) String reference,
            @Size(max = 64) String shipmentCode,
            @Size(max = 500) String note) {}

    public record RuleInput(
            @Min(0) @Max(365) int expiryWarningDays,
            @Min(1) @Max(3650) int staleDays,
            @NotNull @DecimalMin("0") @Digits(integer = 11, fraction = 3) BigDecimal lowStockKg) {}

    public record AlertInput(
            @NotBlank @Pattern(regexp = "ACKNOWLEDGED|RESOLVED") String status,
            @NotBlank @Size(max = 500) String note) {}

    public record AlertView(
            UUID id,
            String type,
            String severity,
            String message,
            String status,
            Instant updatedAt,
            UUID locationId,
            UUID ruleId,
            UUID deviceId,
            String lotId) {}

    public record AlertActionView(
            UUID id, String status, String note, String actor, Instant createdAt) {}

    public record Forecast(
            String productId,
            BigDecimal availableKg,
            BigDecimal dailyOutboundKg,
            BigDecimal daysToClear,
            LocalDate earliestExpiry,
            String evidence,
            String recommendation,
            String productName) {
        public Forecast(
                String productId,
                BigDecimal availableKg,
                BigDecimal dailyOutboundKg,
                BigDecimal daysToClear,
                LocalDate earliestExpiry,
                String evidence,
                String recommendation) {
            this(
                    productId,
                    availableKg,
                    dailyOutboundKg,
                    daysToClear,
                    earliestExpiry,
                    evidence,
                    recommendation,
                    productId);
        }
    }

    public record Dashboard(
            BigDecimal onHandKg,
            BigDecimal reservedKg,
            BigDecimal availableKg,
            BigDecimal inboundKg,
            BigDecimal outboundKg,
            BigDecimal capacityKg,
            long heldBalances,
            long expiringBalances,
            long openAlerts,
            long draftDocuments,
            LocalDate from,
            LocalDate to,
            BigDecimal returnedKg,
            BigDecimal disposedKg) {
        public Dashboard(
                BigDecimal onHandKg,
                BigDecimal reservedKg,
                BigDecimal availableKg,
                BigDecimal inboundKg,
                BigDecimal outboundKg,
                BigDecimal capacityKg,
                long heldBalances,
                long expiringBalances,
                long openAlerts,
                long draftDocuments,
                LocalDate from,
                LocalDate to) {
            this(
                    onHandKg,
                    reservedKg,
                    availableKg,
                    inboundKg,
                    outboundKg,
                    capacityKg,
                    heldBalances,
                    expiringBalances,
                    openAlerts,
                    draftDocuments,
                    from,
                    to,
                    BigDecimal.ZERO,
                    BigDecimal.ZERO);
        }
    }

    public record LotSummary(
            String id,
            String productId,
            String lotCode,
            LocalDate expiryDate,
            BigDecimal initialQuantity,
            String unit,
            String status,
            BigDecimal receivedKg,
            BigDecimal remainingReceivableKg,
            String transportStatus,
            String shipmentCode,
            String shipmentStatus,
            String productName,
            BigDecimal damagedKg,
            UUID targetWarehouseId,
            String targetWarehouseName,
            String farmName,
            String shipmentDriverName,
            String shipmentVehicleNumber,
            Double shipmentTemperatureC,
            String shipmentDestination) {
        public LotSummary(
                String id,
                String productId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal initialQuantity,
                String unit,
                String status,
                BigDecimal receivedKg,
                BigDecimal remainingReceivableKg,
                String transportStatus,
                String shipmentCode,
                String shipmentStatus,
                String productName,
                BigDecimal damagedKg,
                UUID targetWarehouseId,
                String targetWarehouseName) {
            this(
                    id,
                    productId,
                    lotCode,
                    expiryDate,
                    initialQuantity,
                    unit,
                    status,
                    receivedKg,
                    remainingReceivableKg,
                    transportStatus,
                    shipmentCode,
                    shipmentStatus,
                    productName,
                    damagedKg,
                    targetWarehouseId,
                    targetWarehouseName,
                    null,
                    null,
                    null,
                    null,
                    null);
        }

        public LotSummary(
                String id,
                String productId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal initialQuantity,
                String unit,
                String status,
                BigDecimal receivedKg,
                BigDecimal remainingReceivableKg,
                String transportStatus,
                String shipmentCode,
                String shipmentStatus,
                String productName) {
            this(
                    id,
                    productId,
                    lotCode,
                    expiryDate,
                    initialQuantity,
                    unit,
                    status,
                    receivedKg,
                    remainingReceivableKg,
                    transportStatus,
                    shipmentCode,
                    shipmentStatus,
                    productName,
                    BigDecimal.ZERO,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null);
        }

        public LotSummary(
                String id,
                String productId,
                String lotCode,
                LocalDate expiryDate,
                BigDecimal initialQuantity,
                String unit,
                String status) {
            this(
                    id,
                    productId,
                    lotCode,
                    expiryDate,
                    initialQuantity,
                    unit,
                    status,
                    null,
                    null,
                    null,
                    null,
                    null,
                    productId,
                    BigDecimal.ZERO,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null);
        }
    }
}
