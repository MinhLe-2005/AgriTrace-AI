package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.BalanceView;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class FarmerWarehouseInventoryService {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final HarvestLotRepository harvestLotRepository;
    private final ProductRepository productRepository;
    private final FarmerStockMovementRepository farmerStockMovementRepository;
    private final FarmerBatchEventStream batchEventStream;
    private final WarehouseCatalogAvailability catalogAvailability;

    @Autowired(required = false)
    private StockBalanceRepository stockBalanceRepository;

    @Autowired(required = false)
    private StockMovementRepository stockMovementRepository;

    @Autowired(required = false)
    private InventoryService inventory;

    @Autowired(required = false)
    private WarehouseRepository warehouseRepository;

    @Autowired(required = false)
    private StorageLocationRepository storageLocationRepository;

    @Autowired(required = false)
    @org.springframework.context.annotation.Lazy
    private ExpiryDiscountService expiryDiscountService;

    public record InventorySummary(
            int totalLotsInWarehouse,
            int totalProducts,
            double totalQuantityKg,
            double totalAvailableKg,
            double totalReservedKg,
            double totalSoldKg,
            double totalExpiredOrHeldKg,
            int lowStockProductsCount,
            int expiringSoonCount,
            double totalDeclaredKg,
            double totalDamagedKg,
            int defectiveLotsCount
    ) {
        public InventorySummary(
                int totalLotsInWarehouse,
                int totalProducts,
                double totalQuantityKg,
                double totalAvailableKg,
                double totalReservedKg,
                double totalSoldKg,
                double totalExpiredOrHeldKg,
                int lowStockProductsCount,
                int expiringSoonCount) {
            this(
                    totalLotsInWarehouse,
                    totalProducts,
                    totalQuantityKg,
                    totalAvailableKg,
                    totalReservedKg,
                    totalSoldKg,
                    totalExpiredOrHeldKg,
                    lowStockProductsCount,
                    expiringSoonCount,
                    totalQuantityKg,
                    0.0,
                    0);
        }
    }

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
            String status,
            double declaredKg,
            double damagedKg,
            String defectNote,
            String zoneCode,
            String zoneName,
            String defectEvidenceUrl,
            String defectAckStatus,
            String defectAckNote,
            String defectResolutionNote,
            String defectResolvedBy
    ) {
        public LotInventoryItem(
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
                String status) {
            this(
                    balanceId,
                    warehouseId,
                    warehouseName,
                    locationCode,
                    locationName,
                    lotId,
                    lotCode,
                    productName,
                    farmCode,
                    farmName,
                    quantityKg,
                    reservedKg,
                    availableKg,
                    expiryDate,
                    daysUntilExpiry,
                    held,
                    receivedAt,
                    status,
                    quantityKg,
                    0.0,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null);
        }
    }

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

    public record LegacyLot(String lotCode, String productName, String reportedQuantity,
            String unit, String transportStatus) {}

    public record FarmerWarehouseInventoryResponse(
            InventorySummary summary,
            List<ProductInventoryItem> products,
            List<LotInventoryItem> lots,
            List<LegacyLot> legacyLots,
            List<MovementItem> recentMovements
    ) {}

    /**
     * Reads Farmer's warehouse inventory from real warehouse tables (wh_stock_balances,
     * wh_reservations, wh_stock_movements) when present, and falls back to agri_harvest_lots +
     * agri_farmer_stock_movements for legacy/seed lots without physical warehouse balances.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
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

        List<String> ownerLotIdStrings = ownerLots.stream()
                .map(HarvestLot::getId)
                .filter(Objects::nonNull)
                .map(id -> Long.toString(id))
                .toList();

        Map<String, List<StockBalance>> balancesByLotId = new HashMap<>();
        if (stockBalanceRepository != null && !ownerLotIdStrings.isEmpty()) {
            for (StockBalance b : stockBalanceRepository.findByLotIdInOrderByExpiryDateAscReceivedAtAsc(ownerLotIdStrings)) {
                balancesByLotId.computeIfAbsent(b.getLotId(), k -> new ArrayList<>()).add(b);
            }
        }

        List<HarvestLot> inWarehouseLots = ownerLots.stream()
                .filter(l -> isLotInWarehouse(l) || (l.getId() != null && balancesByLotId.containsKey(Long.toString(l.getId()))))
                .toList();

        Map<UUID, BalanceView> balanceViews = inventory.lotViews(
                balancesByLotId.values().stream().flatMap(List::stream).toList());
        Map<UUID, Warehouse> warehouseById = loadWarehouses(balancesByLotId.values().stream()
                .flatMap(List::stream)
                .map(StockBalance::getWarehouseId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        Map<UUID, StorageLocation> locationById = loadLocations(balancesByLotId.values().stream()
                .flatMap(List::stream)
                .map(StockBalance::getLocationId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));

        List<Product> ownerProducts = productRepository.findAll().stream()
                .filter(p -> ownerId == null || ownerId.isBlank()
                        || (p.getOwnerId() != null && p.getOwnerId().equalsIgnoreCase(ownerId.trim())))
                .filter(p -> farmCode == null || farmCode.isBlank()
                        || (p.getFarmCode() != null && p.getFarmCode().equalsIgnoreCase(farmCode.trim())))
                .toList();
        catalogAvailability.apply(ownerProducts);

        Map<String, Product> productById = new HashMap<>();
        Map<String, Product> productByNameLower = new LinkedHashMap<>();
        for (Product p : ownerProducts) {
            if (p.getId() != null) productById.put("SKU:" + p.getId(), p);
            if (p.getName() != null) {
                productByNameLower.putIfAbsent(p.getName().trim().toLowerCase(Locale.ROOT), p);
            }
        }

        LocalDate today = LocalDate.now(VN_ZONE);
        List<LotInventoryItem> lotItems = new ArrayList<>();
        Map<String, List<LotInventoryItem>> groupedByProduct = new LinkedHashMap<>();
        List<String> realWarehouseLotIds = new ArrayList<>();
        List<LegacyLot> legacyLots = new ArrayList<>();
        Map<String, HarvestLot> lotByIdStr = new HashMap<>();

        int expiringSoonCount = 0;
        double totalInitialQty = 0.0;
        double totalAvailableQty = 0.0;
        double totalReservedQty = 0.0;
        Set<String> expiringSoonLotIds = new HashSet<>();

        for (HarvestLot lot : inWarehouseLots) {
            String lotIdStr = lot.getId() != null ? Long.toString(lot.getId()) : null;
            if (lotIdStr != null) {
                lotByIdStr.put(lotIdStr, lot);
            }
            List<StockBalance> realBalances = lotIdStr == null ? List.of() : balancesByLotId.getOrDefault(lotIdStr, List.of());

            if (!realBalances.isEmpty()) {
                realWarehouseLotIds.add(lotIdStr);
                double totalLotAvailable = realBalances.stream()
                        .map(b -> balanceViews.get(b.getId()))
                        .filter(Objects::nonNull)
                        .mapToDouble(bv -> bv.availableKg().doubleValue())
                        .sum();
                for (StockBalance b : realBalances) {
                    BalanceView balance = balanceViews.get(b.getId());
                    double onHand = round3(balance.quantityKg().doubleValue());
                    double reserved = round3(balance.reservedKg().doubleValue());
                    double available = round3(balance.availableKg().doubleValue());
                    if (onHand == 0 && reserved == 0 && realBalances.stream()
                            .anyMatch(other -> other.getQuantityKg().signum() > 0)) continue;
                    LocalDate expiry = b.getExpiryDate() != null ? b.getExpiryDate() : parseDate(lot.getExpiryDate());
                    long daysLeft = expiry != null ? ChronoUnit.DAYS.between(today, expiry) : 30L;

                    String status;
                    if (b.isHeld()) {
                        status = "HELD";
                    } else if (daysLeft < 0) {
                        status = "EXPIRED";
                    } else if (available <= 0) {
                        status = "OUT_OF_STOCK";
                    // Đánh dấu lô cận HSD (còn 0-10 ngày) đồng bộ với ngưỡng tự động giảm giá 15%-30%
                    } else if (daysLeft <= 10) {
                        status = "EXPIRING_SOON";
                        expiringSoonLotIds.add(lotIdStr);
                    } else if (totalLotAvailable < 50.0) {
                        status = "LOW_STOCK";
                    } else {
                        status = "IN_STOCK";
                    }

                    totalInitialQty += onHand;
                    totalAvailableQty += available;
                    totalReservedQty += reserved;

                    Warehouse wh = b.getWarehouseId() != null ? warehouseById.get(b.getWarehouseId()) : null;
                    StorageLocation loc = b.getLocationId() != null ? locationById.get(b.getLocationId()) : null;
                    String warehouseName = wh != null && wh.getName() != null
                            ? wh.getName()
                            : (lot.getTransportDestination() != null && !lot.getTransportDestination().isBlank()
                                    ? lot.getTransportDestination().trim()
                                    : "Kho phân phối AgriTrace");
                    String locationCode = loc != null ? loc.getCode() : (lot.getCode() != null ? lot.getCode() : "KHO");
                    String locationName = loc != null ? loc.getName() : "Vị trí lưu kho";
                    String zoneCode = loc != null && loc.getZone() != null ? loc.getZone().getCode() : null;
                    String zoneName = loc != null && loc.getZone() != null ? loc.getZone().getName() : null;

                    double declaredKg = parseDeclaredKg(lot, onHand);
                    double damagedKg = lot.getDamagedKg() != null ? round3(Math.max(0.0, lot.getDamagedKg())) : 0.0;
                    String defectNote = lot.getDefectNote();

                    String productName = lot.getProduct() != null ? lot.getProduct().trim() : b.getProductId();
                    String fCode = lot.getFarmCode() != null ? lot.getFarmCode() : "";
                    String fName = lot.getFarmName() != null ? lot.getFarmName() : "";

                    LotInventoryItem item = new LotInventoryItem(
                            b.getId(),
                            b.getWarehouseId(),
                            warehouseName,
                            locationCode,
                            locationName,
                            lotIdStr,
                            lot.getCode(),
                            productName,
                            fCode,
                            fName,
                            onHand,
                            reserved,
                            available,
                            expiry,
                            daysLeft,
                            b.isHeld(),
                            b.getReceivedAt() != null ? b.getReceivedAt() : Instant.now(),
                            status,
                            declaredKg,
                            damagedKg,
                            defectNote,
                            zoneCode,
                            zoneName,
                            lot.getDefectEvidenceUrl(),
                            lot.getDefectAckStatus(),
                            lot.getDefectAckNote(),
                            lot.getDefectResolutionNote(),
                            lot.getDefectResolvedBy()
                    );
                    lotItems.add(item);
                    // Chuẩn hóa tên sản phẩm trước khi gom nhóm theo (tên sản phẩm + mã nông trại) để không bị tách trùng 2 dòng
                    String canonicalName = productName;
                    Product resolvedProd = lot.getProductId() != null
                            ? productById.get("SKU:" + lot.getProductId())
                            : findMatchingProduct(productName, List.of(item), ownerProducts, productByNameLower);
                    if (resolvedProd != null && resolvedProd.getName() != null) {
                        canonicalName = resolvedProd.getName().trim();
                    }
                    String productKey = canonicalName.toLowerCase(Locale.ROOT) + "|" + fCode.trim().toLowerCase(Locale.ROOT);
                    groupedByProduct.computeIfAbsent(productKey, k -> new ArrayList<>()).add(item);
                }
            } else {
                String reported = lot.getRemainingQty() == null ? lot.getQty() : lot.getRemainingQty().toString();
                legacyLots.add(new LegacyLot(lot.getCode(), lot.getProduct(), reported,
                        lot.getUnit(), lot.getTransportStatus()));
            }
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
            if (matchingProduct != null) displayName = matchingProduct.getName();
            String unit = matchingProduct != null && matchingProduct.getUnit() != null ? matchingProduct.getUnit() : "kg";
            String fCode = pLots.get(0).farmCode();
            String fName = pLots.get(0).farmName();

            double pInitial = round3(pLots.stream().mapToDouble(LotInventoryItem::quantityKg).sum());
            double pAvail = round3(pLots.stream().mapToDouble(LotInventoryItem::availableKg).sum());
            double pSold = round3(pLots.stream().mapToDouble(LotInventoryItem::reservedKg).sum());
            int activeLotCount = (int) pLots.stream().filter(l -> l.quantityKg() > 0)
                    .map(LotInventoryItem::lotCode).distinct().count();
            LocalDate nearestExpiry = pLots.stream()
                    .filter(l -> l.availableKg() > 0 && l.expiryDate() != null)
                    .map(LotInventoryItem::expiryDate)
                    .min(LocalDate::compareTo)
                    .orElseGet(() -> pLots.stream()
                            .filter(l -> l.expiryDate() != null)
                            .map(LotInventoryItem::expiryDate)
                            .min(LocalDate::compareTo)
                            .orElse(null));

            // Phân biệt rõ hàng còn tồn vật lý nhưng hết hạn (EXPIRED) hoặc đang kiểm dịch (HELD) với hết hàng thật (OUT_OF_STOCK)
            boolean allExpiredOrHeld = pAvail <= 0.001 && pInitial > 0.001;
            boolean hasExpiredLot = pLots.stream().anyMatch(l -> "EXPIRED".equals(l.status()));
            boolean hasHeldLot = pLots.stream().anyMatch(l -> "HELD".equals(l.status()));

            String pStatus;
            if (pAvail <= 0.001) {
                if (allExpiredOrHeld && hasExpiredLot && !hasHeldLot) {
                    pStatus = "EXPIRED";
                } else if (allExpiredOrHeld && hasHeldLot && !hasExpiredLot) {
                    pStatus = "HELD";
                } else if (allExpiredOrHeld) {
                    pStatus = "EXPIRED";
                } else {
                    pStatus = "OUT_OF_STOCK";
                }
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
        Set<UUID> realWarehouseIdsNeeded = new HashSet<>();
        List<StockMovement> realMovements = List.of();
        if (stockMovementRepository != null && !realWarehouseLotIds.isEmpty()) {
            realMovements = stockMovementRepository.findTop50ByLotIdInOrderByOccurredAtDesc(realWarehouseLotIds);
            for (StockMovement m : realMovements) {
                if (m.getWarehouseId() != null) realWarehouseIdsNeeded.add(m.getWarehouseId());
            }
        }
        Map<UUID, Warehouse> movementWarehouses = loadWarehouses(realWarehouseIdsNeeded);
        for (StockMovement m : realMovements) {
            HarvestLot lot = lotByIdStr.get(m.getLotId());
            Warehouse wh = m.getWarehouseId() != null ? movementWarehouses.get(m.getWarehouseId()) : null;
            movementItems.add(new MovementItem(
                    m.getId(),
                    m.getType(),
                    m.getLotId(),
                    lot != null ? lot.getCode() : m.getLotId(),
                    lot != null ? lot.getProduct() : "Nông sản",
                    wh != null ? wh.getName() : "Kho phân phối AgriTrace",
                    round3(m.getDeltaKg() != null ? m.getDeltaKg().doubleValue() : 0.0),
                    round3(m.getBalanceAfterKg() != null ? m.getBalanceAfterKg().doubleValue() : 0.0),
                    m.getActor(),
                    m.getOccurredAt()
            ));
        }

        var inventoryLotIds = inWarehouseLots.stream().map(HarvestLot::getId).filter(Objects::nonNull).toList();
        if (!inventoryLotIds.isEmpty()) {
            for (FarmerStockMovement m : farmerStockMovementRepository.findTop50ByLotIdInOrderByOccurredAtDesc(inventoryLotIds)) {
                movementItems.add(new MovementItem(
                        m.getId(),
                        m.getType(),
                        Long.toString(m.getLotId()),
                        m.getLotCode(),
                        m.getProductName(),
                        m.getWarehouseName() != null ? m.getWarehouseName() : "Kho phân phối AgriTrace",
                        round3(m.getDeltaKg()),
                        round3(m.getBalanceAfterKg()),
                        m.getActor(),
                        m.getOccurredAt()
                ));
            }
        }
        movementItems.sort(Comparator.comparing(MovementItem::occurredAt, Comparator.nullsLast(Comparator.reverseOrder())));
        if (movementItems.size() > 50) {
            movementItems = movementItems.subList(0, 50);
        }

        // Tính tổng lượng đã bán từ các giao dịch đơn hàng (trừ đi hoàn hủy đơn nếu có)
        double totalSoldKg = 0.0;
        for (MovementItem m : movementItems) {
            if ("ORDER_SALE".equalsIgnoreCase(m.type())) {
                totalSoldKg += Math.abs(m.deltaKg());
            } else if ("ORDER_CANCEL".equalsIgnoreCase(m.type())) {
                totalSoldKg -= Math.abs(m.deltaKg());
            }
        }
        totalSoldKg = round3(Math.max(0.0, totalSoldKg));

        // Tính riêng tổng khối lượng các lô đã hết hạn hoặc đang giữ kiểm dịch để không trộn vào tồn khả dụng
        double totalExpiredOrHeldKg = round3(lotItems.stream()
                .filter(l -> "EXPIRED".equals(l.status()) || "HELD".equals(l.status()))
                .mapToDouble(LotInventoryItem::quantityKg)
                .sum());

        Map<String, Double> declaredByLot = new HashMap<>();
        Map<String, Double> damagedByLot = new HashMap<>();
        for (LotInventoryItem item : lotItems) {
            declaredByLot.putIfAbsent(item.lotId(), item.declaredKg());
            damagedByLot.putIfAbsent(item.lotId(), item.damagedKg());
        }
        for (HarvestLot lot : inWarehouseLots) {
            if (lot.getDamagedKg() != null && lot.getDamagedKg() > 0 && lot.getId() != null) {
                String key = Long.toString(lot.getId());
                declaredByLot.putIfAbsent(key, parseDeclaredKg(lot, lot.getDamagedKg()));
                damagedByLot.putIfAbsent(key, round3(lot.getDamagedKg()));
            }
        }
        double totalDeclaredKg = round3(declaredByLot.values().stream().mapToDouble(Double::doubleValue).sum());
        double totalDamagedKg = round3(damagedByLot.values().stream().mapToDouble(Double::doubleValue).sum());
        int defectiveLotsCount = (int) damagedByLot.values().stream().filter(d -> d > 0.0001).count();

        InventorySummary summary = new InventorySummary(
                (int) lotItems.stream().filter(lot -> lot.quantityKg() > 0).map(LotInventoryItem::lotId).distinct().count(),
                productItems.size(),
                round3(totalInitialQty),
                round3(totalAvailableQty),
                round3(totalReservedQty),
                totalSoldKg,
                totalExpiredOrHeldKg,
                lowStockCount,
                expiringSoonLotIds.size(),
                totalDeclaredKg,
                totalDamagedKg,
                defectiveLotsCount
        );

        return new FarmerWarehouseInventoryResponse(summary, productItems, lotItems, legacyLots, movementItems);
    }

    private static double parseDeclaredKg(HarvestLot lot, double fallback) {
        if (lot == null || lot.getQty() == null || lot.getQty().isBlank()) return round3(fallback);
        try {
            double raw = Double.parseDouble(lot.getQty().trim());
            if (!Double.isFinite(raw) || raw <= 0) return round3(fallback);
            String u = lot.getUnit() == null ? "kg" : lot.getUnit().trim().toLowerCase(Locale.ROOT);
            if (u.equals("t") || u.equals("ton") || u.equals("tonne") || u.equals("tấn")) {
                return round3(raw * 1000.0);
            }
            if (u.equals("g") || u.equals("gam")) {
                return round3(raw / 1000.0);
            }
            return round3(raw);
        } catch (NumberFormatException ex) {
            return round3(fallback);
        }
    }

    @Transactional
    public void syncHarvestLotsFromWarehouse(Collection<String> lotIds) {
        List<Long> ids = lotIds.stream()
                .filter(id -> id != null && id.matches("[0-9]{1,18}"))
                .map(Long::valueOf).distinct().sorted().toList();
        if (ids.isEmpty()) return;
        var lots = harvestLotRepository.lockByIds(ids);
        if (lots.isEmpty()) return;
        var balances = stockBalanceRepository.findByLotIdInOrderByExpiryDateAscReceivedAtAsc(
                lots.stream().map(lot -> lot.getId().toString()).toList());
        Map<String, BigDecimal> available = new HashMap<>();
        inventory.lotViews(balances).values().forEach(row ->
                available.merge(row.lotId(), row.availableKg(), BigDecimal::add));
        for (HarvestLot lot : lots) {
            BigDecimal amount = available.get(lot.getId().toString());
            if (amount == null || Objects.equals(lot.getRemainingQty(), amount.doubleValue())) continue;
            lot.setRemainingQty(amount.doubleValue());
            String note = "Tồn kho khả dụng của lô " + lot.getCode() + ": "
                    + amount.stripTrailingZeros().toPlainString() + " kg.";
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    batchEventStream.broadcastBatchChanged(lot, "WAREHOUSE_STOCK_SYNC", note, "WAREHOUSE");
                }
            });
        }
        // Tự động tính lại giá giảm cận HSD ngay khi tồn kho thay đổi
        if (expiryDiscountService != null) {
            expiryDiscountService.recalculateAllProducts();
        }
    }

    @Transactional
    public void syncHarvestLotsForReservations(Collection<StockReservation> reservations) {
        if (stockBalanceRepository == null || reservations == null || reservations.isEmpty()) return;
        Set<UUID> balanceIds = reservations.stream()
                .flatMap(r -> r.getLines().stream())
                .map(StockReservation.Allocation::getBalanceId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (balanceIds.isEmpty()) return;
        List<String> lotIds = stockBalanceRepository.findAllById(balanceIds).stream()
                .map(StockBalance::getLotId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        syncHarvestLotsFromWarehouse(lotIds);
    }

    /**
     * Restores remainingQty on HarvestLots when a legacy-deducted customer order is cancelled.
     */
    @Transactional
    public void restoreToWarehouseOnOrderCancel(String orderCode) {
        if (orderCode == null || orderCode.isBlank()) return;
        List<FarmerStockMovement> sales = farmerStockMovementRepository.findByOrderCodeIgnoreCaseAndType(orderCode.trim(), "ORDER_SALE");
        if (sales.isEmpty()) return;

        Instant now = Instant.now();
        for (FarmerStockMovement sale : sales) {
            double restoreQty = round3(Math.abs(sale.getDeltaKg()));
            if (restoreQty <= 0) continue;

            harvestLotRepository.findByCodeIgnoreCase(sale.getLotCode()).ifPresent(lot -> {
                harvestLotRepository.lockByIds(List.of(lot.getId()));
                if (!stockBalanceRepository.findByLotIdInOrderByExpiryDateAscReceivedAtAsc(
                        List.of(lot.getId().toString())).isEmpty()) return;
                double currentRem = effectiveRemaining(lot);
                double nextRem = round3(currentRem + restoreQty);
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

    private Map<UUID, Warehouse> loadWarehouses(Set<UUID> ids) {
        Map<UUID, Warehouse> map = new HashMap<>();
        if (warehouseRepository == null || ids == null || ids.isEmpty()) return map;
        warehouseRepository.findAllById(ids).forEach(w -> map.put(w.getId(), w));
        return map;
    }

    private Map<UUID, StorageLocation> loadLocations(Set<UUID> ids) {
        Map<UUID, StorageLocation> map = new HashMap<>();
        if (storageLocationRepository == null || ids == null || ids.isEmpty()) return map;
        storageLocationRepository.findAllById(ids).forEach(l -> map.put(l.getId(), l));
        return map;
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

    private static double round3(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private static double round2(double value) {
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }
}
