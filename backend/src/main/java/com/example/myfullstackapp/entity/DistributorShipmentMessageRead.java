package com.example.myfullstackapp.entity;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapsId;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.Locale;

/**
 * A durable, per-recipient read receipt.  A message may be addressed to many
 * administrators, so the old message-level boolean cannot represent this state.
 */
@Entity
@Table(name = "distributor_shipment_message_reads")
@Getter
@Setter
@NoArgsConstructor
public class DistributorShipmentMessageRead {
    @EmbeddedId
    private DistributorShipmentMessageReadId id;

    @MapsId("messageId")
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "message_id", nullable = false)
    private DistributorShipmentMessage message;

    @Column(name = "read_at")
    private Instant readAt;

    public static DistributorShipmentMessageRead unread(DistributorShipmentMessage message, String recipientEmail) {
        String normalizedEmail = recipientEmail == null ? "" : recipientEmail.trim().toLowerCase(Locale.ROOT);
        DistributorShipmentMessageRead receipt = new DistributorShipmentMessageRead();
        receipt.id = new DistributorShipmentMessageReadId(message.getId(), normalizedEmail);
        receipt.message = message;
        return receipt;
    }
}
