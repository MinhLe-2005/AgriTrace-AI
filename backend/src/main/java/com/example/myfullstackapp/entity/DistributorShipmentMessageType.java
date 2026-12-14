package com.example.myfullstackapp.entity;

/** Classification of a shipment-thread entry; only USER is client-authored. */
public enum DistributorShipmentMessageType {
    USER, SYSTEM, INCIDENT, SHORTAGE, DAMAGE, TEMPERATURE_ALERT, COD_ALERT
}
