package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.dto.warehouse.StorageLocationCreateRequest;
import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseZoneDto.*;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.mapper.StorageLocationMapper;
import com.example.myfullstackapp.repository.*;

import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;

class WarehouseDomainHardeningTest {

    @Test
    void zoneCapacityHierarchyBlocksOverflowAcrossWarehouseZoneAndRacks() {
        var warehouses = mock(WarehouseRepository.class);
        var zones = mock(WarehouseZoneRepository.class);
        var locations = mock(StorageLocationRepository.class);
        var inventory = mock(InventoryService.class);
        var stockBalances = mock(StockBalanceRepository.class);

        Warehouse wh =
                Warehouse.builder()
                        .id(UUID.randomUUID())
                        .name("Kho Lạnh Nam")
                        .location("TP.HCM")
                        .capacityTons(new BigDecimal("10.00"))
                        .active(true)
                        .build();
        when(warehouses.findByIdForUpdate(wh.getId())).thenReturn(Optional.of(wh));
        when(zones.sumActiveCapacityTonsByWarehouseId(wh.getId()))
                .thenReturn(new BigDecimal("7.00"));

        var zoneService = new WarehouseZoneService(warehouses, zones, locations, inventory);
        var overflowingZone =
                new ZoneCreateRequest(
                        "KHU-B",
                        "Khu B",
                        "CHILLED",
                        new BigDecimal("4.00"),
                        new BigDecimal("2.0"),
                        new BigDecimal("6.0"),
                        new BigDecimal("75.0"),
                        new BigDecimal("90.0"),
                        null,
                        null);
        assertThrows(
                ConflictException.class, () -> zoneService.create(wh.getId(), overflowingZone));

        // Now verify StorageLocationService enforces sum(racks in zone) <= zone.capacityTons
        WarehouseZone zone =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .code("KHU-MAT")
                        .name("Khu Mát")
                        .zoneType("CHILLED")
                        .capacityTons(new BigDecimal("4.00"))
                        .active(true)
                        .build();
        when(zones.findByIdAndWarehouseId(zone.getId(), wh.getId())).thenReturn(Optional.of(zone));
        when(locations.sumCapacityTonsByWarehouseId(wh.getId())).thenReturn(new BigDecimal("3.00"));
        when(locations.sumCapacityTonsByWarehouseIdAndZoneId(wh.getId(), zone.getId()))
                .thenReturn(new BigDecimal("3.00"));

        var locationService =
                new StorageLocationService(
                        warehouses,
                        locations,
                        Mappers.getMapper(StorageLocationMapper.class),
                        new CapacityValidationService(),
                        stockBalances,
                        zones);
        var rackOverflow =
                new StorageLocationCreateRequest(
                        "A-02",
                        "Kệ 2",
                        new BigDecimal("1.50"),
                        new BigDecimal("4.0"),
                        new BigDecimal("85.0"),
                        zone.getId());
        assertThrows(
                ConflictException.class, () -> locationService.create(wh.getId(), rackOverflow));
    }

    @Test
    void quarantineAndReceivingZonesAreExcludedFromAllocatableFefoAndQuarantineAutoHolds() {
        var warehouses = mock(WarehouseRepository.class);
        var locations = mock(StorageLocationRepository.class);
        var balances = mock(StockBalanceRepository.class);
        var movements = mock(StockMovementRepository.class);
        var reservations = mock(StockReservationRepository.class);
        var lots = mock(WarehouseLotQuery.class);

        var inventory =
                new InventoryService(warehouses, locations, balances, movements, reservations, lots);

        Warehouse wh =
                Warehouse.builder()
                        .id(UUID.randomUUID())
                        .name("Kho HCM")
                        .location("TP.HCM")
                        .capacityTons(new BigDecimal("20.00"))
                        .active(true)
                        .build();
        WarehouseZone quarantineZone =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .code("KHU-CL")
                        .name("Khu Cách Ly")
                        .zoneType("QUARANTINE")
                        .active(true)
                        .build();
        WarehouseZone receivingZone =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .code("KHU-TN")
                        .name("Khu Tiếp Nhận KCS")
                        .zoneType("RECEIVING")
                        .active(true)
                        .build();
        WarehouseZone chilledZone =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .code("KHU-MAT")
                        .name("Khu Mát")
                        .zoneType("CHILLED")
                        .active(true)
                        .build();

        StorageLocation locQuarantine =
                StorageLocation.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .zone(quarantineZone)
                        .code("Q-01")
                        .name("Kệ Cách Ly")
                        .capacityTons(new BigDecimal("5.00"))
                        .active(true)
                        .build();
        StorageLocation locReceiving =
                StorageLocation.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .zone(receivingZone)
                        .code("R-01")
                        .name("Bến Tiếp Nhận")
                        .capacityTons(new BigDecimal("5.00"))
                        .active(true)
                        .build();
        StorageLocation locChilled =
                StorageLocation.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .zone(chilledZone)
                        .code("C-01")
                        .name("Kệ Mát")
                        .capacityTons(new BigDecimal("5.00"))
                        .active(true)
                        .build();

        LocalDate expiry = InventoryService.today().plusDays(10);
        when(warehouses.findById(wh.getId())).thenReturn(Optional.of(wh));
        when(locations.findByIdAndWarehouseId(locQuarantine.getId(), wh.getId()))
                .thenReturn(Optional.of(locQuarantine));
        when(balances.findByWarehouseIdAndLocationIdAndLotId(wh.getId(), locQuarantine.getId(), "10"))
                .thenReturn(Optional.empty());
        when(balances.sumQuantityByLocation(locQuarantine.getId())).thenReturn(BigDecimal.ZERO);
        when(balances.sumQuantityByWarehouse(wh.getId())).thenReturn(BigDecimal.ZERO);
        when(reservations.findByWarehouseIdAndStatusAndExpiresAtAfter(any(), any(), any()))
                .thenReturn(List.of());
        when(balances.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        // 1. Receiving stock into QUARANTINE zone automatically marks balance held = true
        LotSummary lot =
                new LotSummary("10", "SKU:xoai", "LOT-10", expiry, new BigDecimal("500"), "KG", "APPROVED");
        StockBalance saved =
                inventory.change(
                        wh.getId(),
                        locQuarantine.getId(),
                        lot,
                        new BigDecimal("50"),
                        UUID.randomUUID(),
                        "INBOUND",
                        "staff",
                        null);
        assertTrue(saved.isHeld(), "Stock entering QUARANTINE zone must auto-hold");

        // 2. Projection sets availableKg = 0 for RECEIVING & QUARANTINE, but full available for CHILLED
        StockBalance bRecv = new StockBalance();
        bRecv.setWarehouseId(wh.getId());
        bRecv.setLocationId(locReceiving.getId());
        bRecv.setLotId("10");
        bRecv.setProductId("SKU:xoai");
        bRecv.setLotCode("LOT-10");
        bRecv.setExpiryDate(expiry);
        bRecv.setQuantityKg(new BigDecimal("100"));
        bRecv.setHeld(false);

        StockBalance bChilled = new StockBalance();
        bChilled.setWarehouseId(wh.getId());
        bChilled.setLocationId(locChilled.getId());
        bChilled.setLotId("10");
        bChilled.setProductId("SKU:xoai");
        bChilled.setLotCode("LOT-10");
        bChilled.setExpiryDate(expiry);
        bChilled.setQuantityKg(new BigDecimal("80"));
        bChilled.setHeld(false);

        when(balances.findByWarehouseIdOrderByExpiryDateAscLotIdAscLocationIdAsc(wh.getId()))
                .thenReturn(List.of(bRecv, bChilled));
        when(locations.findForBalances(eq(wh.getId()), any()))
                .thenReturn(List.of(locReceiving, locChilled));
        when(lots.getMany(any())).thenReturn(Map.of("10", lot));
        when(reservations.sumForBalances(any(), any(), any(), any(), any())).thenReturn(List.of());

        List<BalanceView> projected = inventory.getBalances(wh.getId());
        var recvView =
                projected.stream()
                        .filter(v -> v.locationId().equals(locReceiving.getId()))
                        .findFirst()
                        .orElseThrow();
        var chilledView =
                projected.stream()
                        .filter(v -> v.locationId().equals(locChilled.getId()))
                        .findFirst()
                        .orElseThrow();
        assertEquals(0, recvView.availableKg().signum(), "RECEIVING zone must not be FEFO-allocatable");
        assertEquals(0, new BigDecimal("80").compareTo(chilledView.availableKg()));
    }

    @Test
    void monitoringEvaluatorAutomaticallyRaisesCriticalAlertFromZoneColdBandWithoutExplicitRule() {
        var inventory = mock(InventoryService.class);
        var settings = mock(WarehouseMonitoringSettingsRepository.class);
        var devices = mock(WarehouseSensorDeviceRepository.class);
        var readings = mock(WarehouseSensorReadingRepository.class);
        var rules = mock(WarehouseMonitoringRuleRepository.class);
        var balances = mock(StockBalanceRepository.class);
        var lots = mock(WarehouseLotQuery.class);
        var alerts = mock(RiskAlertRepository.class);
        var alertOps = mock(WarehouseMonitoringAlerts.class);
        var zones = mock(WarehouseZoneRepository.class);
        var locations = mock(StorageLocationRepository.class);

        Instant now = Instant.parse("2026-12-11T08:00:00Z");
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);

        var evaluator =
                new WarehouseMonitoringEvaluator(
                        inventory,
                        settings,
                        devices,
                        readings,
                        rules,
                        balances,
                        lots,
                        alerts,
                        alertOps,
                        clock);
        evaluator.setZoneCollaborators(zones, locations);

        UUID whId = UUID.randomUUID();
        Warehouse wh = Warehouse.builder().id(whId).active(true).build();
        WarehouseZone frozen =
                WarehouseZone.builder()
                        .id(UUID.randomUUID())
                        .warehouse(wh)
                        .code("KHU-DONG")
                        .name("Khu Đông Lạnh")
                        .zoneType("FROZEN")
                        .tempMinC(new BigDecimal("-20.0"))
                        .tempMaxC(new BigDecimal("-15.0"))
                        .humidityMin(new BigDecimal("70.0"))
                        .humidityMax(new BigDecimal("90.0"))
                        .active(true)
                        .build();

        WarehouseSensorDevice zoneSensor = new WarehouseSensorDevice();
        zoneSensor.setId(UUID.randomUUID());
        zoneSensor.setWarehouseId(whId);
        zoneSensor.setZoneId(frozen.getId());
        zoneSensor.setName("Cảm biến Phòng Đông 01");
        zoneSensor.setActive(true);
        zoneSensor.setCreatedAt(now.minusSeconds(600));

        WarehouseSensorReading hotReading = new WarehouseSensorReading();
        hotReading.setWarehouseId(whId);
        hotReading.setDeviceId(zoneSensor.getId());
        hotReading.setZoneId(frozen.getId());
        hotReading.setRecordedAt(now.minusSeconds(15));
        hotReading.setReceivedAt(now.minusSeconds(14));
        hotReading.setTemperature(new BigDecimal("4.5")); // way above -15 C!
        hotReading.setHumidity(new BigDecimal("82.0"));

        when(inventory.requireWarehouse(whId)).thenReturn(wh);
        when(settings.findById(whId)).thenReturn(Optional.empty());
        when(devices.findByWarehouseIdOrderByCreatedAtAsc(whId)).thenReturn(List.of(zoneSensor));
        when(rules.findByWarehouseIdOrderByUpdatedAtDesc(whId)).thenReturn(List.of()); // NO explicit rule!
        when(readings.findLatestForDevices(List.of(zoneSensor.getId()))).thenReturn(List.of(hotReading));
        when(zones.findByWarehouseIdOrderByCodeAsc(whId)).thenReturn(List.of(frozen));
        when(locations.findByWarehouseIdOrderByCodeAsc(whId)).thenReturn(List.of());

        evaluator.evaluateWarehouse(whId);

        verify(alertOps)
                .raise(
                        eq(whId),
                        eq("ZONE:" + frozen.getId() + ":TEMPERATURE_HIGH:DEVICE:" + zoneSensor.getId()),
                        eq("TEMPERATURE_HIGH"),
                        eq("CRITICAL"),
                        contains("KHU-DONG"),
                        isNull(),
                        isNull(),
                        eq(zoneSensor.getId()),
                        isNull());
    }

    @Test
    void geoAwareFefoPrefersLocalSingleWarehouseAndAvoidsCrossRegionSplit() {
        var inventory = mock(InventoryService.class);
        var reservations = mock(StockReservationRepository.class);
        var balances = mock(StockBalanceRepository.class);
        var orders = mock(WarehouseOrderQuery.class);
        var farmer = mock(FarmerWarehouseInventoryService.class);
        var warehouses = mock(WarehouseRepository.class);

        var service =
                new StockReservationService(
                        inventory,
                        new FefoAllocationService(),
                        reservations,
                        orders,
                        balances,
                        farmer,
                        mock(ApplicationEventPublisher.class));
        service.setWarehouseRepository(warehouses);

        UUID hcmId = UUID.randomUUID();
        UUID hanoiId = UUID.randomUUID();
        Warehouse hcmWh =
                Warehouse.builder()
                        .id(hcmId)
                        .code("KHO-HCM")
                        .name("Kho TP.HCM")
                        .region("MIEN_NAM")
                        .province("TP.HCM")
                        .location("Bình Chánh")
                        .active(true)
                        .build();
        Warehouse hanoiWh =
                Warehouse.builder()
                        .id(hanoiId)
                        .code("KHO-HN")
                        .name("Kho Hà Nội")
                        .region("MIEN_BAC")
                        .province("Hà Nội")
                        .location("Đông Anh")
                        .active(true)
                        .build();

        Order hcmOrder =
                Order.builder()
                        .id(101L)
                        .orderCode("ORD-HCM-101")
                        .receiverAddress("123 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh")
                        .build();

        // Hanoi expires 1 day earlier (9d) with only 5kg; HCMC has 50kg (10d)
        BalanceView hanoiBal =
                new BalanceView(
                        UUID.randomUUID(),
                        hanoiId,
                        UUID.randomUUID(),
                        "1",
                        "SKU:xoai",
                        "LOT-HN",
                        InventoryService.today().plusDays(9),
                        new BigDecimal("5"),
                        BigDecimal.ZERO,
                        new BigDecimal("5"),
                        false,
                        Instant.now(),
                        "Xoài Cát");
        BalanceView hcmBal =
                new BalanceView(
                        UUID.randomUUID(),
                        hcmId,
                        UUID.randomUUID(),
                        "2",
                        "SKU:xoai",
                        "LOT-HCM",
                        InventoryService.today().plusDays(10),
                        new BigDecimal("50"),
                        BigDecimal.ZERO,
                        new BigDecimal("50"),
                        false,
                        Instant.now(),
                        "Xoài Cát");

        var pwHcm = mock(StockBalanceRepository.ProductWarehouse.class);
        when(pwHcm.getProductId()).thenReturn("SKU:xoai");
        when(pwHcm.getWarehouseId()).thenReturn(hcmId);
        var pwHn = mock(StockBalanceRepository.ProductWarehouse.class);
        when(pwHn.getProductId()).thenReturn("SKU:xoai");
        when(pwHn.getWarehouseId()).thenReturn(hanoiId);

        when(orders.products(101L)).thenReturn(List.of("SKU:xoai"));
        when(orders.legacyStockNames(101L)).thenReturn(Map.of());
        when(balances.warehousesForProducts(List.of("SKU:xoai"))).thenReturn(List.of(pwHn, pwHcm));
        when(warehouses.findAllById(any())).thenReturn(List.of(hanoiWh, hcmWh));
        when(inventory.nonZeroViews(hcmId, null)).thenReturn(List.of(hcmBal));
        when(inventory.nonZeroViews(hanoiId, null)).thenReturn(List.of(hanoiBal));
        when(orders.demandKg(any(), eq(101L), eq("SKU:xoai"))).thenReturn(new BigDecimal("20"));

        service.reserveNewOrder(hcmOrder);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<StockReservation>> captor = ArgumentCaptor.forClass(List.class);
        verify(reservations).saveAllAndFlush(captor.capture());
        assertEquals(1, captor.getValue().size(), "HCMC order must not split across Hanoi");
        assertEquals(hcmId, captor.getValue().getFirst().getWarehouseId());
        assertEquals(
                new BigDecimal("20"),
                captor.getValue().getFirst().getLines().getFirst().getQuantityKg());
    }

    @Test
    void geoAwareFefoSplitsAcrossAdjacentRegionBeforePullingFromOppositeEndOfCountry() {
        var inventory = mock(InventoryService.class);
        var reservations = mock(StockReservationRepository.class);
        var balances = mock(StockBalanceRepository.class);
        var orders = mock(WarehouseOrderQuery.class);
        var farmer = mock(FarmerWarehouseInventoryService.class);
        var warehouses = mock(WarehouseRepository.class);

        var service =
                new StockReservationService(
                        inventory,
                        new FefoAllocationService(),
                        reservations,
                        orders,
                        balances,
                        farmer,
                        mock(ApplicationEventPublisher.class));
        service.setWarehouseRepository(warehouses);

        UUID hcmId = UUID.randomUUID();
        UUID canThoId = UUID.randomUUID();
        UUID hanoiId = UUID.randomUUID();

        Warehouse hcmWh =
                Warehouse.builder()
                        .id(hcmId)
                        .name("Kho TP.HCM")
                        .region("MIEN_NAM")
                        .province("TP.HCM")
                        .location("Bình Chánh")
                        .active(true)
                        .build();
        Warehouse canThoWh =
                Warehouse.builder()
                        .id(canThoId)
                        .name("Kho Cần Thơ")
                        .region("DONG_BANG_SONG_CUU_LONG")
                        .province("Cần Thơ")
                        .location("Ninh Kiều")
                        .active(true)
                        .build();
        Warehouse hanoiWh =
                Warehouse.builder()
                        .id(hanoiId)
                        .name("Kho Hà Nội")
                        .region("MIEN_BAC")
                        .province("Hà Nội")
                        .location("Đông Anh")
                        .active(true)
                        .build();

        Order hcmOrder =
                Order.builder()
                        .id(102L)
                        .orderCode("ORD-HCM-102")
                        .receiverAddress("Phường Bến Nghé, Quận 1, TP.HCM")
                        .build();

        BalanceView hcmBal =
                new BalanceView(
                        UUID.randomUUID(),
                        hcmId,
                        UUID.randomUUID(),
                        "1",
                        "SKU:buoi",
                        "LOT-HCM",
                        InventoryService.today().plusDays(12),
                        new BigDecimal("12"),
                        BigDecimal.ZERO,
                        new BigDecimal("12"),
                        false,
                        Instant.now(),
                        "Bưởi Da Xanh");
        BalanceView canThoBal =
                new BalanceView(
                        UUID.randomUUID(),
                        canThoId,
                        UUID.randomUUID(),
                        "2",
                        "SKU:buoi",
                        "LOT-CT",
                        InventoryService.today().plusDays(11),
                        new BigDecimal("10"),
                        BigDecimal.ZERO,
                        new BigDecimal("10"),
                        false,
                        Instant.now(),
                        "Bưởi Da Xanh");
        BalanceView hanoiBal =
                new BalanceView(
                        UUID.randomUUID(),
                        hanoiId,
                        UUID.randomUUID(),
                        "3",
                        "SKU:buoi",
                        "LOT-HN",
                        InventoryService.today().plusDays(8),
                        new BigDecimal("50"),
                        BigDecimal.ZERO,
                        new BigDecimal("50"),
                        false,
                        Instant.now(),
                        "Bưởi Da Xanh");

        var pwHcm = mock(StockBalanceRepository.ProductWarehouse.class);
        when(pwHcm.getProductId()).thenReturn("SKU:buoi");
        when(pwHcm.getWarehouseId()).thenReturn(hcmId);
        var pwCt = mock(StockBalanceRepository.ProductWarehouse.class);
        when(pwCt.getProductId()).thenReturn("SKU:buoi");
        when(pwCt.getWarehouseId()).thenReturn(canThoId);
        var pwHn = mock(StockBalanceRepository.ProductWarehouse.class);
        when(pwHn.getProductId()).thenReturn("SKU:buoi");
        when(pwHn.getWarehouseId()).thenReturn(hanoiId);

        when(orders.products(102L)).thenReturn(List.of("SKU:buoi"));
        when(orders.legacyStockNames(102L)).thenReturn(Map.of());
        when(balances.warehousesForProducts(List.of("SKU:buoi")))
                .thenReturn(List.of(pwHn, pwCt, pwHcm));
        when(warehouses.findAllById(any())).thenReturn(List.of(hanoiWh, canThoWh, hcmWh));
        when(inventory.nonZeroViews(hcmId, null)).thenReturn(List.of(hcmBal));
        when(inventory.nonZeroViews(canThoId, null)).thenReturn(List.of(canThoBal));
        when(inventory.nonZeroViews(hanoiId, null)).thenReturn(List.of(hanoiBal));
        when(orders.demandKg(any(), eq(102L), eq("SKU:buoi"))).thenReturn(new BigDecimal("20"));

        service.reserveNewOrder(hcmOrder);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<StockReservation>> captor = ArgumentCaptor.forClass(List.class);
        verify(reservations).saveAllAndFlush(captor.capture());
        assertEquals(2, captor.getValue().size());
        Map<UUID, BigDecimal> takenByWh = new HashMap<>();
        captor.getValue()
                .forEach(
                        r ->
                                takenByWh.put(
                                        r.getWarehouseId(),
                                        r.getLines().getFirst().getQuantityKg()));
        assertEquals(0, new BigDecimal("12").compareTo(takenByWh.get(hcmId)));
        assertEquals(0, new BigDecimal("8").compareTo(takenByWh.get(canThoId)));
        assertNull(takenByWh.get(hanoiId), "Hanoi (far region) must not be pulled when HCMC + Can Tho satisfy demand");
    }

    @Test
    void reconciliationEscalatesShortageCleanlyWithoutPingPongDowngrade() {
        var inventory = mock(InventoryService.class);
        var movements = mock(StockMovementRepository.class);
        var balances = mock(StockBalanceRepository.class);
        var documents = mock(WarehouseDocumentRepository.class);
        var reservations = mock(StockReservationRepository.class);
        var alerts = mock(RiskAlertRepository.class);
        var actions = mock(AlertActionRepository.class);
        var events = mock(ApplicationEventPublisher.class);
        Instant now = Instant.parse("2026-12-11T16:30:00Z");
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);

        var service =
                new WarehouseReconciliationService(
                        inventory,
                        movements,
                        balances,
                        documents,
                        reservations,
                        alerts,
                        actions,
                        events,
                        clock,
                        mock(FarmerWarehouseInventoryService.class));

        UUID whId = UUID.randomUUID();
        var issue = mock(WarehouseDocumentRepository.LogisticsDiscrepancy.class);
        when(issue.getKind()).thenReturn("INBOUND_RECEIPT_OVERDUE");
        when(issue.getReference()).thenReturn("SHP-SHORT-01");

        // Detected at 30m cutoff AND at 24h cutoff
        when(documents.logisticsDiscrepancies(eq(whId), any())).thenReturn(List.of(issue));
        RiskAlert existingHigh = new RiskAlert();
        existingHigh.setWarehouseId(whId);
        existingHigh.setFingerprint("EOD_LOGISTICS:INBOUND_RECEIPT_OVERDUE:SHP-SHORT-01");
        existingHigh.setType("SHORTAGE_ALERT");
        existingHigh.setSeverity("HIGH");
        existingHigh.setStatus("OPEN");
        existingHigh.setMessage("Chuyến nhập SHP-SHORT-01 đã đến kho nhưng vẫn còn thiếu hàng so với kế hoạch.");

        when(alerts.findByWarehouseIdAndFingerprint(
                        whId, "EOD_LOGISTICS:INBOUND_RECEIPT_OVERDUE:SHP-SHORT-01"))
                .thenReturn(Optional.of(existingHigh));
        when(alerts.findByWarehouseIdAndFingerprintStartingWithAndStatusNot(
                        whId, "EOD_LOGISTICS:", "RESOLVED"))
                .thenReturn(List.of(existingHigh));
        when(movements.sumAllDeltaByWarehouse(whId)).thenReturn(BigDecimal.ZERO);
        when(balances.sumQuantityByWarehouse(whId)).thenReturn(BigDecimal.ZERO);
        when(reservations.findByWarehouseIdAndStatusAndExpiresAtLessThanEqual(any(), any(), any()))
                .thenReturn(List.of());

        service.reconcileWarehouse(whId);

        assertEquals("SHORTAGE_ALERT", existingHigh.getType());
        assertEquals("CRITICAL", existingHigh.getSeverity(), "Overdue >24h shortage escalates to CRITICAL, never downgrades to MEDIUM");
        assertEquals("OPEN", existingHigh.getStatus());
    }

    @Test
    void lowStockAlertUsesResolvedProductNameInsteadOfRawSku() {
        var inventory = mock(InventoryService.class);
        var rules = mock(RiskRuleRepository.class);
        var alerts = mock(RiskAlertRepository.class);
        var actions = mock(AlertActionRepository.class);
        var movements = mock(StockMovementRepository.class);
        var events = mock(ApplicationEventPublisher.class);

        var service = new WarehouseRiskService(inventory, rules, alerts, actions, movements, events);
        UUID whId = UUID.randomUUID();
        when(rules.findById(whId)).thenReturn(Optional.empty()); // default lowStockKg = 100
        BalanceView lowBal =
                new BalanceView(
                        UUID.randomUUID(),
                        whId,
                        UUID.randomUUID(),
                        "1",
                        "SKU:prod_xoai_cat",
                        "LOT-01",
                        InventoryService.today().plusDays(20),
                        new BigDecimal("15"),
                        BigDecimal.ZERO,
                        new BigDecimal("15"),
                        false,
                        Instant.now(),
                        "Xoài Cát Hòa Lộc");
        when(inventory.getBalances(whId)).thenReturn(List.of(lowBal));
        when(alerts.findByWarehouseIdOrderByUpdatedAtDesc(whId)).thenReturn(List.of());

        service.refresh(whId);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<RiskAlert>> savedAlerts = ArgumentCaptor.forClass(List.class);
        verify(alerts).saveAllAndFlush(savedAlerts.capture());
        RiskAlert lowAlert =
                savedAlerts.getValue().stream()
                        .filter(a -> "LOW_STOCK".equals(a.getType()))
                        .findFirst()
                        .orElseThrow();
        assertTrue(lowAlert.getMessage().startsWith("Xoài Cát Hòa Lộc:"), lowAlert.getMessage());
        assertFalse(lowAlert.getMessage().contains("SKU:"));
    }

    @Test
    void returnInAutoHoldsForKcsAndDisposalAllowsExpiredQuarantinedStock() {
        var inventory = mock(InventoryService.class);
        var reservations = mock(StockReservationService.class);
        var documents = mock(WarehouseDocumentRepository.class);
        var movements = mock(StockMovementRepository.class);
        var lots = mock(WarehouseLotQuery.class);
        var balances = mock(StockBalanceRepository.class);
        var inspections = mock(QualityInspectionRepository.class);
        var shipments = mock(ShipmentRepository.class);
        var orders = mock(OrderRepository.class);
        var farmer = mock(FarmerWarehouseInventoryService.class);
        var distShipments = mock(DistributorShipmentService.class);

        var docService =
                new WarehouseDocumentService(
                        inventory,
                        new FefoAllocationService(),
                        reservations,
                        documents,
                        movements,
                        lots,
                        balances,
                        inspections,
                        shipments,
                        mock(ShipmentItemRepository.class),
                        orders,
                        farmer,
                        distShipments);

        UUID whId = UUID.randomUUID();
        UUID locId = UUID.randomUUID();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A").active(true).build();
        when(inventory.requireWarehouse(whId)).thenReturn(wh);

        // 1. RETURN_IN rejects blank note
        var noNoteReturn =
                new DocumentInput(
                        null,
                        null,
                        "   ",
                        List.of(new LineInput("15", locId, null, new BigDecimal("10"))));
        assertThrows(
                IllegalArgumentException.class,
                () -> docService.create(whId, WarehouseDocument.Type.RETURN_IN, noNoteReturn, "staff"));

        // 2. Confirming RETURN_IN sets held = true and writes a QualityInspection audit record
        StockBalance existingBal = new StockBalance();
        existingBal.setWarehouseId(whId);
        existingBal.setLocationId(locId);
        existingBal.setLotId("15");
        existingBal.setProductId("SKU:cam");
        existingBal.setLotCode("LOT-15");
        existingBal.setExpiryDate(InventoryService.today().minusDays(1)); // even expired in transit
        existingBal.setQuantityKg(new BigDecimal("10"));
        existingBal.setHeld(false);

        when(inventory.find(whId, locId, "15")).thenReturn(Optional.of(existingBal));
        when(inventory.change(
                        eq(whId),
                        eq(locId),
                        any(),
                        eq(new BigDecimal("10")),
                        any(),
                        eq("RETURN_IN"),
                        eq("staff"),
                        isNull()))
                .thenReturn(existingBal);

        WarehouseDocument returnDoc = new WarehouseDocument();
        returnDoc.setWarehouseId(whId);
        returnDoc.setType(WarehouseDocument.Type.RETURN_IN);
        returnDoc.setStatus(WarehouseDocument.Status.DRAFT);
        returnDoc.setNote("Khách từ chối nhận đơn #ORD-9");
        returnDoc.setCreatedBy("staff");
        WarehouseDocumentLine rLine = new WarehouseDocumentLine();
        rLine.setDocument(returnDoc);
        rLine.setLotId("15");
        rLine.setLocationId(locId);
        rLine.setQuantityKg(new BigDecimal("10"));
        returnDoc.getLines().add(rLine);

        var lockScope = mock(WarehouseDocumentRepository.LockScope.class);
        when(lockScope.getWarehouseId()).thenReturn(whId);
        when(documents.findLockScopeByIdAndWarehouseId(returnDoc.getId(), whId))
                .thenReturn(Optional.of(lockScope));
        when(documents.findScopedForUpdate(returnDoc.getId(), whId))
                .thenReturn(Optional.of(returnDoc));
        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        var confirmedReturn = docService.confirm(whId, returnDoc.getId(), "staff");
        assertEquals(WarehouseDocument.Status.CONFIRMED, confirmedReturn.status());
        assertTrue(existingBal.isHeld(), "RETURN_IN must automatically hold returned balance for KCS");
        verify(inspections).save(argThat(i -> i.isHeld() && i.getNote().contains("RETURN_IN")));

        // 3. DISPOSAL confirms negative movement on expired & quarantined stock
        WarehouseDocument disposalDoc = new WarehouseDocument();
        disposalDoc.setWarehouseId(whId);
        disposalDoc.setType(WarehouseDocument.Type.DISPOSAL);
        disposalDoc.setStatus(WarehouseDocument.Status.DRAFT);
        disposalDoc.setNote("Xuất hủy lô hết hạn theo biên bản BB-HUY-01");
        disposalDoc.setCreatedBy("staff");
        WarehouseDocumentLine dLine = new WarehouseDocumentLine();
        dLine.setDocument(disposalDoc);
        dLine.setLotId("15");
        dLine.setLocationId(locId);
        dLine.setQuantityKg(new BigDecimal("10"));
        disposalDoc.getLines().add(dLine);

        when(documents.findLockScopeByIdAndWarehouseId(disposalDoc.getId(), whId))
                .thenReturn(Optional.of(lockScope));
        when(documents.findScopedForUpdate(disposalDoc.getId(), whId))
                .thenReturn(Optional.of(disposalDoc));

        var confirmedDisposal = docService.confirm(whId, disposalDoc.getId(), "manager");
        assertEquals(WarehouseDocument.Status.CONFIRMED, confirmedDisposal.status());
        verify(inventory)
                .change(
                        eq(whId),
                        eq(locId),
                        any(),
                        eq(new BigDecimal("-10")),
                        eq(disposalDoc.getId()),
                        eq("DISPOSAL"),
                        eq("manager"),
                        isNull());
    }

    @Test
    void manualSensorReadingRunsRealEvaluationAndNeverMarksSimulated() {
        InventoryService inventory = mock(InventoryService.class);
        WarehouseSensorDeviceRepository devices = mock(WarehouseSensorDeviceRepository.class);
        WarehouseSensorReadingRepository readings = mock(WarehouseSensorReadingRepository.class);
        WarehouseMonitoringSettingsRepository settings =
                mock(WarehouseMonitoringSettingsRepository.class);
        WarehouseMonitoringEvaluator evaluator = mock(WarehouseMonitoringEvaluator.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-11T10:00:00Z"), ZoneOffset.UTC);

        WarehouseTelemetryService telemetry =
                new WarehouseTelemetryService(
                        inventory, devices, readings, settings, evaluator, events, fixedClock);

        UUID whId = UUID.randomUUID();
        UUID zoneId = UUID.randomUUID();
        UUID deviceId = UUID.randomUUID();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A1").active(true).build();
        WarehouseSensorDevice device = new WarehouseSensorDevice();
        device.setId(deviceId);
        device.setWarehouseId(whId);
        device.setZoneId(zoneId);
        device.setName("Cảm biến phòng lạnh Z1");
        device.setActive(true);
        device.setSimulated(true); // legacy row should still behave as real sensor

        when(inventory.requireWarehouse(whId)).thenReturn(wh);
        when(devices.findByIdAndWarehouseId(deviceId, whId)).thenReturn(Optional.of(device));
        when(settings.findById(whId)).thenReturn(Optional.empty());
        when(readings.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        var view =
                telemetry.recordManual(
                        whId,
                        new ManualReadingInput(
                                deviceId,
                                new BigDecimal("14.5"),
                                new BigDecimal("88.0"),
                                null),
                        "staff");

        assertFalse(view.simulated(), "Manual reading must always be treated as real measurement");
        assertEquals(zoneId, view.zoneId());
        assertEquals(new BigDecimal("14.5"), view.temperature());
        verify(readings)
                .saveAndFlush(
                        argThat(
                                r ->
                                        whId.equals(r.getWarehouseId())
                                                && zoneId.equals(r.getZoneId())
                                                && deviceId.equals(r.getDeviceId())));
        verify(evaluator).evaluateWarehouse(whId);
        verify(events).publishEvent(new Changed(whId, "TELEMETRY"));
    }

    @Test
    void inboundWithDamagedKgAddsOnlyGoodStockClosesLotAndNotifiesFarmerWithDefectDetails() {
        InventoryService inventory = mock(InventoryService.class);
        FefoAllocationService fefo = mock(FefoAllocationService.class);
        StockReservationService reservationService = mock(StockReservationService.class);
        WarehouseDocumentRepository documents = mock(WarehouseDocumentRepository.class);
        StockMovementRepository movements = mock(StockMovementRepository.class);
        WarehouseLotQuery lots = mock(WarehouseLotQuery.class);
        StockBalanceRepository balances = mock(StockBalanceRepository.class);
        QualityInspectionRepository inspections = mock(QualityInspectionRepository.class);
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        OrderRepository orders = mock(OrderRepository.class);
        FarmerWarehouseInventoryService farmerInventory =
                mock(FarmerWarehouseInventoryService.class);
        DistributorShipmentService distributorShipments = mock(DistributorShipmentService.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);

        WarehouseDocumentService docService =
                new WarehouseDocumentService(
                        inventory,
                        fefo,
                        reservationService,
                        documents,
                        movements,
                        lots,
                        balances,
                        inspections,
                        shipments,
                        mock(ShipmentItemRepository.class),
                        orders,
                        farmerInventory,
                        distributorShipments);
        org.springframework.test.util.ReflectionTestUtils.setField(
                docService, "eventPublisher", events);

        UUID dnWhId = UUID.randomUUID();
        UUID locId = UUID.randomUUID();
        Warehouse dnWh =
                Warehouse.builder().id(dnWhId).name("Kho Lạnh Miền Trung - Đà Nẵng").active(true).build();
        StorageLocation rack =
                StorageLocation.builder().id(locId).warehouse(dnWh).code("DN-K01").name("Kệ DN1").active(true).build();
        LotSummary lot200 =
                new LotSummary(
                        "201",
                        "SKU:rau",
                        "LOT-DN-200",
                        InventoryService.today().plusDays(10),
                        new BigDecimal("200"),
                        "KG",
                        "APPROVED",
                        BigDecimal.ZERO,
                        new BigDecimal("200"),
                        "Đang vận chuyển",
                        null,
                        null,
                        "Rau Cải Xanh",
                        BigDecimal.ZERO,
                        dnWhId,
                        dnWh.getName());

        when(inventory.requireWarehouse(dnWhId)).thenReturn(dnWh);
        when(inventory.location(eq(dnWhId), eq(locId), anyBoolean())).thenReturn(rack);
        when(lots.get("201")).thenReturn(lot200);
        when(lots.lockForReceipt("201")).thenReturn(lot200);
        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(shipments.inboundCodes(any(), any(), any())).thenReturn(List.of());

        // Require defect reason when damagedKg > 0
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        docService.create(
                                dnWhId,
                                WarehouseDocument.Type.INBOUND,
                                new DocumentInput(
                                        null,
                                        null,
                                        "",
                                        List.of(
                                                new LineInput(
                                                        "201",
                                                        locId,
                                                        null,
                                                        new BigDecimal("150"),
                                                        new BigDecimal("50"),
                                                        null))),
                                "staff-dn"));

        // Valid 150 kg good + 50 kg damaged with defect reason
        var draft =
                docService.create(
                        dnWhId,
                        WarehouseDocument.Type.INBOUND,
                        new DocumentInput(
                                null,
                                null,
                                "Kiểm nhận lô từ vườn",
                                List.of(
                                        new LineInput(
                                                "201",
                                                locId,
                                                null,
                                                new BigDecimal("150"),
                                                new BigDecimal("50"),
                                                "Dập nát do vận chuyển đường dài"))),
                        "staff-dn");
        assertEquals(0, new BigDecimal("50").compareTo(draft.lines().getFirst().damagedKg()));
        assertEquals("Dập nát do vận chuyển đường dài", draft.lines().getFirst().defectReason());

        // Confirm receipt: validate against 200 kg declared, stock only receives 150 kg,
        // Farmer event reports 150/200 kg with 50 kg defective and fullyAccounted = true
        WarehouseDocument entity = new WarehouseDocument();
        entity.setWarehouseId(dnWhId);
        entity.setType(WarehouseDocument.Type.INBOUND);
        entity.setStatus(WarehouseDocument.Status.DRAFT);
        entity.setCreatedBy("staff-dn");
        WarehouseDocumentLine line = new WarehouseDocumentLine();
        line.setDocument(entity);
        line.setLotId("201");
        line.setLocationId(locId);
        line.setQuantityKg(new BigDecimal("150"));
        line.setDamagedKg(new BigDecimal("50"));
        line.setDefectReason("Dập nát do vận chuyển đường dài");
        entity.getLines().add(line);

        var scope = mock(WarehouseDocumentRepository.LockScope.class);
        when(scope.getWarehouseId()).thenReturn(dnWhId);
        when(documents.findLockScopeByIdAndWarehouseId(entity.getId(), dnWhId))
                .thenReturn(Optional.of(scope));
        when(documents.findScopedForUpdate(entity.getId(), dnWhId))
                .thenReturn(Optional.of(entity));
        when(movements.totalReceived("201"))
                .thenReturn(BigDecimal.ZERO)
                .thenReturn(new BigDecimal("150"));
        when(documents.totalConfirmedDamagedKg("201"))
                .thenReturn(BigDecimal.ZERO)
                .thenReturn(new BigDecimal("50"));

        docService.confirm(dnWhId, entity.getId(), "staff-dn");

        // Only 150 kg good stock enters inventory
        verify(inventory)
                .change(
                        eq(dnWhId),
                        eq(locId),
                        eq(lot200),
                        eq(new BigDecimal("150")),
                        eq(entity.getId()),
                        eq("INBOUND"),
                        eq("staff-dn"),
                        isNull());

        // Farmer event carries exact 150/200 kg + 50 kg damaged + reason + fullyAccounted=true
        ArgumentCaptor<WarehouseLotInboundEvent> eventCaptor =
                ArgumentCaptor.forClass(WarehouseLotInboundEvent.class);
        verify(events).publishEvent(eventCaptor.capture());
        var ev = eventCaptor.getValue();
        assertEquals(List.of("LOT-DN-200"), ev.fullyReceivedLotCodes());
        assertEquals(1, ev.lotSummaries().size());
        var sum = ev.lotSummaries().getFirst();
        assertEquals(0, new BigDecimal("200").compareTo(sum.declaredKg()));
        assertEquals(0, new BigDecimal("150").compareTo(sum.totalGoodKg()));
        assertEquals(0, new BigDecimal("50").compareTo(sum.totalDamagedKg()));
        assertEquals("Dập nát do vận chuyển đường dài", sum.defectReason());
        assertTrue(sum.fullyAccounted());
    }

    @Test
    void makerCheckerBlocksSameActorOnDisposalAndAdjustmentButAllowsSecondActorOrAdmin() {
        var inventory = mock(InventoryService.class);
        var reservations = mock(StockReservationService.class);
        var documents = mock(WarehouseDocumentRepository.class);
        var movements = mock(StockMovementRepository.class);
        var lots = mock(WarehouseLotQuery.class);
        var balances = mock(StockBalanceRepository.class);
        var inspections = mock(QualityInspectionRepository.class);
        var shipments = mock(ShipmentRepository.class);
        var orders = mock(OrderRepository.class);
        var farmer = mock(FarmerWarehouseInventoryService.class);
        var distShipments = mock(DistributorShipmentService.class);

        var docService =
                new WarehouseDocumentService(
                        inventory,
                        new FefoAllocationService(),
                        reservations,
                        documents,
                        movements,
                        lots,
                        balances,
                        inspections,
                        shipments,
                        mock(ShipmentItemRepository.class),
                        orders,
                        farmer,
                        distShipments);

        UUID whId = UUID.randomUUID();
        UUID locId = UUID.randomUUID();
        Warehouse wh = Warehouse.builder().id(whId).name("Kho A").active(true).build();
        when(inventory.requireWarehouse(whId)).thenReturn(wh);
        when(documents.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        StockBalance bal = new StockBalance();
        bal.setWarehouseId(whId);
        bal.setLocationId(locId);
        bal.setLotId("22");
        bal.setProductId("SKU:xoai");
        bal.setLotCode("LOT-22");
        bal.setExpiryDate(InventoryService.today().plusDays(5));
        bal.setQuantityKg(new BigDecimal("30"));
        bal.setVersion(1L);
        when(inventory.find(whId, locId, "22")).thenReturn(Optional.of(bal));

        // 1. DISPOSAL created by "staff"
        WarehouseDocument disposalDoc = new WarehouseDocument();
        disposalDoc.setWarehouseId(whId);
        disposalDoc.setType(WarehouseDocument.Type.DISPOSAL);
        disposalDoc.setStatus(WarehouseDocument.Status.DRAFT);
        disposalDoc.setNote("Hủy lô hư hỏng");
        disposalDoc.setCreatedBy("staff");
        WarehouseDocumentLine dLine = new WarehouseDocumentLine();
        dLine.setDocument(disposalDoc);
        dLine.setLotId("22");
        dLine.setLocationId(locId);
        dLine.setQuantityKg(new BigDecimal("5"));
        disposalDoc.getLines().add(dLine);

        var disposalScope = mock(WarehouseDocumentRepository.LockScope.class);
        when(disposalScope.getWarehouseId()).thenReturn(whId);
        when(documents.findLockScopeByIdAndWarehouseId(disposalDoc.getId(), whId))
                .thenReturn(Optional.of(disposalScope));
        when(documents.findScopedForUpdate(disposalDoc.getId(), whId))
                .thenReturn(Optional.of(disposalDoc));

        // 2. ADJUSTMENT created by "staff"
        WarehouseDocument adjustmentDoc = new WarehouseDocument();
        adjustmentDoc.setWarehouseId(whId);
        adjustmentDoc.setType(WarehouseDocument.Type.ADJUSTMENT);
        adjustmentDoc.setStatus(WarehouseDocument.Status.DRAFT);
        adjustmentDoc.setNote("Điều chỉnh sai lệch kiểm kê");
        adjustmentDoc.setCreatedBy("staff");
        WarehouseDocumentLine aLine = new WarehouseDocumentLine();
        aLine.setDocument(adjustmentDoc);
        aLine.setLotId("22");
        aLine.setLocationId(locId);
        aLine.setQuantityKg(new BigDecimal("25"));
        aLine.setExpectedKg(new BigDecimal("30"));
        aLine.setExpectedVersion(1L);
        adjustmentDoc.getLines().add(aLine);

        var adjScope = mock(WarehouseDocumentRepository.LockScope.class);
        when(adjScope.getWarehouseId()).thenReturn(whId);
        when(documents.findLockScopeByIdAndWarehouseId(adjustmentDoc.getId(), whId))
                .thenReturn(Optional.of(adjScope));
        when(documents.findScopedForUpdate(adjustmentDoc.getId(), whId))
                .thenReturn(Optional.of(adjustmentDoc));

        try {
            // Normal WAREHOUSE staff cannot self-confirm DISPOSAL or ADJUSTMENT
            SecurityContextHolder.getContext()
                    .setAuthentication(
                            new UsernamePasswordAuthenticationToken(
                                    "staff",
                                    "N/A",
                                    List.of(new SimpleGrantedAuthority("ROLE_WAREHOUSE"))));

            ConflictException disposalEx =
                    assertThrows(
                            ConflictException.class,
                            () -> docService.confirm(whId, disposalDoc.getId(), " STAFF "));
            assertTrue(disposalEx.getMessage().contains("Maker-Checker"));

            ConflictException adjEx =
                    assertThrows(
                            ConflictException.class,
                            () -> docService.confirm(whId, adjustmentDoc.getId(), "staff"));
            assertTrue(adjEx.getMessage().contains("Maker-Checker"));

            // Second actor ("manager") can confirm DISPOSAL
            SecurityContextHolder.getContext()
                    .setAuthentication(
                            new UsernamePasswordAuthenticationToken(
                                    "manager",
                                    "N/A",
                                    List.of(new SimpleGrantedAuthority("ROLE_WAREHOUSE"))));
            var confirmedDisposal = docService.confirm(whId, disposalDoc.getId(), "manager");
            assertEquals(WarehouseDocument.Status.CONFIRMED, confirmedDisposal.status());
            assertEquals("manager", confirmedDisposal.confirmedBy());

            // ROLE_ADMIN override allows self-confirming ADJUSTMENT
            SecurityContextHolder.getContext()
                    .setAuthentication(
                            new UsernamePasswordAuthenticationToken(
                                    "staff",
                                    "N/A",
                                    List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
            var confirmedAdjustment = docService.confirm(whId, adjustmentDoc.getId(), "staff");
            assertEquals(WarehouseDocument.Status.CONFIRMED, confirmedAdjustment.status());
            assertEquals("staff", confirmedAdjustment.confirmedBy());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void interWarehouseInTransitTransferAllowsDeferredDestinationShelfAndReceivesWithChosenLocation() {
        var inventory = mock(InventoryService.class);
        var reservations = mock(StockReservationService.class);
        var documents = mock(WarehouseDocumentRepository.class);
        var movements = mock(StockMovementRepository.class);
        var lots = mock(WarehouseLotQuery.class);
        var balances = mock(StockBalanceRepository.class);
        var inspections = mock(QualityInspectionRepository.class);
        var shipments = mock(ShipmentRepository.class);
        var orders = mock(OrderRepository.class);
        var farmer = mock(FarmerWarehouseInventoryService.class);
        var distShipments = mock(DistributorShipmentService.class);

        var docService =
                new WarehouseDocumentService(
                        inventory,
                        new FefoAllocationService(),
                        reservations,
                        documents,
                        movements,
                        lots,
                        balances,
                        inspections,
                        shipments,
                        mock(ShipmentItemRepository.class),
                        orders,
                        farmer,
                        distShipments);

        UUID sourceWhId = UUID.randomUUID();
        UUID targetWhId = UUID.randomUUID();
        UUID sourceLocId = UUID.randomUUID();
        UUID destLocId = UUID.randomUUID();

        Warehouse sourceWh = Warehouse.builder().id(sourceWhId).name("Kho HCM").active(true).build();
        Warehouse targetWh = Warehouse.builder().id(targetWhId).name("Kho Hà Nội").active(true).build();
        StorageLocation sourceRack =
                StorageLocation.builder().id(sourceLocId).warehouse(sourceWh).code("HCM-A1").active(true).build();
        StorageLocation destRack =
                StorageLocation.builder().id(destLocId).warehouse(targetWh).code("HN-B2").active(true).build();

        LotSummary lot =
                new LotSummary(
                        "88",
                        "SKU:thanh_long",
                        "LOT-TL-88",
                        InventoryService.today().plusDays(14),
                        new BigDecimal("500"),
                        "KG",
                        "APPROVED");

        when(inventory.requireWarehouse(sourceWhId)).thenReturn(sourceWh);
        when(inventory.requireWarehouse(targetWhId)).thenReturn(targetWh);
        when(inventory.location(sourceWhId, sourceLocId, true)).thenReturn(sourceRack);
        when(inventory.location(targetWhId, destLocId, true)).thenReturn(destRack);
        when(lots.get("88")).thenReturn(lot);

        // Non-transit transfer (direct) still requires targetLocationId
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        docService.create(
                                sourceWhId,
                                WarehouseDocument.Type.TRANSFER,
                                new DocumentInput(
                                        targetWhId,
                                        null,
                                        "Direct transfer without target shelf",
                                        List.of(new LineInput("88", sourceLocId, null, new BigDecimal("40"))),
                                        false),
                                "hcm-staff"));

        // Inter-warehouse inTransit=true allows targetLocationId = null (Least Privilege)
        ArgumentCaptor<WarehouseDocument> savedCaptor = ArgumentCaptor.forClass(WarehouseDocument.class);
        when(documents.saveAndFlush(savedCaptor.capture())).thenAnswer(inv -> inv.getArgument(0));

        var draft =
                docService.create(
                        sourceWhId,
                        WarehouseDocument.Type.TRANSFER,
                        new DocumentInput(
                                targetWhId,
                                null,
                                "Điều chuyển liên kho HCM -> HN",
                                List.of(new LineInput("88", sourceLocId, null, new BigDecimal("40"))),
                                true),
                        "hcm-staff");

        assertTrue(draft.inTransit());
        assertNull(draft.lines().getFirst().targetLocationId());
        verify(inventory, never()).location(eq(targetWhId), any(), anyBoolean());

        WarehouseDocument transferDoc = savedCaptor.getValue();
        UUID lineId = transferDoc.getLines().getFirst().getId();

        var scope = mock(WarehouseDocumentRepository.LockScope.class);
        when(scope.getWarehouseId()).thenReturn(sourceWhId);
        when(scope.getTargetWarehouseId()).thenReturn(targetWhId);
        when(documents.findLockScopeByIdAndWarehouseId(transferDoc.getId(), sourceWhId))
                .thenReturn(Optional.of(scope));
        when(documents.findScopedForUpdate(transferDoc.getId(), sourceWhId))
                .thenReturn(Optional.of(transferDoc));

        // Confirm at source warehouse transitions to IN_TRANSIT without requiring destination shelf
        var inTransitDoc = docService.confirm(sourceWhId, transferDoc.getId(), "hcm-staff");
        assertEquals(WarehouseDocument.Status.IN_TRANSIT, inTransitDoc.status());
        assertNull(inTransitDoc.lines().getFirst().targetLocationId());

        // Destination warehouse staff receives transfer
        when(documents.findLockScopeByIdAndWarehouseId(transferDoc.getId(), targetWhId))
                .thenReturn(Optional.of(scope));
        when(documents.findScopedForUpdate(transferDoc.getId(), targetWhId))
                .thenReturn(Optional.of(transferDoc));

        // Missing destination shelf when receiving throws clear error
        IllegalArgumentException missingLocEx =
                assertThrows(
                        IllegalArgumentException.class,
                        () ->
                                docService.receiveTransfer(
                                        targetWhId,
                                        transferDoc.getId(),
                                        new TransferReceiveInput(
                                                List.of(new TransferReceiveLine(lineId, new BigDecimal("40"))),
                                                "Nhận đủ"),
                                        "hn-staff"));
        assertTrue(missingLocEx.getMessage().contains("vị trí kệ"));

        // Providing targetLocationId at destination warehouse succeeds
        StockBalance sourceSnapshot = new StockBalance();
        sourceSnapshot.setWarehouseId(sourceWhId);
        sourceSnapshot.setLocationId(sourceLocId);
        sourceSnapshot.setLotId("88");
        sourceSnapshot.setProductId("SKU:thanh_long");
        sourceSnapshot.setLotCode("LOT-TL-88");
        sourceSnapshot.setExpiryDate(lot.expiryDate());
        sourceSnapshot.setQuantityKg(BigDecimal.ZERO);
        sourceSnapshot.setHeld(false);
        when(inventory.find(sourceWhId, sourceLocId, "88")).thenReturn(Optional.of(sourceSnapshot));

        StockBalance targetBalance = new StockBalance();
        targetBalance.setWarehouseId(targetWhId);
        targetBalance.setLocationId(destLocId);
        targetBalance.setLotId("88");
        targetBalance.setQuantityKg(new BigDecimal("40"));
        when(inventory.change(
                        eq(targetWhId),
                        eq(destLocId),
                        any(),
                        eq(new BigDecimal("40")),
                        eq(transferDoc.getId()),
                        eq("TRANSFER_IN"),
                        eq("hn-staff"),
                        isNull()))
                .thenReturn(targetBalance);

        var received =
                docService.receiveTransfer(
                        targetWhId,
                        transferDoc.getId(),
                        new TransferReceiveInput(
                                List.of(
                                        new TransferReceiveLine(
                                                lineId, new BigDecimal("40"), destLocId)),
                                "Đã nhập kệ HN-B2"),
                        "hn-staff");

        assertEquals(WarehouseDocument.Status.RECEIVED, received.status());
        assertEquals(destLocId, received.lines().getFirst().targetLocationId());
        verify(inventory).location(targetWhId, destLocId, true);
        verify(inventory).checkCapacity(targetWhId, destLocId, new BigDecimal("40"));
        verify(inventory)
                .change(
                        eq(targetWhId),
                        eq(destLocId),
                        any(),
                        eq(new BigDecimal("40")),
                        eq(transferDoc.getId()),
                        eq("TRANSFER_IN"),
                        eq("hn-staff"),
                        isNull());
    }
}
