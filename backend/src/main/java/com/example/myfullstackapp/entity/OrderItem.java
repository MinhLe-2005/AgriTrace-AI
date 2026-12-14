package com.example.myfullstackapp.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(name = "agri_order_items")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OrderItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id", nullable = false)
    @JsonIgnore
    private Order order;

    @Column(nullable = false, length = 255)
    private String name;

    @Column(length = 64)
    private String productId;

    @JsonIgnore
    @Column(length = 255)
    private String legacyStockName;

    @JsonIgnore
    @Column(length = 32)
    private String orderedUnit;

    @Column(length = 128)
    private String origin;

    @Column(length = 64)
    private String cert;

    @Column(nullable = false, length = 32)
    private String qty;

    @Column(nullable = false)
    private Long price;

    @Column(columnDefinition = "TEXT")
    private String image;

    @Column(name = "lot_codes", length = 500)
    private String lotCodes;

    /**
     * Per-line fulfilment state.  Do not derive this from Order.status: an
     * order can contain lines carried by different shipments.
     */
    @Enumerated(EnumType.STRING)
    @Builder.Default
    @Column(name = "fulfillment_status", nullable = false, length = 32)
    private OrderItemFulfillmentStatus fulfillmentStatus = OrderItemFulfillmentStatus.PENDING_WAREHOUSE;
}
