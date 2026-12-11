package com.example.myfullstackapp.entity;

import jakarta.persistence.*;

import lombok.*;

import org.hibernate.annotations.CreationTimestamp;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(
        name = "wh_user_assignments",
        uniqueConstraints =
                @UniqueConstraint(
                        name = "uk_wh_user_assignment",
                        columnNames = {"user_id", "warehouse_id"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class WarehouseUserAssignment {
    public enum AccessRole {
        VIEWER(1),
        OPERATOR(2),
        MANAGER(3);

        private final int rank;

        AccessRole(int rank) {
            this.rank = rank;
        }

        public int rank() {
            return rank;
        }

        public boolean satisfies(AccessRole required) {
            return this.rank >= required.rank;
        }
    }

    @Id
    @Builder.Default
    private UUID id = UUID.randomUUID();

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "warehouse_id", nullable = false)
    private UUID warehouseId;

    @Enumerated(EnumType.STRING)
    @Column(name = "access_role", nullable = false, length = 20)
    @Builder.Default
    private AccessRole accessRole = AccessRole.OPERATOR;

    @Column(name = "assigned_by", nullable = false, length = 254)
    private String assignedBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
