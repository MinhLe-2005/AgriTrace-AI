package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.entity.StockBalance;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Automatically discounts products when their earliest available FEFO warehouse lot
 * has 0 to 10 days remaining until expiry (15% for 6-10 days, 30% for 0-5 days),
 * and restores the original basePrice once near-expiry lots sell out or expire.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ExpiryDiscountService {

    public static final int EXPIRY_DISCOUNT_THRESHOLD_DAYS = 10;
    public static final int DEEP_DISCOUNT_THRESHOLD_DAYS = 5;

    private final ProductRepository productRepository;
    private final StockBalanceRepository stockBalanceRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final InventoryService inventoryService;

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void onStartupRecalculate() {
        try {
            int changed = recalculateAllProducts();
            if (changed > 0) {
                log.info("Auto expiry discount updated {} product(s) on startup", changed);
            }
        } catch (Exception ex) {
            log.warn("Auto expiry discount startup scan skipped: {}", ex.getMessage());
        }
    }

    @Scheduled(cron = "0 5 0 * * *")
    @Transactional
    public void scheduledDailyRecalculate() {
        int changed = recalculateAllProducts();
        if (changed > 0) {
            log.info("Scheduled daily auto expiry discount updated {} product(s)", changed);
        }
    }

    @Transactional
    public int recalculateAllProducts() {
        return recalculateForDate(LocalDate.now());
    }

    @Transactional
    public Product toggleAutoExpiryDiscount(String productId, boolean enabled) {
        Product product = productRepository.findById(productId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy sản phẩm."));
        product.setAutoExpiryDiscountEnabled(enabled);
        if (product.getBasePrice() == null && product.getPrice() != null) {
            product.setBasePrice(product.getPrice());
        }
        productRepository.save(product);
        recalculateAllProducts();
        return productRepository.findById(productId).orElse(product);
    }

    @Transactional
    public int recalculateForDate(LocalDate today) {
        LocalDate evalDate = today != null ? today : LocalDate.now();
        List<Product> allProducts = productRepository.findAll();
        if (allProducts.isEmpty()) return 0;

        List<StockBalance> allBalances = stockBalanceRepository.findAll();
        Map<UUID, BalanceView> views = allBalances.isEmpty() ? Map.of() : inventoryService.lotViews(allBalances);

        // Map lotId -> HarvestLot for productId fallback matching
        Map<String, HarvestLot> lotById = new HashMap<>();
        for (HarvestLot lot : harvestLotRepository.findAll()) {
            if (lot.getId() != null) {
                lotById.put(Long.toString(lot.getId()), lot);
            }
        }

        // Index balances by product key ("SKU:<productId>" and legacy product name)
        Map<String, List<StockBalance>> balancesByProductKey = new HashMap<>();
        for (StockBalance b : allBalances) {
            if (b.getProductId() != null && !b.getProductId().isBlank()) {
                balancesByProductKey.computeIfAbsent(b.getProductId().trim(), k -> new ArrayList<>()).add(b);
            }
            HarvestLot lot = b.getLotId() != null ? lotById.get(b.getLotId()) : null;
            if (lot != null && lot.getProductId() != null && !lot.getProductId().isBlank()) {
                String skuKey = "SKU:" + lot.getProductId().trim();
                if (!skuKey.equals(b.getProductId())) {
                    balancesByProductKey.computeIfAbsent(skuKey, k -> new ArrayList<>()).add(b);
                }
            }
        }

        int updatedCount = 0;
        for (Product product : allProducts) {
            if (applyExpiryDiscountRule(product, balancesByProductKey, views, evalDate)) {
                productRepository.save(product);
                updatedCount++;
            }
        }
        return updatedCount;
    }

    private boolean applyExpiryDiscountRule(
            Product product,
            Map<String, List<StockBalance>> balancesByProductKey,
            Map<UUID, BalanceView> views,
            LocalDate evalDate
    ) {
        if (!Boolean.TRUE.equals(product.getActive())) {
            return restoreBasePriceIfNeeded(product);
        }
        if (Boolean.FALSE.equals(product.getAutoExpiryDiscountEnabled())) {
            return restoreBasePriceIfNeeded(product);
        }

        List<StockBalance> candidates = new ArrayList<>();
        if (product.getId() != null) {
            candidates.addAll(balancesByProductKey.getOrDefault("SKU:" + product.getId(), List.of()));
        }
        if (candidates.isEmpty() && product.getName() != null) {
            candidates.addAll(balancesByProductKey.getOrDefault(product.getName().trim(), List.of()));
        }

        Long minDaysLeft = null;
        for (StockBalance b : candidates) {
            if (b.isHeld()) continue;
            BalanceView view = views.get(b.getId());
            if (view == null || view.availableKg() == null || view.availableKg().doubleValue() <= 0.0) {
                continue;
            }
            LocalDate exp = b.getExpiryDate();
            if (exp == null) continue;
            long daysLeft = ChronoUnit.DAYS.between(evalDate, exp);
            if (daysLeft < 0 || daysLeft > EXPIRY_DISCOUNT_THRESHOLD_DAYS) {
                continue;
            }
            if (minDaysLeft == null || daysLeft < minDaysLeft) {
                minDaysLeft = daysLeft;
            }
        }

        if (minDaysLeft == null) {
            return restoreBasePriceIfNeeded(product);
        }

        long basePrice = resolveBasePrice(product);
        if (basePrice <= 0L) return false;

        int discountPercent = minDaysLeft <= DEEP_DISCOUNT_THRESHOLD_DAYS ? 30 : 15;
        long discountedPrice = Math.max(1000L, Math.round((basePrice * (100.0 - discountPercent) / 100.0) / 100.0) * 100L);
        String reason = minDaysLeft == 0
                ? "Xả hàng tươi trong ngày (HSD hôm nay) -" + discountPercent + "%"
                : "Tự động giảm " + discountPercent + "% (lô cận HSD còn " + minDaysLeft + " ngày)";

        boolean changed = !Long.valueOf(basePrice).equals(product.getBasePrice())
                || !Long.valueOf(discountedPrice).equals(product.getPrice())
                || !Integer.valueOf(discountPercent).equals(product.getExpiryDiscountPercent())
                || !reason.equals(product.getExpiryDiscountReason());

        if (!changed) return false;

        product.setBasePrice(basePrice);
        if (product.getOldPrice() == null || product.getOldPrice() < basePrice) {
            product.setOldPrice(basePrice);
        }
        product.setPrice(discountedPrice);
        product.setExpiryDiscountPercent(discountPercent);
        product.setExpiryDiscountReason(reason);
        return true;
    }

    private boolean restoreBasePriceIfNeeded(Product product) {
        Integer currentDiscount = product.getExpiryDiscountPercent();
        if (currentDiscount == null || currentDiscount <= 0) {
            return false;
        }
        long basePrice = resolveBasePrice(product);
        if (basePrice > 0L) {
            product.setPrice(basePrice);
        }
        product.setExpiryDiscountPercent(0);
        product.setExpiryDiscountReason(null);
        return true;
    }

    private static long resolveBasePrice(Product product) {
        if (product.getBasePrice() != null && product.getBasePrice() > 0L) {
            return product.getBasePrice();
        }
        if (product.getOldPrice() != null && product.getOldPrice() > 0L && product.getPrice() != null
                && product.getOldPrice() > product.getPrice()) {
            return product.getOldPrice();
        }
        return product.getPrice() != null ? product.getPrice() : 0L;
    }
}
