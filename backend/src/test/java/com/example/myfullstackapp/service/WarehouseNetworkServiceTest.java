package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.RuleInput;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;

import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Sort;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

class WarehouseNetworkServiceTest {
    private final WarehouseRepository warehouses = mock(WarehouseRepository.class);
    private final WarehouseZoneRepository zones = mock(WarehouseZoneRepository.class);
    private final StorageLocationRepository locations = mock(StorageLocationRepository.class);
    private final InventoryService inventory = mock(InventoryService.class);
    private final RiskAlertRepository alerts = mock(RiskAlertRepository.class);
    private final WarehouseDocumentRepository documents = mock(WarehouseDocumentRepository.class);
    private final WarehouseRiskService risks = mock(WarehouseRiskService.class);
    private final WarehouseMonitoringService monitoring = mock(WarehouseMonitoringService.class);
    private final UserRepository users = mock(UserRepository.class);

    private final WarehouseNetworkService service =
            new WarehouseNetworkService(
                    warehouses,
                    zones,
                    locations,
                    inventory,
                    alerts,
                    documents,
                    risks,
                    monitoring,
                    users);

    @Test
    void overviewRollsUpRegionsAndFiltersByRegionSafely() {
        Warehouse south =
                Warehouse.builder()
                        .id(UUID.randomUUID())
                        .code("KHO-HCM01")
                        .name("Kho Lạnh Miền Nam")
                        .region("MIEN_NAM")
                        .province("TP.HCM")
                        .warehouseType("COLD_HUB")
                        .location("Bình Chánh")
                        .capacityTons(new BigDecimal("10.00"))
                        .tempTargetC(new BigDecimal("4.0"))
                        .humidityTarget(new BigDecimal("85.0"))
                        .active(true)
                        .build();
        Warehouse highland =
                Warehouse.builder()
                        .id(UUID.randomUUID())
                        .code("KHO-DL01")
                        .name("Kho Lạnh Đà Lạt")
                        .region("TAY_NGUYEN")
                        .province("Lâm Đồng")
                        .warehouseType("REGIONAL_DEPOT")
                        .location("Đà Lạt")
                        .capacityTons(new BigDecimal("5.00"))
                        .tempTargetC(new BigDecimal("3.0"))
                        .humidityTarget(new BigDecimal("85.0"))
                        .active(true)
                        .build();

        when(warehouses.findAll(any(Sort.class))).thenReturn(List.of(south, highland));
        when(zones.findByWarehouseIdInOrderByCodeAsc(any())).thenReturn(List.of());
        when(locations.findByWarehouseIdInOrderByCodeAsc(any())).thenReturn(List.of());
        when(risks.rule(any())).thenReturn(new RuleInput(3, 14, BigDecimal.TEN));
        when(alerts.findByWarehouseIdInAndStatusNotOrderByUpdatedAtDesc(any(), eq("RESOLVED")))
                .thenReturn(List.of());
        when(documents.countByWarehouseIdInAndStatusGrouped(any(), any())).thenReturn(List.of());
        when(documents.countByTargetWarehouseIdInAndTypeAndStatusGrouped(any(), any(), any()))
                .thenReturn(List.of());
        when(monitoring.devices(any())).thenReturn(List.of());
        when(monitoring.latest(any())).thenReturn(List.of());

        BalanceView b1 =
                new BalanceView(
                        UUID.randomUUID(),
                        south.getId(),
                        UUID.randomUUID(),
                        "1",
                        "SKU:prod-xoai",
                        "LOT-XOAI-01",
                        LocalDate.now().plusDays(2),
                        new BigDecimal("2500"),
                        new BigDecimal("500"),
                        new BigDecimal("2000"),
                        false,
                        Instant.now(),
                        "Xoài Cát Hòa Lộc");
        when(inventory.nonZeroViews(south.getId(), null)).thenReturn(List.of(b1));
        when(inventory.nonZeroViews(highland.getId(), null)).thenReturn(List.of());

        var full = service.overview(null);
        assertEquals(2, full.totalWarehouses());
        assertEquals(2, full.regions().size());
        assertEquals(0, new BigDecimal("2500").compareTo(full.totalOnHandKg()));
        assertEquals(1, full.totalExpiringLots());

        var filtered = service.overview("MIEN_NAM");
        assertEquals(1, filtered.totalWarehouses());
        assertEquals("KHO-HCM01", filtered.warehouses().getFirst().code());
        assertEquals(0, new BigDecimal("25.0").compareTo(filtered.networkOccupancyPercent()));

        var scoped = service.overview(null, Set.of(highland.getId()));
        assertEquals(1, scoped.totalWarehouses());
        assertEquals("KHO-DL01", scoped.warehouses().getFirst().code());
    }

    @Test
    void searchNetworkInventoryMatchesResolvedVietnameseProductName() {
        Warehouse south =
                Warehouse.builder()
                        .id(UUID.randomUUID())
                        .code("KHO-HCM01")
                        .name("Kho Miền Nam")
                        .region("MIEN_NAM")
                        .location("TP.HCM")
                        .capacityTons(BigDecimal.TEN)
                        .active(true)
                        .build();
        WarehouseZone chilled =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(south)
                        .code("KHU-MAT")
                        .name("Khu Rau Quả Mát")
                        .zoneType("CHILLED")
                        .active(true)
                        .build();
        StorageLocation rack =
                StorageLocation.builder()
                        .id(UUID.randomUUID())
                        .warehouse(south)
                        .zone(chilled)
                        .code("A-01")
                        .name("Kệ A1")
                        .capacityTons(BigDecimal.TWO)
                        .active(true)
                        .build();

        when(warehouses.findAll(any(Sort.class))).thenReturn(List.of(south));
        when(locations.findByWarehouseIdInOrderByCodeAsc(any())).thenReturn(List.of(rack));

        BalanceView balance =
                new BalanceView(
                        UUID.randomUUID(),
                        south.getId(),
                        rack.getId(),
                        "10",
                        "SKU:prod-42",
                        "LOT-42",
                        LocalDate.now().plusDays(12),
                        new BigDecimal("120"),
                        BigDecimal.ZERO,
                        new BigDecimal("120"),
                        false,
                        Instant.now(),
                        "Xoài Cát Hòa Lộc");
        when(inventory.nonZeroViews(south.getId(), null)).thenReturn(List.of(balance));

        var items = service.searchNetworkInventory("xoài cát", null, null, "CHILLED");
        assertEquals(1, items.size());
        assertEquals("Xoài Cát Hòa Lộc", items.getFirst().productName());
        assertEquals("SKU:prod-42", items.getFirst().productId());
        assertEquals("KHU-MAT", items.getFirst().zoneCode());
    }

    @Test
    void listEligibleManagersIncludesOnlyActiveWarehouseAndAdminUsers() {
        User whUser =
                User.builder()
                        .fullName("Thủ Kho A")
                        .email("wh@example.com")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.WAREHOUSE).build()))
                        .build();
        User inactiveAdmin =
                User.builder()
                        .fullName("Admin Cũ")
                        .email("old@example.com")
                        .active(false)
                        .roles(Set.of(Role.builder().name(RoleName.ADMIN).build()))
                        .build();
        User farmer =
                User.builder()
                        .fullName("Nông Dân")
                        .email("farmer@example.com")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.FARMER).build()))
                        .build();
        when(users.findAll(any(Sort.class))).thenReturn(List.of(whUser, inactiveAdmin, farmer));

        var result = service.listEligibleManagers();
        assertEquals(1, result.size());
        assertEquals("wh@example.com", result.getFirst().email());
    }
}
