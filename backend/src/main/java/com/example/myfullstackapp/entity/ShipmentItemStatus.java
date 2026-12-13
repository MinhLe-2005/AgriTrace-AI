package com.example.myfullstackapp.entity;

/** State of the quantity carried for a single OrderItem on one Shipment. */
public enum ShipmentItemStatus {
    ASSIGNED,
    READY_FOR_PICKUP,
    IN_TRANSIT,
    DELIVERED,
    PARTIAL,
    DAMAGED,
    RETURNED,
    CANCELLED
}
