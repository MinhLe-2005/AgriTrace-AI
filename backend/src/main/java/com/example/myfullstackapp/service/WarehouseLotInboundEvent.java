package com.example.myfullstackapp.service;

import java.math.BigDecimal;
import java.util.List;

/**
 * Published after a warehouse confirms an INBOUND receipt so Farmer lots, defect notifications,
 * QR timelines, and SSE subscribers update automatically.
 */
public record WarehouseLotInboundEvent(
        String warehouseName,
        String actor,
        List<String> lotCodes,
        List<String> fullyReceivedLotCodes,
        List<LotReceiptSummary> lotSummaries
) {
    public record LotReceiptSummary(
            String lotCode,
            BigDecimal declaredKg,
            BigDecimal receiptGoodKg,
            BigDecimal receiptDamagedKg,
            BigDecimal totalGoodKg,
            BigDecimal totalDamagedKg,
            String defectReason,
            String rackSummary,
            boolean fullyAccounted,
            String defectEvidenceUrl
    ) {
        public LotReceiptSummary(
                String lotCode,
                BigDecimal declaredKg,
                BigDecimal receiptGoodKg,
                BigDecimal receiptDamagedKg,
                BigDecimal totalGoodKg,
                BigDecimal totalDamagedKg,
                String defectReason,
                String rackSummary,
                boolean fullyAccounted) {
            this(
                    lotCode,
                    declaredKg,
                    receiptGoodKg,
                    receiptDamagedKg,
                    totalGoodKg,
                    totalDamagedKg,
                    defectReason,
                    rackSummary,
                    fullyAccounted,
                    null);
        }
    }

    public WarehouseLotInboundEvent(
            String warehouseName,
            String actor,
            List<String> lotCodes,
            List<String> fullyReceivedLotCodes) {
        this(warehouseName, actor, lotCodes, fullyReceivedLotCodes, List.of());
    }

    public WarehouseLotInboundEvent(String warehouseName, String actor, List<String> lotCodes) {
        this(warehouseName, actor, lotCodes, lotCodes, List.of());
    }
}
