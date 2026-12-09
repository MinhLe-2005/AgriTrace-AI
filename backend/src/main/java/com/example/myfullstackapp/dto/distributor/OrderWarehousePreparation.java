package com.example.myfullstackapp.dto.distributor;

import java.util.List;

public record OrderWarehousePreparation(
        Status status,
        List<String> shipmentCodes,
        int totalWarehouses,
        int handedOverWarehouses) {
    public OrderWarehousePreparation(Status status, List<String> shipmentCodes) {
        this(status, shipmentCodes, 0, 0);
    }

    public enum Status {
        RESERVED, PARTIALLY_DISPATCHED, DISPATCHED, HANDED_OVER
    }
}
