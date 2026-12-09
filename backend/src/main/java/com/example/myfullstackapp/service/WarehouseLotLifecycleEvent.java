package com.example.myfullstackapp.service;

import java.util.List;

/**
 * Published after Warehouse OUTBOUND, TRANSFER, or HANDOVER confirmations so Farmer harvest lot
 * timelines and Distributor shipment tracking stay synchronized in real time.
 */
public record WarehouseLotLifecycleEvent(
        String eventType,
        String warehouseName,
        String targetWarehouseName,
        String actor,
        String reference,
        List<String> lotCodes,
        String shipmentCode
) {
    public WarehouseLotLifecycleEvent(
            String eventType,
            String warehouseName,
            String targetWarehouseName,
            String actor,
            String reference,
            List<String> lotCodes
    ) {
        this(eventType, warehouseName, targetWarehouseName, actor, reference, lotCodes, null);
    }
}
