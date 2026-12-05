package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.entity.WarehouseUnitConversion;
import com.example.myfullstackapp.exception.WarehouseIntegrationException;
import com.example.myfullstackapp.repository.WarehouseUnitConversionRepository;

import lombok.RequiredArgsConstructor;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class WarehouseWeightService {
    private static final Pattern PACKAGE_SIZE = Pattern.compile("^(\\d+(?:[.,]\\d+)?)\\s*(\\D.*)$");
    private static final Pattern CONTAINER_WEIGHT =
            Pattern.compile("^[\\p{L}]+\\s+(\\d+(?:[.,]\\d+)?)\\s*(kg|g|gam|t|ton|tonne|tấn)$");
    private final WarehouseUnitConversionRepository conversions;
    private final InventoryService inventory;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.ProductRepository productRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.WarehouseRepository warehouseRepository;

    public BigDecimal toKg(String product, BigDecimal count, String unit) {
        return toKg(product, null, count, unit);
    }

    public BigDecimal toKg(String product, String legacyName, BigDecimal count, String unit) {
        String normalized = normalize(unit);
        var size = PACKAGE_SIZE.matcher(normalized);
        if (size.matches()) {
            count = count.multiply(new BigDecimal(size.group(1).replace(',', '.')));
            normalized = size.group(2).trim();
        } else {
            var container = CONTAINER_WEIGHT.matcher(normalized);
            if (container.matches()) {
                count = count.multiply(new BigDecimal(container.group(1).replace(',', '.')));
                normalized = container.group(2).trim();
            }
        }
        String measurement = normalized;
        return switch (normalized) {
            case "kg" -> count;
            case "g", "gam" -> count.divide(new BigDecimal("1000"), 6, RoundingMode.HALF_UP);
            case "t", "ton", "tonne", "tấn" -> count.multiply(new BigDecimal("1000"));
            default ->
                    count.multiply(
                            conversions
                                    .findByProductKeyAndUnit(product, measurement)
                                    .or(() -> legacyName == null ? Optional.empty()
                                            : conversions.findByProductKeyAndUnit(legacyName, measurement))
                                    .map(WarehouseUnitConversion::getKgPerUnit)
                                    .or(() -> resolveProductUnitWeightKg(product, legacyName))
                                    .orElseThrow(
                                            () ->
                                                    new WarehouseIntegrationException(
                                                            "Configure a measured KG conversion for"
                                                                    + " "
                                                                    + product
                                                                    + " / "
                                                            + measurement
                                                                    + " before reserving this"
                                                                    + " order")));
        };
    }

    private Optional<BigDecimal> resolveProductUnitWeightKg(String productKey, String legacyName) {
        if (productRepository == null) return Optional.empty();
        if (productKey != null && productKey.startsWith("SKU:")) {
            String id = productKey.substring(4).trim();
            var found = productRepository.findById(id)
                    .map(com.example.myfullstackapp.entity.Product::getUnitWeightKg)
                    .filter(w -> w != null && w > 0)
                    .map(BigDecimal::valueOf);
            if (found.isPresent()) return found;
        }
        String candidateName = legacyName != null && !legacyName.isBlank() ? legacyName : productKey;
        if (candidateName != null && !candidateName.startsWith("SKU:")
                && productRepository.countByName(candidateName) == 1) {
            return productRepository.findByActiveTrue().stream()
                    .filter(p -> candidateName.equalsIgnoreCase(p.getName()))
                    .map(com.example.myfullstackapp.entity.Product::getUnitWeightKg)
                    .filter(w -> w != null && w > 0)
                    .map(BigDecimal::valueOf)
                    .findFirst();
        }
        return Optional.empty();
    }

    @Transactional
    public void syncFromProduct(com.example.myfullstackapp.entity.Product product, String actor) {
        if (product == null || product.getId() == null || product.getUnit() == null
                || product.getUnitWeightKg() == null || product.getUnitWeightKg() <= 0) {
            return;
        }
        String normalized = normalize(product.getUnit());
        if (Set.of("kg", "g", "gam", "t", "ton", "tonne", "tấn").contains(normalized)
                || PACKAGE_SIZE.matcher(normalized).matches()
                || CONTAINER_WEIGHT.matcher(normalized).matches()) {
            return;
        }
        if (warehouseRepository == null) return;
        var targetWarehouse = warehouseRepository.findAll().stream()
                .filter(com.example.myfullstackapp.entity.Warehouse::isActive)
                .findFirst();
        if (targetWarehouse.isEmpty()) return;
        String key = "SKU:" + product.getId().trim();
        BigDecimal kgPerUnit = BigDecimal.valueOf(product.getUnitWeightKg()).setScale(6, RoundingMode.HALF_UP);
        var conversion = conversions.findByProductKeyAndUnit(key, normalized)
                .orElseGet(WarehouseUnitConversion::new);
        conversion.setWarehouseId(targetWarehouse.get().getId());
        conversion.setProductKey(key);
        conversion.setUnit(normalized);
        conversion.setKgPerUnit(kgPerUnit);
        conversion.setUpdatedBy(actor != null && !actor.isBlank() ? actor : "farmer-catalog");
        conversion.setUpdatedAt(Instant.now());
        conversions.saveAndFlush(conversion);
    }

    private String normalize(String unit) {
        if (unit == null || unit.isBlank())
            throw new WarehouseIntegrationException("Commercial unit is missing");
        return Normalizer.normalize(unit.trim(), Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
    }

    @Transactional
    public UnitConversionView save(UUID warehouseId, UnitConversionInput input, String actor) {
        inventory.lock(warehouseId, null);
        String unit = normalize(input.unit());
        if (Set.of("kg", "g", "gam", "t", "ton", "tonne", "tấn").contains(unit))
            throw new IllegalArgumentException("Standard weight units have fixed conversions");
        var conversion =
                conversions
                        .findByProductKeyAndUnit(input.productId().trim(), unit)
                        .orElseGet(WarehouseUnitConversion::new);
        conversion.setWarehouseId(warehouseId);
        conversion.setProductKey(input.productId().trim());
        conversion.setUnit(unit);
        conversion.setKgPerUnit(input.kgPerUnit());
        conversion.setUpdatedBy(actor);
        conversion.setUpdatedAt(Instant.now());
        return view(conversions.saveAndFlush(conversion));
    }

    @Transactional(readOnly = true)
    public List<UnitConversionView> list(UUID warehouseId) {
        inventory.requireWarehouse(warehouseId);
        return conversions.findAllByOrderByProductKeyAscUnitAsc().stream().map(this::view).toList();
    }

    private UnitConversionView view(WarehouseUnitConversion u) {
        return new UnitConversionView(
                u.getProductKey(),
                u.getUnit(),
                u.getKgPerUnit(),
                u.getUpdatedBy(),
                u.getUpdatedAt());
    }
}
