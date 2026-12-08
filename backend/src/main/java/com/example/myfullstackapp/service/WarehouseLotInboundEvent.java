package com.example.myfullstackapp.service;

import java.util.List;

/**
 * Published after a warehouse confirms an INBOUND receipt so Farmer lots and SSE subscribers update automatically.
 */
public record WarehouseLotInboundEvent(
        String warehouseName,
        String actor,
        List<String> lotCodes,
        List<String> fullyReceivedLotCodes
) {
    public WarehouseLotInboundEvent(String warehouseName, String actor, List<String> lotCodes) {
        this(warehouseName, actor, lotCodes, lotCodes);
    }
}
