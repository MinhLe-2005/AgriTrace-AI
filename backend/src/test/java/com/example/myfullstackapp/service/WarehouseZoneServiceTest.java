package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.dto.warehouse.WarehouseZoneDto.*;
import com.example.myfullstackapp.entity.StorageLocation;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseZone;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.StorageLocationRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseZoneRepository;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

class WarehouseZoneServiceTest {
    private final WarehouseRepository warehouses = mock(WarehouseRepository.class);
    private final WarehouseZoneRepository zones = mock(WarehouseZoneRepository.class);
    private final StorageLocationRepository locations = mock(StorageLocationRepository.class);
    private final InventoryService inventory = mock(InventoryService.class);
    private final WarehouseZoneService service =
            new WarehouseZoneService(warehouses, zones, locations, inventory);

    private Warehouse warehouse;

    @BeforeEach
    void setUp() {
        warehouse =
                Warehouse.builder()
                        .code("KHO-DONG")
                        .name("Kho Đông")
                        .region("MIEN_NAM")
                        .location("TP.HCM")
                        .capacityTons(new BigDecimal("20.00"))
                        .active(true)
                        .build();
        when(warehouses.existsById(warehouse.getId())).thenReturn(true);
        when(warehouses.findByIdForUpdate(warehouse.getId())).thenReturn(Optional.of(warehouse));
        when(zones.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void createsZoneAndNormalizesCodeAndDefaultColor() {
        var req =
                new ZoneCreateRequest(
                        "khu-mat-a",
                        "Khu Rau Lá Mát",
                        "CHILLED",
                        new BigDecimal("8.00"),
                        new BigDecimal("2.0"),
                        new BigDecimal("6.0"),
                        new BigDecimal("75.0"),
                        new BigDecimal("90.0"),
                        null,
                        "Bảo quản rau lá");

        var response = service.create(warehouse.getId(), req);

        assertEquals("KHU-MAT-A", response.code());
        assertEquals("CHILLED", response.zoneType());
        assertEquals("#0f766e", response.colorHex());
        assertTrue(response.active());
    }

    @Test
    void rejectsZoneWithInvalidTempRangeOrCapacityOverflow() {
        var badTemp =
                new ZoneCreateRequest(
                        "KHU-1",
                        "Khu 1",
                        "CHILLED",
                        new BigDecimal("5.00"),
                        new BigDecimal("8.0"),
                        new BigDecimal("2.0"),
                        new BigDecimal("75.0"),
                        new BigDecimal("90.0"),
                        null,
                        null);
        assertThrows(IllegalArgumentException.class, () -> service.create(warehouse.getId(), badTemp));

        var overflow =
                new ZoneCreateRequest(
                        "KHU-2",
                        "Khu 2",
                        "FROZEN",
                        new BigDecimal("25.00"),
                        new BigDecimal("-20.0"),
                        new BigDecimal("-15.0"),
                        new BigDecimal("70.0"),
                        new BigDecimal("85.0"),
                        null,
                        null);
        assertThrows(ConflictException.class, () -> service.create(warehouse.getId(), overflow));
    }

    @Test
    void blocksZoneDeactivationWhenActiveLocationsExist() {
        WarehouseZone zone =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(warehouse)
                        .code("KHU-DONG")
                        .name("Khu Đông")
                        .zoneType("FROZEN")
                        .active(true)
                        .build();
        StorageLocation activeRack =
                StorageLocation.builder()
                        .warehouse(warehouse)
                        .zone(zone)
                        .code("R-01")
                        .name("Kệ 1")
                        .capacityTons(new BigDecimal("2.00"))
                        .tempTargetC(new BigDecimal("-18.0"))
                        .humidityTarget(new BigDecimal("80.0"))
                        .active(true)
                        .build();
        when(zones.findByIdAndWarehouseId(zone.getId(), warehouse.getId()))
                .thenReturn(Optional.of(zone));
        when(locations.findByWarehouseIdAndZoneIdOrderByCodeAsc(warehouse.getId(), zone.getId()))
                .thenReturn(List.of(activeRack));

        assertThrows(ConflictException.class, () -> service.setActive(warehouse.getId(), zone.getId(), false));
        verify(zones, never()).saveAndFlush(any());
    }
}
