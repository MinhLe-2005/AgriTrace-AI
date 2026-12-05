package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.StockReservation;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockReservationRepository;
import com.example.myfullstackapp.repository.WarehouseOrderQuery;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WarehouseOrderAllocationTest {
    private final InventoryService inventory = mock(InventoryService.class);
    private final StockReservationRepository reservations = mock(StockReservationRepository.class);
    private final StockBalanceRepository balances = mock(StockBalanceRepository.class);
    private final WarehouseOrderQuery orders = mock(WarehouseOrderQuery.class);
    private final FarmerWarehouseInventoryService farmer = mock(FarmerWarehouseInventoryService.class);
    private final StockReservationService service = new StockReservationService(inventory,
            new FefoAllocationService(), reservations, orders, balances, farmer, mock(ApplicationEventPublisher.class));

    @Test
    void checkoutHoldsEarliestUsableLotsAcrossWarehouses() {
        var booked = Order.builder().id(42L).orderCode("ORDER-42").build();
        UUID near = UUID.randomUUID();
        UUID far = UUID.randomUUID();
        var held = balance(near, "1", 1, "8", "0", true);
        var first = balance(near, "2", 2, "8", "4", false);
        var next = balance(far, "3", 3, "8", "8", false);
        var warehouses = List.of(productAt(near), productAt(far));
        when(orders.products(42L)).thenReturn(List.of("Rau"));
        when(balances.warehousesForProducts(List.of("Rau"))).thenReturn(warehouses);
        when(inventory.nonZeroViews(near, null)).thenReturn(List.of(held, first));
        when(inventory.nonZeroViews(far, null)).thenReturn(List.of(next));
        when(orders.demandKg(any(UUID.class), eq(42L), eq("Rau"))).thenReturn(new BigDecimal("6"));

        assertEquals("LOT-2", service.reserveNewOrder(booked).orElseThrow());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<StockReservation>> captured = ArgumentCaptor.forClass(List.class);
        verify(reservations).saveAllAndFlush(captured.capture());
        assertEquals(2, captured.getValue().size());
        assertAllocation(captured.getValue(), near, first.id(), "4");
        assertAllocation(captured.getValue(), far, next.id(), "2");
        verify(farmer).syncHarvestLotsFromWarehouse(Set.of("2", "3"));
        verifyNoMoreInteractions(farmer);
    }

    @Test
    void checkoutRecordsPerItemLotCodesAndSupportsFarmFallbackOnlyWhenUntouchedByWarehouse() {
        var item = com.example.myfullstackapp.entity.OrderItem.builder()
                .name("Rau").qty("6 kg").price(120_000L).build();
        var booked = Order.builder().id(42L).orderCode("ORDER-42").items(List.of(item)).build();
        UUID near = UUID.randomUUID();
        UUID far = UUID.randomUUID();
        var first = balance(near, "2", 2, "8", "4", false);
        var next = balance(far, "3", 3, "8", "8", false);
        var warehouses = List.of(productAt(near), productAt(far));
        when(orders.products(42L)).thenReturn(List.of("Rau"));
        when(balances.warehousesForProducts(List.of("Rau"))).thenReturn(warehouses);
        when(inventory.nonZeroViews(near, null)).thenReturn(List.of(first));
        when(inventory.nonZeroViews(far, null)).thenReturn(List.of(next));
        when(orders.demandKg(any(UUID.class), eq(42L), eq("Rau"))).thenReturn(new BigDecimal("6"));

        service.reserveNewOrder(booked);
        assertEquals("LOT-2 (4 kg) · LOT-3 (2 kg)", item.getLotCodes());

        // Farm-only sample product skips warehouse reservation when fallbackFarmStock is enabled
        var farmService = new StockReservationService(inventory, new FefoAllocationService(),
                reservations, orders, balances, farmer, mock(ApplicationEventPublisher.class));
        farmService.setFallbackFarmStock(true);
        var farmOrder = Order.builder().id(99L).orderCode("ORDER-FARM").build();
        when(orders.products(99L)).thenReturn(List.of("SKU:demo_cam"));
        when(balances.warehousesForProducts(List.of("SKU:demo_cam"))).thenReturn(List.of());
        assertTrue(farmService.reserveNewOrder(farmOrder).isEmpty());
    }

    @Test
    void weightServiceConvertsEmbeddedContainerUnitsAndProductUnitWeightFallback() {
        var conversions = mock(com.example.myfullstackapp.repository.WarehouseUnitConversionRepository.class);
        var weightService = new WarehouseWeightService(conversions, inventory);

        assertEquals(0, new BigDecimal("1.5").compareTo(
                weightService.toKg("SKU:dau_tay", new BigDecimal("3"), "hộp 500g")));
        assertEquals(0, new BigDecimal("0.9").compareTo(
                weightService.toKg("SKU:cai_xanh", new BigDecimal("3"), "bó 300g")));
    }

    @Test
    void checkoutRejectsShortageWithoutAnyPhysicalReservation() {
        var booked = Order.builder().id(42L).orderCode("ORDER-42").build();
        UUID warehouse = UUID.randomUUID();
        var warehouses = List.of(productAt(warehouse));
        when(orders.products(42L)).thenReturn(List.of("Rau"));
        when(balances.warehousesForProducts(List.of("Rau"))).thenReturn(warehouses);
        when(inventory.nonZeroViews(warehouse, null))
                .thenReturn(List.of(balance(warehouse, "1", 3, "10", "3", false)));
        when(orders.demandKg(warehouse, 42L, "Rau")).thenReturn(new BigDecimal("4"));

        assertThrows(ConflictException.class, () -> service.reserveNewOrder(booked));
        verifyNoInteractions(reservations, farmer);
    }

    private StockBalanceRepository.ProductWarehouse productAt(UUID warehouse) {
        var row = mock(StockBalanceRepository.ProductWarehouse.class);
        when(row.getProductId()).thenReturn("Rau");
        when(row.getWarehouseId()).thenReturn(warehouse);
        return row;
    }

    private BalanceView balance(UUID warehouse, String lot, int days, String quantity, String available, boolean held) {
        BigDecimal onHand = new BigDecimal(quantity);
        BigDecimal free = new BigDecimal(available);
        return new BalanceView(UUID.randomUUID(), warehouse, UUID.randomUUID(), lot, "Rau", "LOT-" + lot,
                InventoryService.today().plusDays(days), onHand, held ? BigDecimal.ZERO : onHand.subtract(free),
                free, held, Instant.now());
    }

    private void assertAllocation(List<StockReservation> values, UUID warehouse, UUID balance, String kg) {
        var reservation = values.stream().filter(value -> warehouse.equals(value.getWarehouseId()))
                .findFirst().orElseThrow();
        assertEquals(42L, reservation.getOrderId());
        assertEquals(1, reservation.getLines().size());
        assertEquals(balance, reservation.getLines().getFirst().getBalanceId());
        assertEquals(new BigDecimal(kg), reservation.getLines().getFirst().getQuantityKg());
    }
}
