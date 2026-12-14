package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.dto.warehouse.WarehouseMonitoring.Changed;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.exception.*;
import com.example.myfullstackapp.repository.*;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
@RequiredArgsConstructor
public class StockReservationService {
    private final InventoryService inventory;
    private final FefoAllocationService fefo;
    private final StockReservationRepository reservations;
    private final WarehouseOrderQuery orders;
    private final StockBalanceRepository balances;
    private final FarmerWarehouseInventoryService farmerInventory;
    private final ApplicationEventPublisher events;

    @Autowired(required = false)
    private WarehouseRepository warehouses;

    // Mặc định không cho đặt đơn nếu sản phẩm chưa có tồn đã xác nhận trong Warehouse
    @org.springframework.beans.factory.annotation.Value("${app.catalog.fallback-farm-stock:false}")
    private boolean fallbackFarmStock = false;

    void setFallbackFarmStock(boolean fallbackFarmStock) {
        this.fallbackFarmStock = fallbackFarmStock;
    }

    void setWarehouseRepository(WarehouseRepository warehouses) {
        this.warehouses = warehouses;
    }

    public boolean hasAnyReservation(Long orderId) {
        return orderId != null && !reservations.findByOrderId(orderId).isEmpty();
    }

    @Transactional(readOnly = true)
    public Set<String> reservedProductKeys(Long orderId) {
        if (orderId == null) return Set.of();
        var list = reservations.findByOrderId(orderId);
        if (list.isEmpty()) return Set.of();
        Set<UUID> balanceIds = new HashSet<>();
        for (var r : list) {
            for (var line : r.getLines()) {
                if (line.getBalanceId() != null) balanceIds.add(line.getBalanceId());
            }
        }
        if (balanceIds.isEmpty()) return Set.of();
        Set<String> keys = new HashSet<>();
        for (var b : balances.findAllById(balanceIds)) {
            if (b.getProductId() != null && !b.getProductId().isBlank()) {
                keys.add(b.getProductId());
            }
        }
        return keys;
    }

    @Transactional(readOnly = true)
    public boolean hasDispatchedStock(Long orderId) {
        if (orderId == null) return false;
        return reservations.findByOrderId(orderId).stream()
                .anyMatch(
                        r ->
                                r.getLines().stream()
                                        .anyMatch(
                                                l ->
                                                        l.getDispatchedKg() != null
                                                                && l.getDispatchedKg().signum()
                                                                        > 0));
    }

    @Transactional
    public void extendExpiryOnPayment(Long orderId) {
        if (orderId == null) return;
        var active =
                reservations.findByOrderId(orderId).stream()
                        .filter(r -> r.getStatus() == StockReservation.Status.ACTIVE)
                        .toList();
        if (active.isEmpty()) return;
        var warehouseIds =
                active.stream().map(StockReservation::getWarehouseId).distinct().sorted().toList();
        inventory.lockWarehouses(warehouseIds);
        Instant extended = Instant.now().plusSeconds(24 * 60 * 60);
        boolean changed = false;
        for (var r : active) {
            if (r.getExpiresAt() == null || r.getExpiresAt().isBefore(extended)) {
                r.setExpiresAt(extended);
                changed = true;
            }
        }
        if (changed) {
            reservations.saveAllAndFlush(active);
            warehouseIds.forEach(id -> events.publishEvent(new Changed(id, "RESERVATION_EXTENDED")));
        }
    }

    @Transactional
    public Optional<String> reserveNewOrder(Order order) {
        var products = orders.products(order.getId());
        if (products.isEmpty()) throw new IllegalArgumentException("Đơn hàng phải có ít nhất một sản phẩm.");
        var aliases = orders.legacyStockNames(order.getId());
        Set<String> stockKeys = new HashSet<>(products);
        for (String alias : aliases.values()) {
            if (!stockKeys.add(alias))
                throw new ConflictException("Đơn hàng chứa mặt hàng trùng giữa mã hàng và tên cũ.");
        }
        Map<String, Set<UUID>> warehousesByProduct = new HashMap<>();
        for (var entry : balances.warehousesForProducts(stockKeys.stream().sorted().toList())) {
            warehousesByProduct.computeIfAbsent(entry.getProductId(), key -> new TreeSet<>())
                    .add(entry.getWarehouseId());
        }
        var warehouseIds = warehousesByProduct.values().stream().flatMap(Set::stream).distinct().toList();
        if (!warehouseIds.isEmpty()) {
            inventory.lockWarehouses(warehouseIds);
        }
        Map<UUID, List<BalanceView>> stockByWarehouse = new HashMap<>();
        for (UUID warehouseId : warehouseIds) {
            stockByWarehouse.put(warehouseId, inventory.nonZeroViews(warehouseId, null));
        }

        Map<UUID, Warehouse> warehouseMeta = new HashMap<>();
        if (warehouses != null && !warehouseIds.isEmpty()) {
            for (Warehouse w : warehouses.findAllById(warehouseIds)) {
                warehouseMeta.put(w.getId(), w);
            }
        }
        Map<UUID, Integer> geoTiers = computeGeoTiers(warehouseIds, warehouseMeta, order.getReceiverAddress());
        LocalDate today = InventoryService.today();

        // Pre-compute demands and candidate warehouses per managed product.
        Map<String, Set<String>> keysByProduct = new LinkedHashMap<>();
        Map<String, BigDecimal> demandByProduct = new LinkedHashMap<>();
        Map<String, Set<UUID>> candidatesByProduct = new LinkedHashMap<>();
        for (String product : products) {
            String alias = aliases.get(product);
            var keys = alias == null ? Set.of(product) : Set.of(product, alias);
            var productWarehouses = new TreeSet<>(warehousesByProduct.getOrDefault(product, Set.of()));
            if (alias != null) productWarehouses.addAll(warehousesByProduct.getOrDefault(alias, Set.of()));
            if (productWarehouses.isEmpty()) {
                if (fallbackFarmStock) {
                    continue;
                }
                throw new ConflictException("Sản phẩm chưa có tồn đã xác nhận tại kho: " + product);
            }
            keysByProduct.put(product, keys);
            candidatesByProduct.put(product, productWarehouses);
            demandByProduct.put(product, orders.demandKg(productWarehouses.iterator().next(), order.getId(), product));
        }

        UUID preferredSingleWarehouse =
                selectSingleWarehouseIfPreferred(
                        warehouseIds,
                        stockByWarehouse,
                        keysByProduct,
                        demandByProduct,
                        geoTiers,
                        today);

        Map<UUID, List<StockReservation.Allocation>> byWarehouse = new TreeMap<>();
        Set<String> affectedLots = new TreeSet<>();
        String firstLotCode = null;
        for (var entry : demandByProduct.entrySet()) {
            String product = entry.getKey();
            var keys = keysByProduct.get(product);
            var demand = entry.getValue();
            var productWarehouses = candidatesByProduct.get(product);
            List<AllocationView> allocation;
            Map<UUID, UUID> warehouseByBalance = new HashMap<>();
            if (preferredSingleWarehouse != null) {
                var singleViews = stockByWarehouse.getOrDefault(preferredSingleWarehouse, List.of());
                singleViews.forEach(view -> warehouseByBalance.put(view.id(), view.warehouseId()));
                allocation = fefo.allocate(singleViews, keys, demand, today);
            } else {
                allocation =
                        allocateByGeoTierFefo(
                                productWarehouses,
                                stockByWarehouse,
                                geoTiers,
                                keys,
                                demand,
                                today,
                                warehouseByBalance);
            }
            Map<String, BigDecimal> kgByLotCode = new LinkedHashMap<>();
            for (var line : allocation) {
                byWarehouse.computeIfAbsent(warehouseByBalance.get(line.balanceId()), key -> new ArrayList<>())
                        .add(new StockReservation.Allocation(line.balanceId(), line.quantityKg()));
                affectedLots.add(line.lotId());
                if (firstLotCode == null) firstLotCode = line.lotCode();
                if (line.lotCode() != null && !line.lotCode().isBlank()) {
                    kgByLotCode.merge(line.lotCode(), line.quantityKg(), BigDecimal::add);
                }
            }
            if (!kgByLotCode.isEmpty() && order.getItems() != null) {
                String lotSummary = kgByLotCode.entrySet().stream()
                        .map(e -> e.getKey() + " (" + e.getValue().stripTrailingZeros().toPlainString() + " kg)")
                        .collect(java.util.stream.Collectors.joining(" · "));
                for (var item : order.getItems()) {
                    String itemKey = item.getProductId() != null && !item.getProductId().isBlank()
                            ? "SKU:" + item.getProductId()
                            : item.getName();
                    if (product.equals(itemKey) || keys.contains(item.getName())) {
                        item.setLotCodes(lotSummary);
                    }
                }
            }
        }
        boolean awaitingPayment = "PENDING_PAYMENT".equals(order.getStatus());
        Instant expiresAt = Instant.now().plusSeconds(awaitingPayment ? 30 * 60 : 24 * 60 * 60);
        var created = byWarehouse.entrySet().stream()
                .map(entry -> newReservation(entry.getKey(), order.getId(),
                        "ORDER:" + order.getOrderCode(), expiresAt, entry.getValue()))
                .toList();
        if (!created.isEmpty()) {
            reservations.saveAllAndFlush(created);
            farmerInventory.syncHarvestLotsFromWarehouse(affectedLots);
            byWarehouse.keySet().forEach(id -> events.publishEvent(new Changed(id, "RESERVATION_CREATED")));
        }
        return Optional.ofNullable(firstLotCode);
    }

    @Transactional
    public void releaseForClosedOrder(Long orderId) {
        var active = reservations.findByOrderId(orderId).stream()
                .filter(reservation -> reservation.getStatus() == StockReservation.Status.ACTIVE)
                .toList();
        if (active.isEmpty()) return;
        var warehouseIds = active.stream().map(StockReservation::getWarehouseId).distinct().sorted().toList();
        inventory.lockWarehouses(warehouseIds);
        active.forEach(reservation -> reservation.setStatus(StockReservation.Status.RELEASED));
        reservations.saveAllAndFlush(active);
        farmerInventory.syncHarvestLotsForReservations(active);
        warehouseIds.forEach(id -> events.publishEvent(new Changed(id, "RESERVATION_RELEASED")));
    }

    @Transactional(readOnly = true,
            isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public EligibleOrder lookupOrder(UUID warehouseId, String reference) {
        if (!inventory.requireWarehouse(warehouseId).isActive())
            throw new ConflictException("Warehouse is inactive");
        var order = orders.lookupOpen(reference);
        return describeOrder(warehouseId, order);
    }

    @Transactional(readOnly = true,
            isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<EligibleOrder> expiredPaidOrders(UUID warehouseId) {
        if (!inventory.requireWarehouse(warehouseId).isActive())
            throw new ConflictException("Warehouse is inactive");
        return orders.paidOrdersWithExpiredStock(warehouseId).stream()
                .map(order -> describeOrder(warehouseId, order))
                .filter(order -> order.lines().stream().anyMatch(line ->
                        line.issue() != null || (line.remainingKg() != null && line.remainingKg().signum() > 0)))
                .toList();
    }

    private EligibleOrder describeOrder(UUID warehouseId, WarehouseOrderQuery.OrderHeader order) {
        var allocated = orders.allocatedKg(order.id());
        var orderProducts = orders.products(order.id());
        Map<String, String> resolvedNames = inventory.resolveProductNames(orderProducts);
        if (resolvedNames == null) resolvedNames = Map.of();
        List<OrderDemandLine> lines = new ArrayList<>();
        for (String product : orderProducts) {
            String displayName = resolvedNames.getOrDefault(product, product);
            try {
                var demand = orders.demandKg(warehouseId, order.id(), product);
                var remaining = demand.subtract(allocated.getOrDefault(product, BigDecimal.ZERO));
                lines.add(new OrderDemandLine(product, demand, remaining.max(BigDecimal.ZERO), null, displayName));
            } catch (WarehouseIntegrationException e) {
                lines.add(new OrderDemandLine(product, null, null, e.getMessage(), displayName));
            }
        }
        return new EligibleOrder(order.id(), order.code(), order.status(), lines);
    }

    @Transactional(
            readOnly = true,
            isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public List<AllocationView> preview(UUID warehouseId, FefoInput input) {
        return fefo.allocate(
                inventory.nonZeroViews(warehouseId, null),
                input.productId(),
                input.quantityKg(),
                InventoryService.today());
    }

    @Transactional
    public ReservationView create(UUID warehouseId, ReserveInput input, String actor) {
        inventory.lock(warehouseId, null);
        if (!inventory.requireWarehouse(warehouseId).isActive())
            throw new ConflictException("Warehouse is inactive");
        orders.lockOpen(input.orderId());
        BigDecimal demand = orders.demandKg(warehouseId, input.orderId(), input.productId());
        if (allocatedToOrder(input.orderId(), input.productId())
                        .add(input.quantityKg())
                        .compareTo(demand)
                > 0)
            throw new ConflictException(
                    "Reserved and dispatched stock would exceed the order quantity");
        var allocation =
                fefo.allocate(
                        inventory.nonZeroViews(warehouseId, null),
                        orders.stockKeys(input.orderId(), input.productId()),
                        input.quantityKg(),
                        InventoryService.today());
        var reservation = newReservation(warehouseId, input.orderId(), actor,
                Instant.now().plusSeconds(input.ttlMinutes() * 60L),
                allocation.stream()
                        .map(a -> new StockReservation.Allocation(a.balanceId(), a.quantityKg()))
                        .toList());
        var saved = reservations.saveAndFlush(reservation);
        farmerInventory.syncHarvestLotsFromWarehouse(allocation.stream().map(AllocationView::lotId).toList());
        return view(saved);
    }

    @Transactional
    public ReservationView startPreparingOrder(UUID warehouseId, long orderId, String actor) {
        inventory.lock(warehouseId, null);
        if (!inventory.requireWarehouse(warehouseId).isActive())
            throw new ConflictException("Kho đang tạm ngưng hoạt động.");
        orders.lockOpen(orderId);
        var orderProducts = orders.products(orderId);
        if (orderProducts.isEmpty()) {
            throw new ConflictException("Đơn hàng không có sản phẩm để chuẩn bị.");
        }
        var allocated = orders.allocatedKg(orderId);
        var stockViews = inventory.nonZeroViews(warehouseId, null);
        LocalDate today = InventoryService.today();
        List<StockReservation.Allocation> lines = new ArrayList<>();
        Set<String> affectedLotIds = new LinkedHashSet<>();
        String firstConversionIssue = null;
        boolean anyRemaining = false;
        List<String> missingDetails = new ArrayList<>();
        for (String product : orderProducts) {
            BigDecimal demand;
            try {
                demand = orders.demandKg(warehouseId, orderId, product);
            } catch (WarehouseIntegrationException ex) {
                if (firstConversionIssue == null) firstConversionIssue = ex.getMessage();
                continue;
            }
            Set<String> keys = new LinkedHashSet<>(orders.stockKeys(orderId, product));
            // Also bridge legacy order items (stored by product name) to SKU:<id> stock balances
            for (BalanceView b : stockViews) {
                if (b.productId() == null || b.productId().isBlank()) continue;
                String bName = b.productName() == null ? "" : b.productName().trim();
                boolean nameMatch =
                        !bName.isEmpty()
                                && keys.stream().anyMatch(k -> k != null && k.trim().equalsIgnoreCase(bName));
                if (nameMatch) {
                    keys.add(b.productId());
                }
            }
            // Account for stock already allocated under any resolved key (both name and SKU)
            BigDecimal alreadyAllKeys = BigDecimal.ZERO;
            Set<String> countedKeys = new HashSet<>();
            for (String k : keys) {
                if (k != null && countedKeys.add(k)) {
                    alreadyAllKeys = alreadyAllKeys.add(allocated.getOrDefault(k, BigDecimal.ZERO));
                }
            }
            BigDecimal remaining = demand.subtract(alreadyAllKeys);
            if (remaining.compareTo(new BigDecimal("0.001")) < 0) continue;
            anyRemaining = true;

            List<BalanceView> matchingBalances =
                    stockViews.stream()
                            .filter(b -> keys.contains(b.productId()))
                            .toList();
            BigDecimal availableHere =
                    matchingBalances.stream()
                            .filter(
                                    b ->
                                            !b.held()
                                                    && b.availableKg() != null
                                                    && b.availableKg().signum() > 0
                                                    && (b.expiryDate() == null
                                                            || !b.expiryDate().isBefore(today)))
                            .map(BalanceView::availableKg)
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            if (availableHere.compareTo(new BigDecimal("0.001")) < 0) {
                String label =
                        matchingBalances.stream()
                                .map(BalanceView::productName)
                                .filter(n -> n != null && !n.isBlank())
                                .findFirst()
                                .orElse(product);
                boolean hasExpired =
                        matchingBalances.stream()
                                .anyMatch(
                                        b ->
                                                !b.held()
                                                        && b.availableKg() != null
                                                        && b.availableKg().signum() > 0
                                                        && b.expiryDate() != null
                                                        && b.expiryDate().isBefore(today));
                boolean hasHeld =
                        matchingBalances.stream()
                                .anyMatch(
                                        b ->
                                                b.held()
                                                        && b.quantityKg() != null
                                                        && b.quantityKg().signum() > 0);
                String kgText = remaining.stripTrailingZeros().toPlainString();
                if (hasExpired) {
                    missingDetails.add(label + " (cần " + kgText + " kg — lô tại kho đã quá hạn sử dụng)");
                } else if (hasHeld) {
                    missingDetails.add(label + " (cần " + kgText + " kg — lô tại kho đang bị cách ly KCS)");
                } else {
                    missingDetails.add(label + " (cần " + kgText + " kg — kho này đã hết tồn)");
                }
                continue;
            }

            BigDecimal toPrepare = remaining.min(availableHere);
            var productAllocs = fefo.allocate(stockViews, keys, toPrepare, today);
            for (var a : productAllocs) {
                lines.add(new StockReservation.Allocation(a.balanceId(), a.quantityKg()));
                affectedLotIds.add(a.lotId());
            }
        }
        if (lines.isEmpty()) {
            if (!anyRemaining && firstConversionIssue == null) {
                throw new ConflictException("Đơn hàng này đã được giữ hoặc xuất đủ số lượng.");
            }
            if (firstConversionIssue != null) {
                throw new ConflictException(firstConversionIssue);
            }
            if (!missingDetails.isEmpty()) {
                throw new ConflictException(
                        "Không thể chuẩn bị tại kho này: "
                                + String.join("; ", missingDetails)
                                + ". Hãy nhập thêm lô mới hoặc chuyển sang kho khác có tồn.");
            }
            throw new ConflictException(
                    "Kho này chưa có tồn khả dụng cho các sản phẩm còn thiếu của đơn hàng.");
        }
        var reservation =
                newReservation(
                        warehouseId,
                        orderId,
                        actor,
                        Instant.now().plusSeconds(24 * 60 * 60),
                        lines);
        var saved = reservations.saveAndFlush(reservation);
        farmerInventory.syncHarvestLotsFromWarehouse(new ArrayList<>(affectedLotIds));
        events.publishEvent(new Changed(warehouseId, "RESERVATION_CREATED"));
        return view(saved);
    }

    private StockReservation newReservation(UUID warehouseId, Long orderId, String actor,
            Instant expiresAt, List<StockReservation.Allocation> lines) {
        var reservation = new StockReservation();
        reservation.setWarehouseId(warehouseId);
        reservation.setOrderId(orderId);
        reservation.setCreatedBy(actor);
        reservation.setExpiresAt(expiresAt);
        reservation.setLines(new ArrayList<>(lines));
        return reservation;
    }

    private BigDecimal allocatedToOrder(Long orderId, String product) {
        var orderReservations = reservations.findByOrderId(orderId);
        if (orderReservations.isEmpty()) return BigDecimal.ZERO;
        var now = Instant.now();
        Map<UUID, Set<UUID>> idsByWarehouse = new HashMap<>();
        for (var reservation : orderReservations) {
            var set = idsByWarehouse.computeIfAbsent(reservation.getWarehouseId(), k -> new HashSet<>());
            for (var line : reservation.getLines()) set.add(line.getBalanceId());
        }
        Map<UUID, StockBalance> balanceMap = new HashMap<>();
        for (var entry : idsByWarehouse.entrySet()) {
            balanceMap.putAll(inventory.balancesById(entry.getKey(), entry.getValue()));
        }
        var keys = orders.stockKeys(orderId, product);
        BigDecimal total = BigDecimal.ZERO;
        for (var reservation : orderReservations) {
            boolean active =
                    reservation.getStatus() == StockReservation.Status.ACTIVE
                            && reservation.getExpiresAt().isAfter(now);
            for (var line : reservation.getLines()) {
                var balance = balanceMap.get(line.getBalanceId());
                if (balance == null) {
                    balance = inventory.balance(reservation.getWarehouseId(), line.getBalanceId());
                }
                if (keys.contains(balance.getProductId()))
                    total = total.add(active ? line.getQuantityKg() : line.getDispatchedKg());
            }
        }
        return total;
    }

    @Transactional
    public ReservationView release(UUID warehouseId, UUID id) {
        inventory.lock(warehouseId, null);
        var reservation = get(warehouseId, id);
        if (reservation.getStatus() == StockReservation.Status.CONSUMED)
            throw new ConflictException("Reservation has already been dispatched");
        reservation.setStatus(StockReservation.Status.RELEASED);
        var saved = reservations.saveAndFlush(reservation);
        farmerInventory.syncHarvestLotsForReservations(List.of(saved));
        return view(saved);
    }

    @Transactional
    public ReservationView reconcile(UUID warehouseId, UUID id) {
        inventory.lock(warehouseId, null);
        var reservation = requireActive(warehouseId, id);
        var stock = inventory.nonZeroViews(warehouseId, id);
        Map<UUID, BalanceView> available = new HashMap<>();
        Map<UUID, BigDecimal> free = new HashMap<>();
        for (var balance : stock) {
            if (balance.availableKg().signum() > 0
                    && WarehouseExpiryPolicy.usableOn(
                            balance.expiryDate(), InventoryService.today())) {
                available.put(balance.id(), balance);
                free.put(balance.id(), balance.availableKg());
            }
        }
        Map<UUID, StockReservation.Allocation> result = new TreeMap<>();
        record Missing(UUID balanceId, String product, BigDecimal quantity) {}
        List<Missing> missing = new ArrayList<>();
        var lineBalanceIds =
                reservation.getLines().stream()
                        .map(StockReservation.Allocation::getBalanceId)
                        .distinct()
                        .toList();
        var lineBalanceMap = inventory.balancesById(warehouseId, lineBalanceIds);
        // Protect every valid original allocation before assigning replacement stock.
        for (var line : reservation.getLines()) {
            var balance = lineBalanceMap.get(line.getBalanceId());
            if (balance == null) {
                throw new ResourceNotFoundException("Stock balance not found");
            }
            BigDecimal pending = line.remainingKg();
            if (pending.signum() == 0 || available.containsKey(balance.getId())) {
                merge(result, balance.getId(), line.getQuantityKg(), line.getDispatchedKg());
                if (pending.signum() > 0) {
                    BigDecimal remaining = free.get(balance.getId()).subtract(pending);
                    if (remaining.signum() < 0)
                        throw new ConflictException("Existing reservations exceed available stock");
                    free.put(balance.getId(), remaining);
                }
            } else {
                if (line.getDispatchedKg().signum() > 0)
                    merge(result, balance.getId(), line.getDispatchedKg(), line.getDispatchedKg());
                missing.add(new Missing(balance.getId(), balance.getProductId(), pending));
            }
        }
        var aliases = orders.legacyStockNames(reservation.getOrderId());
        for (var item : missing) {
            var keys = new HashSet<>(Set.of(item.product()));
            aliases.forEach((product, alias) -> {
                if (product.equals(item.product())) keys.add(alias);
                if (alias.equals(item.product())) keys.add(product);
            });
            BigDecimal supply =
                    available.values().stream()
                            .filter(b -> keys.contains(b.productId()))
                            .map(b -> free.get(b.id()))
                            .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal replace = supply.min(item.quantity());
            if (replace.signum() > 0) {
                var candidates =
                        available.values().stream()
                                .map(
                                        b ->
                                                new BalanceView(
                                                        b.id(),
                                                        b.warehouseId(),
                                                        b.locationId(),
                                                        b.lotId(),
                                                        b.productId(),
                                                        b.lotCode(),
                                                        b.expiryDate(),
                                                        b.quantityKg(),
                                                        BigDecimal.ZERO,
                                                        free.get(b.id()),
                                                        b.held(),
                                                        b.receivedAt()))
                                .toList();
                for (var allocation :
                        fefo.allocate(
                                candidates, keys, replace, InventoryService.today())) {
                    merge(result, allocation.balanceId(), allocation.quantityKg(), BigDecimal.ZERO);
                    free.compute(
                            allocation.balanceId(),
                            (key, value) -> value.subtract(allocation.quantityKg()));
                }
            }
            BigDecimal unresolved = item.quantity().subtract(replace);
            if (unresolved.signum() > 0)
                merge(result, item.balanceId(), unresolved, BigDecimal.ZERO);
        }
        reservation.setLines(new ArrayList<>(result.values()));
        var saved = reservations.saveAndFlush(reservation);
        Set<String> affected = new TreeSet<>();
        lineBalanceMap.values().forEach(balance -> affected.add(balance.getLotId()));
        result.keySet().stream().map(available::get).filter(Objects::nonNull)
                .forEach(balance -> affected.add(balance.lotId()));
        farmerInventory.syncHarvestLotsFromWarehouse(affected);
        return view(saved);
    }

    private void merge(
            Map<UUID, StockReservation.Allocation> target,
            UUID balanceId,
            BigDecimal quantity,
            BigDecimal dispatched) {
        var allocation =
                target.computeIfAbsent(
                        balanceId, key -> new StockReservation.Allocation(key, BigDecimal.ZERO));
        allocation.setQuantityKg(allocation.getQuantityKg().add(quantity));
        allocation.setDispatchedKg(allocation.getDispatchedKg().add(dispatched));
    }

    @Transactional
    public void consume(UUID warehouseId, UUID id, Map<UUID, BigDecimal> quantities) {
        inventory.lock(warehouseId, null);
        var reservation = requireActive(warehouseId, id);
        Map<UUID, StockReservation.Allocation> allocations = new HashMap<>();
        for (var line : reservation.getLines()) allocations.put(line.getBalanceId(), line);
        for (var entry : quantities.entrySet()) {
            var line = allocations.get(entry.getKey());
            if (line == null
                    || entry.getValue().signum() <= 0
                    || entry.getValue().compareTo(line.remainingKg()) > 0)
                throw new ConflictException("Dispatch exceeds the remaining reservation");
            line.setDispatchedKg(line.getDispatchedKg().add(entry.getValue()));
        }
        if (reservation.getLines().stream().allMatch(line -> line.remainingKg().signum() == 0))
            reservation.setStatus(StockReservation.Status.CONSUMED);
        reservations.saveAndFlush(reservation);
        farmerInventory.syncHarvestLotsForReservations(List.of(reservation));
    }

    public StockReservation get(UUID warehouseId, UUID id) {
        return reservations
                .findByIdAndWarehouseId(id, warehouseId)
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found"));
    }

    @Transactional(readOnly = true)
    public ReservationView getView(UUID warehouseId, UUID id) {
        return view(get(warehouseId, id));
    }

    public StockReservation requireActive(UUID warehouseId, UUID id) {
        var reservation = get(warehouseId, id);
        if (reservation.getStatus() != StockReservation.Status.ACTIVE
                || !reservation.getExpiresAt().isAfter(Instant.now()))
            throw new ConflictException("Reservation is expired or no longer active");
        orders.lockReadyForDispatch(reservation.getOrderId());
        var lineBalanceIds = reservation.getLines().stream()
                .map(StockReservation.Allocation::getBalanceId)
                .toList();
        var balanceMap = inventory.balancesById(warehouseId, lineBalanceIds);
        Set<String> products = new HashSet<>();
        for (var line : reservation.getLines()) {
            var balance = balanceMap.get(line.getBalanceId());
            if (balance == null) balance = inventory.balance(warehouseId, line.getBalanceId());
            products.add(balance.getProductId());
        }
        for (String product : products)
            if (allocatedToOrder(reservation.getOrderId(), product)
                            .compareTo(
                                    orders.demandKg(warehouseId, reservation.getOrderId(), product))
                    > 0)
                throw new ConflictException(
                        "Order quantity changed; reconcile reservations before dispatch");
        return reservation;
    }

    @Transactional(readOnly = true)
    public List<ReservationView> list(UUID warehouseId, int page) {
        inventory.requireWarehouse(warehouseId);
        var rows = reservations.findByWarehouseIdOrderByCreatedAtDesc(warehouseId, PageRequest.of(page, 100));
        if (rows.isEmpty()) return List.of();
        var orderIds = rows.stream().map(StockReservation::getOrderId).distinct().toList();
        var codes = orders.codes(orderIds);
        var statuses = orders.statuses(orderIds);
        var balanceIds = rows.stream()
                .flatMap(r -> r.getLines().stream())
                .map(StockReservation.Allocation::getBalanceId)
                .toList();
        var balanceMap = inventory.balancesById(warehouseId, balanceIds);
        return rows
                .stream()
                .map(row -> view(row, codes.get(row.getOrderId()), statuses.get(row.getOrderId()), balanceMap))
                .toList();
    }

    public ReservationView view(StockReservation reservation) {
        var balanceIds = reservation.getLines().stream()
                .map(StockReservation.Allocation::getBalanceId)
                .toList();
        var balanceMap = inventory.balancesById(reservation.getWarehouseId(), balanceIds);
        var orderIdList = List.of(reservation.getOrderId());
        return view(
                reservation,
                orders.codes(orderIdList).get(reservation.getOrderId()),
                orders.statuses(orderIdList).get(reservation.getOrderId()),
                balanceMap);
    }

    private ReservationView view(
            StockReservation reservation,
            String orderCode,
            String orderStatus,
            Map<UUID, StockBalance> balanceMap) {
        Map<String, String> productNames = inventory.resolveProductNames(
                balanceMap.values().stream().map(StockBalance::getProductId).distinct().toList());
        var lines =
                reservation.getLines().stream()
                        .map(
                                a -> {
                                    var balance = balanceMap.get(a.getBalanceId());
                                    if (balance == null) {
                                        balance =
                                                inventory.balance(
                                                        reservation.getWarehouseId(),
                                                        a.getBalanceId());
                                    }
                                    return new AllocationView(
                                            balance.getId(),
                                            balance.getLotId(),
                                            balance.getLocationId(),
                                            balance.getLotCode(),
                                            balance.getExpiryDate(),
                                            a.getQuantityKg(),
                                            a.getDispatchedKg(),
                                            balance.getProductId(),
                                            productNames.getOrDefault(
                                                    balance.getProductId(), balance.getProductId()));
                                })
                        .toList();
        String status = reservation.getStatus().name();
        if (reservation.getStatus() == StockReservation.Status.ACTIVE
                && !reservation.getExpiresAt().isAfter(Instant.now())) {
            status = StockReservation.Status.EXPIRED.name();
        } else if (reservation.getStatus() == StockReservation.Status.ACTIVE
                && reservation.getLines().stream()
                        .anyMatch(a -> a.getDispatchedKg().signum() > 0)) {
            status = "PARTIALLY_CONSUMED";
        }
        return new ReservationView(
                reservation.getId(),
                reservation.getOrderId(),
                status,
                reservation.getExpiresAt(),
                lines,
                orderCode,
                orderStatus);
    }

    private UUID selectSingleWarehouseIfPreferred(
            List<UUID> warehouseIds,
            Map<UUID, List<BalanceView>> stockByWarehouse,
            Map<String, Set<String>> keysByProduct,
            Map<String, BigDecimal> demandByProduct,
            Map<UUID, Integer> geoTiers,
            LocalDate today) {
        if (demandByProduct.isEmpty() || warehouseIds.isEmpty()) return null;
        List<UUID> fullFulfillers = new ArrayList<>();
        Map<UUID, LocalDate> earliestByWarehouse = new HashMap<>();
        for (UUID wId : warehouseIds) {
            var views = stockByWarehouse.getOrDefault(wId, List.of());
            boolean canFulfillAll = true;
            LocalDate earliest = null;
            for (var entry : demandByProduct.entrySet()) {
                var keys = keysByProduct.get(entry.getKey());
                BigDecimal avail = BigDecimal.ZERO;
                for (var b : views) {
                    if (isEligibleForKeys(b, keys, today)) {
                        avail = avail.add(b.availableKg());
                        if (earliest == null || b.expiryDate().isBefore(earliest)) {
                            earliest = b.expiryDate();
                        }
                    }
                }
                if (avail.compareTo(entry.getValue()) < 0) {
                    canFulfillAll = false;
                    break;
                }
            }
            if (canFulfillAll) {
                fullFulfillers.add(wId);
                earliestByWarehouse.put(wId, earliest == null ? LocalDate.MAX : earliest);
            }
        }
        if (fullFulfillers.isEmpty()) return null;
        fullFulfillers.sort(
                Comparator.comparingInt((UUID id) -> geoTiers.getOrDefault(id, 2))
                        .thenComparing(id -> earliestByWarehouse.getOrDefault(id, LocalDate.MAX))
                        .thenComparing(Comparator.naturalOrder()));
        UUID best = fullFulfillers.getFirst();
        int bestTier = geoTiers.getOrDefault(best, 2);
        int closestTierWithStock =
                geoTiers.values().stream().mapToInt(Integer::intValue).min().orElse(2);
        boolean hasGeoSignal =
                geoTiers.values().stream().distinct().count() > 1 || bestTier < 2;
        if (hasGeoSignal) {
            // Prefer single-warehouse fulfillment if it is in the customer's province/region (tier <= 1)
            // or no strictly closer warehouse holds stock for this order.
            return (bestTier <= 1 || bestTier <= closestTierWithStock) ? best : null;
        }
        // Without geo differentiation, avoid splitting unless another warehouse holds an urgent
        // near-expiry lot (<= 3 days) that expires earlier than the single-warehouse candidate.
        LocalDate urgentCutoff = today.plusDays(3);
        LocalDate bestEarliest = earliestByWarehouse.getOrDefault(best, LocalDate.MAX);
        for (UUID other : warehouseIds) {
            if (other.equals(best)) continue;
            for (var entry : keysByProduct.entrySet()) {
                for (var b : stockByWarehouse.getOrDefault(other, List.of())) {
                    if (isEligibleForKeys(b, entry.getValue(), today)
                            && !b.expiryDate().isAfter(urgentCutoff)
                            && b.expiryDate().isBefore(bestEarliest)) {
                        return null;
                    }
                }
            }
        }
        return best;
    }

    private List<AllocationView> allocateByGeoTierFefo(
            Set<UUID> productWarehouses,
            Map<UUID, List<BalanceView>> stockByWarehouse,
            Map<UUID, Integer> geoTiers,
            Set<String> keys,
            BigDecimal demand,
            LocalDate today,
            Map<UUID, UUID> warehouseByBalance) {
        Map<Integer, List<UUID>> byTier = new TreeMap<>();
        for (UUID wId : productWarehouses) {
            byTier.computeIfAbsent(geoTiers.getOrDefault(wId, 2), k -> new ArrayList<>()).add(wId);
        }
        BigDecimal remaining = demand;
        List<AllocationView> combined = new ArrayList<>();
        for (var tierWarehouses : byTier.values()) {
            if (remaining.signum() == 0) break;
            List<BalanceView> tierViews = new ArrayList<>();
            BigDecimal tierAvailable = BigDecimal.ZERO;
            for (UUID wId : tierWarehouses) {
                for (var b : stockByWarehouse.getOrDefault(wId, List.of())) {
                    tierViews.add(b);
                    warehouseByBalance.put(b.id(), b.warehouseId());
                    if (isEligibleForKeys(b, keys, today)) {
                        tierAvailable = tierAvailable.add(b.availableKg());
                    }
                }
            }
            if (tierAvailable.signum() <= 0) continue;
            BigDecimal take = remaining.min(tierAvailable);
            combined.addAll(fefo.allocate(tierViews, keys, take, today));
            remaining = remaining.subtract(take);
        }
        if (remaining.signum() > 0) {
            throw new ConflictException("Insufficient eligible stock");
        }
        return List.copyOf(combined);
    }

    private boolean isEligibleForKeys(BalanceView b, Set<String> keys, LocalDate today) {
        return keys.contains(b.productId())
                && !b.held()
                && WarehouseExpiryPolicy.usableOn(b.expiryDate(), today)
                && b.availableKg().signum() > 0;
    }

    private Map<UUID, Integer> computeGeoTiers(
            List<UUID> warehouseIds, Map<UUID, Warehouse> warehouseMeta, String receiverAddress) {
        Map<UUID, Integer> tiers = new HashMap<>();
        String address = foldVietnamese(receiverAddress);
        if (address.isBlank() || warehouseMeta.isEmpty()) {
            for (UUID id : warehouseIds) tiers.put(id, 2);
            return tiers;
        }
        String targetRegion = inferRegionFromAddress(address);
        for (UUID id : warehouseIds) {
            Warehouse w = warehouseMeta.get(id);
            if (w == null) {
                tiers.put(id, 2);
                continue;
            }
            if (matchesWarehouseProvince(w, address)) {
                tiers.put(id, 0);
            } else {
                String whRegion = normalizeRegionCode(w.getRegion());
                if (targetRegion != null && targetRegion.equals(whRegion)) {
                    tiers.put(id, 1);
                } else if (targetRegion != null
                        && whRegion != null
                        && isAdjacentRegion(targetRegion, whRegion)) {
                    tiers.put(id, 2);
                } else if (targetRegion != null && whRegion != null) {
                    tiers.put(id, 3);
                } else {
                    tiers.put(id, 2);
                }
            }
        }
        return tiers;
    }

    private boolean matchesWarehouseProvince(Warehouse w, String foldedAddress) {
        String province = foldVietnamese(w.getProvince());
        if (!province.isBlank()) {
            if (foldedAddress.contains(province)) return true;
            if ((province.contains("ho chi minh") || province.equals("tphcm") || province.equals("hcm"))
                    && (foldedAddress.contains("ho chi minh")
                            || foldedAddress.contains("tphcm")
                            || foldedAddress.contains("tp hcm")
                            || foldedAddress.contains("sai gon")
                            || foldedAddress.contains("thu duc"))) {
                return true;
            }
            if ((province.contains("ha noi") || province.equals("hn"))
                    && (foldedAddress.contains("ha noi") || foldedAddress.contains("hanoi"))) {
                return true;
            }
            if (province.contains("lam dong")
                    && (foldedAddress.contains("da lat") || foldedAddress.contains("lam dong"))) {
                return true;
            }
            if (province.contains("khanh hoa")
                    && (foldedAddress.contains("nha trang") || foldedAddress.contains("khanh hoa"))) {
                return true;
            }
        }
        String loc = foldVietnamese(w.getLocation());
        return !loc.isBlank() && loc.length() >= 4 && foldedAddress.contains(loc);
    }

    private String inferRegionFromAddress(String address) {
        if (containsAny(
                address,
                "ho chi minh",
                "tphcm",
                "tp hcm",
                "sai gon",
                "thu duc",
                "binh duong",
                "dong nai",
                "bien hoa",
                "vung tau",
                "ba ria",
                "tay ninh",
                "binh phuoc")) {
            return "MIEN_NAM";
        }
        if (containsAny(
                address,
                "can tho",
                "long an",
                "tien giang",
                "my tho",
                "ben tre",
                "vinh long",
                "tra vinh",
                "dong thap",
                "an giang",
                "long xuyen",
                "kien giang",
                "phu quoc",
                "hau giang",
                "soc trang",
                "bac lieu",
                "ca mau")) {
            return "DONG_BANG_SONG_CUU_LONG";
        }
        if (containsAny(
                address,
                "lam dong",
                "da lat",
                "dak lak",
                "buon ma thuot",
                "gia lai",
                "pleiku",
                "kon tum",
                "dak nong")) {
            return "TAY_NGUYEN";
        }
        if (containsAny(
                address,
                "da nang",
                "hue",
                "quang nam",
                "hoi an",
                "quang ngai",
                "binh dinh",
                "quy nhon",
                "phu yen",
                "khanh hoa",
                "nha trang",
                "ninh thuan",
                "binh thuan",
                "phan thiet",
                "quang binh",
                "quang tri",
                "ha tinh",
                "nghe an",
                "thanh hoa")) {
            return "MIEN_TRUNG";
        }
        if (containsAny(
                address,
                "ha noi",
                "hanoi",
                "hai phong",
                "quang ninh",
                "ha long",
                "bac ninh",
                "hung yen",
                "hai duong",
                "vinh phuc",
                "thai nguyen",
                "nam dinh",
                "ninh binh",
                "bac giang",
                "phu tho",
                "lao cai",
                "son la")) {
            return "MIEN_BAC";
        }
        return null;
    }

    private String normalizeRegionCode(String region) {
        if (region == null || region.isBlank()) return null;
        String norm = foldVietnamese(region).replace(' ', '_').toUpperCase(Locale.ROOT);
        if (norm.contains("CUU_LONG") || norm.contains("DBSCL") || norm.contains("MIEN_TAY")) {
            return "DONG_BANG_SONG_CUU_LONG";
        }
        if (norm.contains("NAM")) return "MIEN_NAM";
        if (norm.contains("TAY_NGUYEN")) return "TAY_NGUYEN";
        if (norm.contains("TRUNG")) return "MIEN_TRUNG";
        if (norm.contains("BAC")) return "MIEN_BAC";
        return norm;
    }

    private boolean isAdjacentRegion(String r1, String r2) {
        Set<String> pair = Set.of(r1, r2);
        return pair.equals(Set.of("MIEN_NAM", "DONG_BANG_SONG_CUU_LONG"))
                || pair.equals(Set.of("MIEN_NAM", "TAY_NGUYEN"))
                || pair.equals(Set.of("TAY_NGUYEN", "MIEN_TRUNG"))
                || pair.equals(Set.of("MIEN_TRUNG", "MIEN_BAC"));
    }

    private boolean containsAny(String haystack, String... needles) {
        for (String needle : needles) {
            if (haystack.contains(needle)) return true;
        }
        return false;
    }

    private String foldVietnamese(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String replaced = raw.replace('đ', 'd').replace('Đ', 'D');
        String decomposed = Normalizer.normalize(replaced, Normalizer.Form.NFD);
        return decomposed
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replaceAll("[^\\p{Alnum}\\s]", " ")
                .replaceAll("\\s+", " ")
                .trim()
                .toLowerCase(Locale.ROOT);
    }
}
