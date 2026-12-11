package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.entity.StockBalance;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ExpiryDiscountServiceTest {

    @Mock
    private ProductRepository productRepository;

    @Mock
    private StockBalanceRepository stockBalanceRepository;

    @Mock
    private HarvestLotRepository harvestLotRepository;

    @Mock
    private InventoryService inventoryService;

    private ExpiryDiscountService buildService() {
        return new ExpiryDiscountService(productRepository, stockBalanceRepository, harvestLotRepository, inventoryService);
    }

    @Test
    void applies15PercentThen30PercentFromBasePriceAndRestoresWhenFresh() {
        LocalDate dec10 = LocalDate.of(2026, 12, 10);
        UUID balId = UUID.randomUUID();
        UUID whId = UUID.randomUUID();

        Product tomato = Product.builder()
                .id("p-tomato")
                .name("Cà Chua Bi Cherry")
                .price(100_000L)
                .oldPrice(100_000L)
                .unit("kg")
                .active(true)
                .autoExpiryDiscountEnabled(true)
                .build();

        StockBalance balance = new StockBalance();
        balance.setId(balId);
        balance.setWarehouseId(whId);
        balance.setProductId("SKU:p-tomato");
        balance.setLotId("101");
        balance.setQuantityKg(new BigDecimal("50"));
        balance.setHeld(false);
        balance.setExpiryDate(dec10.plusDays(8)); // 8 days remaining -> 15% discount

        when(productRepository.findAll()).thenReturn(List.of(tomato));
        when(harvestLotRepository.findAll()).thenReturn(List.of());
        when(stockBalanceRepository.findAll()).thenReturn(List.of(balance));
        when(inventoryService.lotViews(List.of(balance))).thenReturn(Map.of(
                balId,
                new BalanceView(
                        balId, whId, UUID.randomUUID(), "101", "SKU:p-tomato", "LOT-101",
                        dec10.plusDays(8), new BigDecimal("50"), BigDecimal.ZERO, new BigDecimal("50"),
                        false, Instant.now()
                )
        ));

        ExpiryDiscountService service = buildService();
        int updated = service.recalculateForDate(dec10);
        assertEquals(1, updated);
        assertEquals(100_000L, tomato.getBasePrice());
        assertEquals(85_000L, tomato.getPrice());
        assertEquals(15, tomato.getExpiryDiscountPercent());

        // Move closer: 3 days remaining -> 30% discount calculated from basePrice (70,000, not 85,000 * 0.7)
        balance.setExpiryDate(dec10.plusDays(3));
        when(inventoryService.lotViews(List.of(balance))).thenReturn(Map.of(
                balId,
                new BalanceView(
                        balId, whId, UUID.randomUUID(), "101", "SKU:p-tomato", "LOT-101",
                        dec10.plusDays(3), new BigDecimal("50"), BigDecimal.ZERO, new BigDecimal("50"),
                        false, Instant.now()
                )
        ));
        updated = service.recalculateForDate(dec10);
        assertEquals(1, updated);
        assertEquals(70_000L, tomato.getPrice());
        assertEquals(30, tomato.getExpiryDiscountPercent());

        // Fresh replacement lot (20 days remaining) -> restores basePrice 100,000
        balance.setExpiryDate(dec10.plusDays(20));
        when(inventoryService.lotViews(List.of(balance))).thenReturn(Map.of(
                balId,
                new BalanceView(
                        balId, whId, UUID.randomUUID(), "101", "SKU:p-tomato", "LOT-101",
                        dec10.plusDays(20), new BigDecimal("50"), BigDecimal.ZERO, new BigDecimal("50"),
                        false, Instant.now()
                )
        ));
        updated = service.recalculateForDate(dec10);
        assertEquals(1, updated);
        assertEquals(100_000L, tomato.getPrice());
        assertEquals(0, tomato.getExpiryDiscountPercent());
        assertNull(tomato.getExpiryDiscountReason());
    }

    @Test
    void skipsHeldExpiredOrDisabledProducts() {
        LocalDate dec10 = LocalDate.of(2026, 12, 10);
        UUID balId = UUID.randomUUID();
        UUID whId = UUID.randomUUID();

        Product kale = Product.builder()
                .id("p-kale")
                .name("Cải Kale")
                .price(60_000L)
                .oldPrice(60_000L)
                .unit("kg")
                .active(true)
                .autoExpiryDiscountEnabled(true)
                .build();

        StockBalance heldBalance = new StockBalance();
        heldBalance.setId(balId);
        heldBalance.setWarehouseId(whId);
        heldBalance.setProductId("SKU:p-kale");
        heldBalance.setLotId("202");
        heldBalance.setQuantityKg(new BigDecimal("40"));
        heldBalance.setHeld(true);
        heldBalance.setExpiryDate(dec10.plusDays(4));

        when(productRepository.findAll()).thenReturn(List.of(kale));
        when(harvestLotRepository.findAll()).thenReturn(List.of());
        when(stockBalanceRepository.findAll()).thenReturn(List.of(heldBalance));
        when(inventoryService.lotViews(List.of(heldBalance))).thenReturn(Map.of(
                balId,
                new BalanceView(
                        balId, whId, UUID.randomUUID(), "202", "SKU:p-kale", "LOT-202",
                        dec10.plusDays(4), new BigDecimal("40"), BigDecimal.ZERO, BigDecimal.ZERO,
                        true, Instant.now()
                )
        ));

        int updated = buildService().recalculateForDate(dec10);
        assertEquals(0, updated);
        assertEquals(60_000L, kale.getPrice());
    }
}
