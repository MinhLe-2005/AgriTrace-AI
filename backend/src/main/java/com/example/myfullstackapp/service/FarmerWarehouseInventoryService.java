package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.FarmerStockMovement;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.repository.FarmerStockMovementRepository;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class FarmerWarehouseInventoryService {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final HarvestLotRepository harvestLotRepository;
    private final ProductRepository productRepository;
    private final FarmerStockMovementRepository farmerStockMovementRepository;
    private final FarmerBatchEventStream batchEventStream;

    public record InventorySummary(
            int totalLotsInWarehouse,
            int totalProducts,
            double totalQuantityKg,
            double totalAvailableKg,
            double totalReservedKg,
            int lowStockProductsCount,
            int expiringSoonCount
    ) {}

    public record ProductInventoryItem(
            String productName,
            String unit,
            String farmCode,
            String farmName,
            double totalQuantityKg,
            double totalAvailableKg,
            double totalReservedKg,
            int lotCount,
            LocalDate nearestExpiryDate,
            Integer storefrontStockLeft,
            String stockStatus
    ) {}

    public record LotInventoryItem(
            UUID balanceId,
            UUID warehouseId,
            String warehouseName,
            String locationCode,
            String locationName,
            String lotId,
            String lotCode,
            String productName,
            String farmCode,
            String farmName,
            double quantityKg,
            double reservedKg,
            double availableKg,
            LocalDate expiryDate,
            long daysUntilExpiry,
            boolean held,
            Instant receivedAt,
            String status
    ) {}

    public record MovementItem(
            UUID id,
            String type,
            String lotId,
            String lotCode,
            String productName,
            String warehouseName,
            double deltaKg,
            double balanceAfterKg,
            String actor,
            Instant occurredAt
    ) {}

    public record FarmerWarehouseInventoryResponse(
            InventorySummary summary,
            List<ProductInventoryItem> products,
            List<LotInventoryItem> lots,
            List<MovementItem> recentMovements
    ) {}

    /**
     * Reads Farmer's warehouse inventory strictly from database harvest lots (agri_harvest_lots)
     * that have entered warehouse ("Đã nhập kho đích" / "Đã giao kho"), along with their remaining
     * stock after customer orders (agri_farmer_stock_movements).
     */
    @Transactional(readOnly = true)
    public FarmerWarehouseInventoryResponse getInventoryForFarmer(String ownerId, String farmCode) {
        List<HarvestLot> ownerLots = harvestLotRepository.findAllByOrderByCreatedAtDesc();
        if (ownerId != null && !ownerId.isBlank()) {
            ownerLots = ownerLots.stream()
                    .filter(l -> l.getOwnerId() != null && l.getOwnerId().equalsIgnoreCase(ownerId.trim()))
                    .toList();
        }
        if (farmCode != null && !farmCode.isBlank()) {
            String cleanFarm = farmCode.trim().toLowerCase(Locale.ROOT);
            ownerLots = ownerLots.stream()
                    .filter(l -> (l.getFarmCode() != null && l.getFarmCode().equalsIgnoreCase(cleanFarm))
                            || (l.getFarmName() != null && l.getFarmName().toLowerCase(Locale.ROOT).contains(cleanFarm)))
                    .toList();
        }

        List<HarvestLot> inWarehouseLots = ownerLots.stream()
                .filter(FarmerWarehouseInventoryService::isLotInWarehouse)
                .toList();

        List<Product> ownerProducts = productRepository.findAll().stream()
                .filter(p -> ownerId == null || ownerId.isBlank()
                        || (p.getOwnerId() != null && p.getOwnerId().equalsIgnoreCase(ownerId.trim())))
                .filter(p -> farmCode == null || farmCode.isBlank()
                        || (p.getFarmCode() != null && p.getFarmCode().equalsIgnoreCase(farmCode.trim())))
                .toList();

        Map<String, Product> productByNameLower = new LinkedHashMap<>();
        for (Product p : ownerProducts) {
            if (p.getName() != null) {
                productByNameLower.putIfAbsent(p.getName().trim().toLowerCase(Locale.ROOT), p);
            }
        }

        LocalDate today = LocalDate.now(VN_ZONE);
        List<LotInventoryItem> lotItems = new ArrayList<>();
        Map<String, List<LotInventoryItem>> groupedByProduct = new LinkedHashMap<>();
        List<Long> inWarehouseLotIds = new ArrayList<>();

        int expiringSoonCount = 0;
        double totalInitialQty = 0.0;
        double totalAvailableQty = 0.0;
        double totalSoldQty = 0.0;

        for (HarvestLot lot : inWarehouseLots) {
            double initialKg = round2(parseOrderQuantity(lot.getQty()).doubleValue());
            double remainingKg = lot.getRemainingQty() != null
                    ? round2(Math.max(0.0, lot.getRemainingQty()))
                    : initialKg;
            double soldKg = round2(Math.max(0.0, initialKg - remainingKg));

            LocalDate expiry = parseDate(lot.getExpiryDate());
            long daysLeft = expiry != null ? ChronoUnit.DAYS.between(today, expiry) : 30L;

            String status;
            if (remainingKg <= 0.001) {
                status = "OUT_OF_STOCK";
            } else if (daysLeft < 0) {
                status = "EXPIRED";
            } else if (daysLeft <= 5) {
                status = "EXPIRING_SOON";
                expiringSoonCount++;
            } else if (remainingKg < 50.0) {
                status = "LOW_STOCK";
            } else {
                status = "IN_STOCK";
            }

            if (lot.getId() != null) {
                inWarehouseLotIds.add(lot.getId());
            }

            totalInitialQty += initialKg;
            totalAvailableQty += remainingKg;
            totalSoldQty += soldKg;

            String productName = lot.getProduct() != null ? lot.getProduct().trim() : "Nông sản";
            String fCode = lot.getFarmCode() != null ? lot.getFarmCode() : "";
            String fName = lot.getFarmName() != null ? lot.getFarmName() : "";
            String destWarehouse = lot.getTransportDestination() != null && !lot.getTransportDestination().isBlank()
                    ? lot.getTransportDestination().trim()
                    : "Kho phân phối AgriTrace";
            Instant receivedAt = lot.getCreatedAt() != null
                    ? lot.getCreatedAt().atZone(VN_ZONE).toInstant()
                    : Instant.now();

            UUID lotUuid = UUID.nameUUIDFromBytes(("HARVEST-LOT-" + lot.getId()).getBytes(StandardCharsets.UTF_8));

            LotInventoryItem item = new LotInventoryItem(
                    lotUuid,
                    lotUuid,
                    destWarehouse,
                    fCode.isBlank() ? lot.getCode() : fCode,
                    lot.getTransportStatus() != null ? lot.getTransportStatus() : "Đã nhập kho đích",
                    lot.getId() != null ? Long.toString(lot.getId()) : lot.getCode(),
                    lot.getCode(),
                    productName,
                    fCode,
                    fName,
                    initialKg,
                    soldKg,
                    remainingKg,
                    expiry,
                    daysLeft,
                    false,
                    receivedAt,
                    status
            );
            lotItems.add(item);

            String pKey = productName.toLowerCase(Locale.ROOT);
            groupedByProduct.computeIfAbsent(pKey, k -> new ArrayList<>()).add(item);
        }

        // Sort lots FEFO (earliest expiry date first, nulls last)
        lotItems.sort(Comparator
                .comparing(LotInventoryItem::expiryDate, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(LotInventoryItem::lotCode, Comparator.nullsLast(Comparator.naturalOrder())));

        List<ProductInventoryItem> productItems = new ArrayList<>();
        int lowStockCount = 0;

        for (Map.Entry<String, List<LotInventoryItem>> entry : groupedByProduct.entrySet()) {
            List<LotInventoryItem> pLots = entry.getValue();
            String displayName = pLots.get(0).productName();
            Product matchingProduct = findMatchingProduct(displayName, pLots, ownerProducts, productByNameLower);
            String unit = matchingProduct != null && matchingProduct.getUnit() != null ? matchingProduct.getUnit() : "kg";
            String fCode = pLots.get(0).farmCode();
            String fName = pLots.get(0).farmName();

            double pInitial = round2(pLots.stream().mapToDouble(LotInventoryItem::quantityKg).sum());
            double pAvail = round2(pLots.stream().mapToDouble(LotInventoryItem::availableKg).sum());
            double pSold = round2(pLots.stream().mapToDouble(LotInventoryItem::reservedKg).sum());
            int activeLotCount = (int) pLots.stream().filter(l -> l.availableKg() > 0).count();
            LocalDate nearestExpiry = pLots.stream()
                    .filter(l -> l.availableKg() > 0 && l.expiryDate() != null)
                    .map(LotInventoryItem::expiryDate)
                    .min(LocalDate::compareTo)
                    .orElse(null);

            String pStatus;
            if (pAvail <= 0.001) {
                pStatus = "OUT_OF_STOCK";
                lowStockCount++;
            } else if (pAvail < 50.0) {
                pStatus = "LOW_STOCK";
                lowStockCount++;
            } else {
                pStatus = "IN_STOCK";
            }

            productItems.add(new ProductInventoryItem(
                    displayName,
                    unit,
                    fCode,
                    fName,
                    pInitial,
                    pAvail,
                    pSold,
                    activeLotCount,
                    nearestExpiry,
                    matchingProduct != null ? matchingProduct.getStockLeft() : null,
                    pStatus
            ));
        }

        productItems.sort(Comparator.comparingDouble(ProductInventoryItem::totalAvailableKg).reversed());

        List<MovementItem> movementItems = new ArrayList<>();
        if (!inWarehouseLotIds.isEmpty()) {
            for (FarmerStockMovement m : farmerStockMovementRepository.findTop50ByLotIdInOrderByOccurredAtDesc(inWarehouseLotIds)) {
                movementItems.add(new MovementItem(
                        m.getId(),
                        m.getType(),
                        Long.toString(m.getLotId()),
                        m.getLotCode(),
                        m.getProductName(),
                        m.getWarehouseName() != null ? m.getWarehouseName() : "Kho phân phối AgriTrace",
                        round2(m.getDeltaKg()),
                        round2(m.getBalanceAfterKg()),
                        m.getActor(),
                        m.getOccurredAt()
                ));
            }
        }
        // Include baseline INBOUND entries from agri_harvest_lots so initial warehouse receipt is visible
        for (LotInventoryItem lot : lotItems) {
            if (lot.quantityKg() > 0) {
                movementItems.add(new MovementItem(
                        UUID.nameUUIDFromBytes(("INBOUND-" + lot.lotId()).getBytes(StandardCharsets.UTF_8)),
                        "INBOUND",
                        lot.lotId(),
                        lot.lotCode(),
                        lot.productName(),
                        lot.warehouseName(),
                        lot.quantityKg(),
                        lot.quantityKg(),
                        lot.locationName(),
                        lot.receivedAt()
                ));
            }
        }
        movementItems.sort(Comparator.comparing(MovementItem::occurredAt, Comparator.nullsLast(Comparator.reverseOrder())));
        if (movementItems.size() > 50) {
            movementItems = movementItems.subList(0, 50);
        }

        InventorySummary summary = new InventorySummary(
                (int) lotItems.stream().filter(l -> l.availableKg() > 0).count(),
                productItems.size(),
                round2(totalInitialQty),
                round2(totalAvailableQty),
                round2(totalSoldQty),
                lowStockCount,
                expiringSoonCount
        );

        return new FarmerWarehouseInventoryResponse(summary, productItems, lotItems, movementItems);
    }

    /**
     * Deducts stock directly from in-warehouse HarvestLots (agri_harvest_lots) using FEFO
     * when a customer places an order, and persists movement history in agri_farmer_stock_movements.
     */
    @Transactional
    public Optional<String> deductFromWarehouseOnOrder(
            String orderCode,
            String productName,
            String qtyStr,
            String customerEmail
    ) {
        if (productName == null || productName.isBlank()) return Optional.empty();
        double remainingToDeduct = parseOrderQuantity(qtyStr).doubleValue();
        if (remainingToDeduct <= 0) return Optional.empty();

        List<Product> allProducts = productRepository.findAll();
        Product orderedProduct = allProducts.stream()
                .filter(p -> p.getName() != null && p.getName().equalsIgnoreCase(productName.trim()))
                .findFirst()
                .orElse(null);

        List<HarvestLot> candidates = harvestLotRepository.findAllByOrderByCreatedAtDesc().stream()
                .filter(FarmerWarehouseInventoryService::isLotInWarehouse)
                .filter(lot -> matchesLotAndProduct(lot, productName, orderedProduct))
                .filter(lot -> effectiveRemaining(lot) > 0)
                .sorted(Comparator
                        .comparing((HarvestLot l) -> parseDate(l.getExpiryDate()), Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(HarvestLot::getCreatedAt, Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();

        if (candidates.isEmpty()) {
            return Optional.empty();
        }

        String actor = "Đơn #" + orderCode + (customerEmail != null ? " (" + customerEmail + ")" : "");
        String firstLotCode = null;
        Instant now = Instant.now();

        for (HarvestLot lot : candidates) {
            if (remainingToDeduct <= 0.0001) break;

            double currentRem = effectiveRemaining(lot);
            if (currentRem <= 0) continue;

            double deduct = round2(Math.min(remainingToDeduct, currentRem));
            if (deduct <= 0) continue;

            double nextRem = round2(Math.max(0.0, currentRem - deduct));
            lot.setRemainingQty(nextRem);
            HarvestLot savedLot = harvestLotRepository.saveAndFlush(lot);

            String destWarehouse = lot.getTransportDestination() != null && !lot.getTransportDestination().isBlank()
                    ? lot.getTransportDestination().trim()
                    : "Kho phân phối AgriTrace";

            FarmerStockMovement movement = FarmerStockMovement.builder()
                    .lotId(savedLot.getId())
                    .lotCode(savedLot.getCode())
                    .productName(savedLot.getProduct())
                    .warehouseName(destWarehouse)
                    .type("ORDER_SALE")
                    .deltaKg(-deduct)
                    .balanceAfterKg(nextRem)
                    .orderCode(orderCode)
                    .actor(actor)
                    .occurredAt(now)
                    .build();
            farmerStockMovementRepository.save(movement);

            if (firstLotCode == null) {
                firstLotCode = savedLot.getCode();
            }
            remainingToDeduct = round2(remainingToDeduct - deduct);

            batchEventStream.broadcastBatchChanged(
                    savedLot,
                    "WAREHOUSE_ORDER_DEDUCT",
                    String.format("Đơn #%s đã trừ %s kg từ lô %s (còn %s kg trong kho).",
                            orderCode,
                            BigDecimal.valueOf(deduct).stripTrailingZeros().toPlainString(),
                            savedLot.getCode(),
                            BigDecimal.valueOf(nextRem).stripTrailingZeros().toPlainString()),
                    "ORDER"
            );
        }

        return Optional.ofNullable(firstLotCode);
    }

    /**
     * Restores remainingQty on HarvestLots when a customer order is cancelled.
     */
    @Transactional
    public void restoreToWarehouseOnOrderCancel(String orderCode) {
        if (orderCode == null || orderCode.isBlank()) return;
        List<FarmerStockMovement> sales = farmerStockMovementRepository.findByOrderCodeIgnoreCaseAndType(orderCode.trim(), "ORDER_SALE");
        if (sales.isEmpty()) return;

        Instant now = Instant.now();
        for (FarmerStockMovement sale : sales) {
            double restoreQty = round2(Math.abs(sale.getDeltaKg()));
            if (restoreQty <= 0) continue;

            harvestLotRepository.findByCodeIgnoreCase(sale.getLotCode()).ifPresent(lot -> {
                double currentRem = effectiveRemaining(lot);
                double nextRem = round2(currentRem + restoreQty);
                lot.setRemainingQty(nextRem);
                HarvestLot savedLot = harvestLotRepository.saveAndFlush(lot);

                FarmerStockMovement reverse = FarmerStockMovement.builder()
                        .lotId(savedLot.getId())
                        .lotCode(savedLot.getCode())
                        .productName(savedLot.getProduct())
                        .warehouseName(sale.getWarehouseName())
                        .type("ORDER_CANCEL")
                        .deltaKg(restoreQty)
                        .balanceAfterKg(nextRem)
                        .orderCode(orderCode)
                        .actor("Hủy đơn #" + orderCode)
                        .occurredAt(now)
                        .build();
                farmerStockMovementRepository.save(reverse);

                batchEventStream.broadcastBatchChanged(
                        savedLot,
                        "WAREHOUSE_ORDER_RESTORE",
                        String.format("Đơn #%s đã hủy, hoàn %s kg về tồn kho lô %s (còn %s kg).",
                                orderCode,
                                BigDecimal.valueOf(restoreQty).stripTrailingZeros().toPlainString(),
                                savedLot.getCode(),
                                BigDecimal.valueOf(nextRem).stripTrailingZeros().toPlainString()),
                        "ORDER"
                );
            });
        }
    }

    private static boolean isLotInWarehouse(HarvestLot lot) {
        if (lot == null) return false;
        String status = lot.getStatus() == null ? "" : lot.getStatus().trim().toLowerCase(Locale.ROOT);
        if (status.contains("từ chối")) {
            return false;
        }
        String transport = lot.getTransportStatus() == null ? "" : lot.getTransportStatus().trim().toLowerCase(Locale.ROOT);
        return transport.contains("đã nhập kho") || transport.contains("đã giao kho");
    }

    private static double effectiveRemaining(HarvestLot lot) {
        if (lot.getRemainingQty() != null) {
            return Math.max(0.0, lot.getRemainingQty());
        }
        return parseOrderQuantity(lot.getQty()).doubleValue();
    }

    private Product findMatchingProduct(
            String lotProductName,
            List<LotInventoryItem> lots,
            List<Product> ownerProducts,
            Map<String, Product> productByNameLower
    ) {
        String key = lotProductName.trim().toLowerCase(Locale.ROOT);
        Product exact = productByNameLower.get(key);
        if (exact != null) return exact;
        for (Product p : ownerProducts) {
            if (p.getBatchCode() != null) {
                String bc = p.getBatchCode().trim().toUpperCase(Locale.ROOT);
                if (lots.stream().anyMatch(l -> l.lotCode() != null && bc.contains(l.lotCode().trim().toUpperCase(Locale.ROOT)))) {
                    return p;
                }
            }
            if (p.getName() != null) {
                String pLower = p.getName().trim().toLowerCase(Locale.ROOT);
                if (pLower.contains(key) || key.contains(pLower)) {
                    return p;
                }
            }
        }
        return null;
    }

    private static boolean matchesLotAndProduct(HarvestLot lot, String orderedProductName, Product orderedProduct) {
        if (lot.getProduct() == null) return false;
        String target = orderedProductName.trim().toLowerCase(Locale.ROOT);
        String lotProd = lot.getProduct().trim().toLowerCase(Locale.ROOT);
        if (lotProd.equals(target) || lotProd.contains(target) || target.contains(lotProd)) {
            return true;
        }
        if (orderedProduct != null && orderedProduct.getBatchCode() != null && lot.getCode() != null) {
            String bc = orderedProduct.getBatchCode().trim().toUpperCase(Locale.ROOT);
            String lc = lot.getCode().trim().toUpperCase(Locale.ROOT);
            if (bc.equals(lc) || bc.contains(lc)) {
                return true;
            }
        }
        return false;
    }

    private static LocalDate parseDate(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String text = raw.trim();
        for (DateTimeFormatter fmt : List.of(
                DateTimeFormatter.ISO_LOCAL_DATE,
                DateTimeFormatter.ofPattern("dd/MM/yyyy"),
                DateTimeFormatter.ofPattern("d/M/yyyy")
        )) {
            try {
                return LocalDate.parse(text, fmt);
            } catch (Exception ignored) {
                // try next
            }
        }
        return null;
    }

    private static BigDecimal parseOrderQuantity(String qtyStr) {
        if (qtyStr == null || qtyStr.isBlank()) return BigDecimal.ONE;
        try {
            String firstToken = qtyStr.trim().split("\\s+")[0].replace(",", ".");
            String cleaned = firstToken.replaceAll("[^0-9.]", "");
            if (cleaned.isBlank()) return BigDecimal.ONE;
            BigDecimal val = new BigDecimal(cleaned);
            return val.compareTo(BigDecimal.ZERO) > 0 ? val : BigDecimal.ONE;
        } catch (Exception e) {
            return BigDecimal.ONE;
        }
    }

    private static double round2(double value) {
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }
}
