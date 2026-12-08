package com.example.myfullstackapp.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.UUID;

/** Identifies one recipient's read state for one shipment-chat message. */
@Embeddable
@Getter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class DistributorShipmentMessageReadId implements Serializable {
    @Column(name = "message_id", nullable = false)
    private UUID messageId;

    @Column(name = "recipient_email", nullable = false, length = 254)
    private String recipientEmail;
}
