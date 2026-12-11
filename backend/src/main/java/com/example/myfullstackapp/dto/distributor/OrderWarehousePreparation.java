package com.example.myfullstackapp.dto.distributor;

import java.util.List;
import java.util.UUID;

public record OrderWarehousePreparation(
        Status status,
        List<String> shipmentCodes,
        int totalWarehouses,
        int handedOverWarehouses,
        List<WarehouseRef> warehouses) {
    public OrderWarehousePreparation(Status status, List<String> shipmentCodes) {
        this(status, shipmentCodes, 0, 0, List.of());
    }

    public OrderWarehousePreparation(
            Status status, List<String> shipmentCodes, int totalWarehouses, int handedOverWarehouses) {
        this(status, shipmentCodes, totalWarehouses, handedOverWarehouses, List.of());
    }

    public record WarehouseRef(
            UUID id, String code, String name, String location, boolean handedOver) {}

    public enum Status {
        RESERVED, PARTIALLY_DISPATCHED, DISPATCHED, HANDED_OVER
    }
}
