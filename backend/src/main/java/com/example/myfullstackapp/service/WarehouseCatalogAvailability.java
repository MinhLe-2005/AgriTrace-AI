package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.exception.WarehouseIntegrationException;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class WarehouseCatalogAvailability {
    private final StockBalanceRepository balances;
    private final InventoryService inventory;
    private final WarehouseWeightService weights;
    private final ProductRepository catalog;

    // Mặc định tắt fallback tồn tại vườn để gian hàng luôn đối chiếu đúng tồn kho thực tế trong Warehouse
    @org.springframework.beans.factory.annotation.Value("${app.catalog.fallback-farm-stock:false}")
    private boolean fallbackFarmStock = false;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<Product> apply(List<Product> products) {
        if (products.isEmpty()) return products;
        var keys = new java.util.HashSet<String>();
        Map<String, String> aliases = new HashMap<>();
        Map<String, Long> nameCounts = new HashMap<>();
        for (Product product : products) {
            keys.add("SKU:" + product.getId());
            if (!product.getName().startsWith("SKU:") && nameCounts.computeIfAbsent(product.getName(), catalog::countByName) == 1) {
                keys.add(product.getName());
                aliases.put(product.getId(), product.getName());
            }
        }
        var rows = balances.findByProductIdIn(keys);
        var warehouseManagedKeys = new java.util.HashSet<String>();
        rows.forEach(row -> warehouseManagedKeys.add(row.getProductId()));
        Map<String, BigDecimal> available = new HashMap<>();
        inventory.lotViews(rows).values().forEach(row ->
                available.merge(row.productId(), row.availableKg(), BigDecimal::add));
        for (Product product : products) {
            String key = "SKU:" + product.getId();
            String alias = aliases.get(product.getId());
            boolean managedInWarehouse = warehouseManagedKeys.contains(key)
                    || (alias != null && warehouseManagedKeys.contains(alias));
            if (!managedInWarehouse && fallbackFarmStock) {
                product.setWarehouseStockLeft(null);
                product.setStockSource("FARM");
                continue;
            }
            product.setStockSource("WAREHOUSE");
            BigDecimal kg = available.getOrDefault(key, BigDecimal.ZERO)
                    .add(alias == null ? BigDecimal.ZERO : available.getOrDefault(alias, BigDecimal.ZERO));
            if (kg.signum() == 0) {
                product.setWarehouseStockLeft(0);
                continue;
            }
            try {
                BigDecimal unitKg = weights.toKg(key, alias, BigDecimal.ONE, product.getUnit());
                int units = unitKg.signum() <= 0 ? 0 : kg.divideToIntegralValue(unitKg)
                        .min(BigDecimal.valueOf(Integer.MAX_VALUE)).intValueExact();
                product.setWarehouseStockLeft(units);
            } catch (WarehouseIntegrationException unavailableConversion) {
                product.setWarehouseStockLeft(0);
            }
        }
        return products;
    }
}
