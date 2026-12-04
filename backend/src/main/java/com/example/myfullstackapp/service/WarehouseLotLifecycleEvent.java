package com.example.myfullstackapp.service;

import java.util.List;

/**
 * Published after Warehouse OUTBOUND, TRANSFER, or HANDOVER confirmations so Farmer harvest lot
 * timelines reflect real warehouse operations beyond initial inbound.
 */
public record WarehouseLotLifecycleEvent(
        String eventType,
        String warehouseName,
        String targetWarehouseName,
        String actor,
        String reference,
        List<String> lotCodes
) {
}
