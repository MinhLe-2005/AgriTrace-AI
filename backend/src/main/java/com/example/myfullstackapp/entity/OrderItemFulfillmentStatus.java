package com.example.myfullstackapp.entity;

/**
 * Fulfilment state of one ordered line.  This is deliberately independent of
 * the aggregate Order status because one order may be delivered by many trips.
 */
public enum OrderItemFulfillmentStatus {
    PENDING_WAREHOUSE,
    READY_FOR_DISPATCH,
    ALLOCATED,
    SHIPPING,
    PARTIAL,
    DELIVERED,
    DAMAGED,
    RETURNED,
    CANCELLED
}
