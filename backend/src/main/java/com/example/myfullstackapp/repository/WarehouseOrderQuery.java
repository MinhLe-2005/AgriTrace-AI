package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.dto.distributor.OrderWarehousePreparation;
import com.example.myfullstackapp.dto.distributor.OrderWarehousePreparation.Status;
import com.example.myfullstackapp.exception.*;
import com.example.myfullstackapp.service.WarehouseWeightService;

import lombok.RequiredArgsConstructor;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.regex.*;

@Repository
@RequiredArgsConstructor
public class WarehouseOrderQuery {
    private final JdbcTemplate jdbc;
    private final WarehouseWeightService weights;
    private static final Set<String> CLOSED = Set.of("CANCELLED", "CANCELED", "DELIVERED", "COMPLETED", "REFUNDED");
    private static final Pattern QUANTITY = Pattern.compile("^([0-9]+(?:\\.[0-9]{1,3})?)(?:\\s+(.+)|([^0-9.\\s].*))?$");
    private static final String PRODUCT_KEY = "coalesce('SKU:' || (to_jsonb(i)->>'product_id'), i.name)";
    public record OrderHeader(long id, String code, String status) {}

    public void lockOpen(Long orderId) {
        var states =
                jdbc.queryForList(
                        "select status from agri_orders where id=? for update",
                        String.class,
                        orderId);
        if (states.isEmpty()) throw new ResourceNotFoundException("Order not found");
        requireOpen(states.getFirst());
    }

    public void lockReadyForDispatch(Long orderId) {
        var states =
                jdbc.queryForList(
                        "select status from agri_orders where id=? for update",
                        String.class,
                        orderId);
        if (states.isEmpty()) throw new ResourceNotFoundException("Order not found");
        String status = states.getFirst();
        requireOpen(status);
        if ("PENDING_PAYMENT".equalsIgnoreCase(status.trim())) {
            throw new ConflictException(
                    "Đơn hàng chưa hoàn tất thanh toán (PENDING_PAYMENT), chưa thể xuất kho.");
        }
    }

    public Map<Long, String> statuses(Collection<Long> orderIds) {
        if (orderIds == null || orderIds.isEmpty()) return Map.of();
        String params = String.join(",", Collections.nCopies(orderIds.size(), "?"));
        Map<Long, String> statuses = new HashMap<>();
        jdbc.query(
                "select id, status from agri_orders where id in (" + params + ")",
                rs -> {
                    statuses.put(rs.getLong(1), rs.getString(2));
                },
                orderIds.toArray());
        return statuses;
    }

    private void requireOpen(String status) {
        if (status == null || status.isBlank() || CLOSED.contains(status.trim().toUpperCase(Locale.ROOT)))
            throw new ConflictException("Order is already closed");
    }

    public OrderHeader lookupOpen(String reference) {
        String ref = reference.trim();
        Long numericId = null;
        if (ref.matches("[0-9]{1,19}")) {
            try {
                numericId = Long.valueOf(ref);
            } catch (NumberFormatException ignored) {
                // A numeric order code may exceed the database ID range.
            }
        }
        var results = jdbc.query("""
                select id, order_code, status from agri_orders
                where upper(order_code)=upper(?) or id=?
                order by case when upper(order_code)=upper(?) then 0 else 1 end
                limit 1
                """, (rs, n) -> new OrderHeader(rs.getLong(1), rs.getString(2), rs.getString(3)),
                ref, numericId, ref);
        if (results.isEmpty()) throw new ResourceNotFoundException("Order not found");
        var order = results.getFirst();
        requireOpen(order.status());
        return order;
    }

    public Map<Long, String> codes(Collection<Long> orderIds) {
        if (orderIds.isEmpty()) return Map.of();
        String params = String.join(",", Collections.nCopies(orderIds.size(), "?"));
        Map<Long, String> codes = new HashMap<>();
        jdbc.query("select id, order_code from agri_orders where id in (" + params + ")",
                rs -> { codes.put(rs.getLong(1), rs.getString(2)); }, orderIds.toArray());
        return codes;
    }

    public Map<Long, Map<String, String>> itemLotSummaries(Collection<Long> orderIds) {
        if (orderIds == null || orderIds.isEmpty()) return Map.of();
        String params = String.join(",", Collections.nCopies(orderIds.size(), "?"));
        Map<Long, Map<String, Map<String, BigDecimal>>> grouped = new HashMap<>();
        jdbc.query("""
                select r.order_id, b.product_id, b.lot_code,
                       sum(case when l.dispatched_kg > 0 then l.dispatched_kg
                                when r.status = 'ACTIVE' and r.expires_at > current_timestamp then l.quantity_kg
                                else 0 end) as qty_kg
                from wh_reservations r
                join wh_reservation_lines l on l.reservation_id = r.id
                join wh_stock_balances b on b.id = l.balance_id
                where r.order_id in (%s)
                group by r.order_id, b.product_id, b.lot_code
                order by r.order_id, b.product_id, b.lot_code
                """.formatted(params), rs -> {
                    BigDecimal qty = rs.getBigDecimal("qty_kg");
                    String lotCode = rs.getString("lot_code");
                    if (qty == null || qty.signum() <= 0 || lotCode == null || lotCode.isBlank()) return;
                    grouped.computeIfAbsent(rs.getLong("order_id"), k -> new HashMap<>())
                            .computeIfAbsent(rs.getString("product_id"), k -> new LinkedHashMap<>())
                            .merge(lotCode, qty, BigDecimal::add);
                }, orderIds.toArray());
        Map<Long, Map<String, String>> result = new HashMap<>();
        grouped.forEach((orderId, byProduct) -> {
            Map<String, String> formatted = new HashMap<>();
            byProduct.forEach((productKey, byLot) -> {
                String summary = byLot.entrySet().stream()
                        .map(e -> e.getKey() + " (" + e.getValue().stripTrailingZeros().toPlainString() + " kg)")
                        .collect(java.util.stream.Collectors.joining(" · "));
                formatted.put(productKey, summary);
            });
            result.put(orderId, formatted);
        });
        return result;
    }

    public List<String> products(long orderId) {
        return jdbc.queryForList("select distinct " + PRODUCT_KEY
                        + " from agri_order_items i where order_id=? order by 1", String.class, orderId);
    }

    public Map<String, String> legacyStockNames(long orderId) {
        Map<String, String> names = new HashMap<>();
        jdbc.query("select " + PRODUCT_KEY + ", to_jsonb(i)->>'legacy_stock_name'"
                        + " from agri_order_items i where order_id=?",
                rs -> {
                    String alias = rs.getString(2);
                    if (alias != null) names.put(rs.getString(1), alias);
                }, orderId);
        return names;
    }

    public Set<String> stockKeys(long orderId, String product) {
        String alias = legacyStockNames(orderId).get(product);
        return alias == null ? Set.of(product) : Set.of(product, alias);
    }

    private BigDecimal byProduct(Map<String, BigDecimal> amounts, String product, String alias) {
        return amounts.getOrDefault(product, BigDecimal.ZERO)
                .add(alias == null ? BigDecimal.ZERO : amounts.getOrDefault(alias, BigDecimal.ZERO));
    }

    public Map<String, BigDecimal> allocatedKg(long orderId) {
        Map<String, BigDecimal> amounts = new HashMap<>();
        jdbc.query("""
                select b.product_id, sum(case when r.status='ACTIVE' and r.expires_at > current_timestamp
                    then l.quantity_kg else l.dispatched_kg end)
                from wh_reservations r join wh_reservation_lines l on l.reservation_id=r.id
                join wh_stock_balances b on b.id=l.balance_id
                where r.order_id=? group by b.product_id
                """, rs -> { amounts.put(rs.getString(1), rs.getBigDecimal(2)); }, orderId);
        var aliases = legacyStockNames(orderId);
        if (aliases.isEmpty()) return amounts;
        Map<String, BigDecimal> result = new HashMap<>();
        for (String product : products(orderId))
            result.put(product, byProduct(amounts, product, aliases.get(product)));
        return result;
    }

    public List<OrderHeader> paidOrdersWithExpiredStock(UUID warehouseId) {
        return jdbc.query("""
                select o.id, o.order_code, o.status
                from agri_orders o
                where (o.status='PAID' or o.paid_at is not null)
                  and o.status in ('PAID','CONFIRMED','PROCESSING')
                  and coalesce(o.payment_ref,'') not like 'PAYOS-DEMO-%'
                  and exists (select 1 from wh_reservations r
                              where r.order_id=o.id and r.warehouse_id=?
                                and (r.status='EXPIRED'
                                     or (r.status='ACTIVE' and r.expires_at<=current_timestamp))
                                and exists (select 1 from wh_reservation_lines l
                                            where l.reservation_id=r.id and l.quantity_kg>l.dispatched_kg))
                order by o.id desc
                """, (rs, index) -> new OrderHeader(rs.getLong(1), rs.getString(2), rs.getString(3)), warehouseId);
    }

    public Map<String, OrderWarehousePreparation> preparation(Collection<String> orderCodes) {
        if (orderCodes.isEmpty()) return Map.of();
        String parameters = String.join(",", Collections.nCopies(orderCodes.size(), "?"));
        var rows = jdbc.query("""
                select o.id as order_id, o.order_code, r.warehouse_id,
                       w.code as warehouse_code, w.name as warehouse_name, w.location as warehouse_location,
                       r.status='ACTIVE' and r.expires_at>current_timestamp
                       and exists (select 1 from wh_reservation_lines l
                                   where l.reservation_id=r.id and l.quantity_kg>l.dispatched_kg) as reserved,
                       d.status as document_status, s.id as shipment_id, s.shipment_code
                from agri_orders o
                join wh_reservations r on r.order_id=o.id
                left join warehouses w on w.id=r.warehouse_id
                left join wh_documents d on d.reservation_id=r.id and d.type='OUTBOUND'
                      and d.status in ('CONFIRMED','HANDED_OVER')
                left join agri_shipments s on s.id=d.handover_shipment_id
                where o.order_code in (%s)
                """.formatted(parameters),
                (rs, index) -> new PreparationRow(
                        rs.getLong("order_id"),
                        rs.getString("order_code"),
                        rs.getObject("warehouse_id", UUID.class),
                        rs.getString("warehouse_code"),
                        rs.getString("warehouse_name"),
                        rs.getString("warehouse_location"),
                        rs.getBoolean("reserved"),
                        rs.getString("document_status"),
                        rs.getObject("shipment_id", Long.class),
                        rs.getString("shipment_code")),
                orderCodes.toArray());
        Map<String, List<PreparationRow>> byOrder = new HashMap<>();
        rows.forEach(row -> byOrder.computeIfAbsent(row.orderCode(), key -> new ArrayList<>()).add(row));
        Map<String, OrderWarehousePreparation> result = new HashMap<>();
        byOrder.forEach((code, data) -> {
            var activeRows = data.stream()
                    .filter(row -> row.reserved() || row.documentStatus() != null)
                    .toList();
            if (activeRows.isEmpty()) return;
            boolean reserved = activeRows.stream().anyMatch(PreparationRow::reserved);
            boolean dispatched = activeRows.stream().anyMatch(row -> row.documentStatus() != null);
            int totalWarehouses = (int) activeRows.stream()
                    .map(PreparationRow::warehouseId)
                    .filter(Objects::nonNull)
                    .distinct()
                    .count();
            int handedOverWarehouses = (int) activeRows.stream()
                    .filter(row -> "HANDED_OVER".equals(row.documentStatus()) && row.warehouseId() != null)
                    .map(PreparationRow::warehouseId)
                    .distinct()
                    .count();
            Status status;
            if (!dispatched) status = Status.RESERVED;
            else if (reserved) status = Status.PARTIALLY_DISPATCHED;
            else if (handedOverWarehouses >= Math.max(1, totalWarehouses)
                    && activeRows.stream().map(PreparationRow::shipmentId).filter(Objects::nonNull).distinct()
                            .anyMatch(id -> preparationHandoverComplete(activeRows.getFirst().orderId(), id)))
                status = Status.HANDED_OVER;
            else if (handedOverWarehouses > 0 && handedOverWarehouses < totalWarehouses)
                status = Status.PARTIALLY_DISPATCHED;
            else status = Status.DISPATCHED;
            List<String> codes = activeRows.stream().map(PreparationRow::shipmentCode)
                    .filter(Objects::nonNull).distinct().sorted().toList();
            Map<UUID, OrderWarehousePreparation.WarehouseRef> warehouseRefs = new LinkedHashMap<>();
            for (var row : activeRows) {
                if (row.warehouseId() == null) continue;
                boolean rowHandedOver = "HANDED_OVER".equals(row.documentStatus());
                warehouseRefs.compute(
                        row.warehouseId(),
                        (whId, existing) ->
                                existing == null
                                        ? new OrderWarehousePreparation.WarehouseRef(
                                                whId,
                                                row.warehouseCode(),
                                                row.warehouseName(),
                                                row.warehouseLocation(),
                                                rowHandedOver)
                                        : new OrderWarehousePreparation.WarehouseRef(
                                                whId,
                                                existing.code(),
                                                existing.name(),
                                                existing.location(),
                                                existing.handedOver() || rowHandedOver));
            }
            result.put(
                    code,
                    new OrderWarehousePreparation(
                            status,
                            codes,
                            totalWarehouses,
                            handedOverWarehouses,
                            List.copyOf(warehouseRefs.values())));
        });
        return result;
    }

    private boolean preparationHandoverComplete(long orderId, long shipmentId) {
        try {
            return hasCompleteHandover(orderId, shipmentId);
        } catch (WarehouseIntegrationException unsupportedLegacyQuantity) {
            return false;
        }
    }

    private record PreparationRow(
            long orderId,
            String orderCode,
            UUID warehouseId,
            String warehouseCode,
            String warehouseName,
            String warehouseLocation,
            boolean reserved,
            String documentStatus,
            Long shipmentId,
            String shipmentCode) {}

    public BigDecimal demandKg(UUID warehouseId, Long orderId, String product) {
        return demandKg(orderId, product);
    }

    public int countReservedWarehouses(Long orderId) {
        if (orderId == null) return 0;
        Integer count = jdbc.queryForObject("""
                select count(distinct r.warehouse_id)
                from wh_reservations r
                where r.order_id = ?
                  and exists (
                      select 1 from wh_reservation_lines l
                      where l.reservation_id = r.id
                        and ((r.status = 'ACTIVE' and r.expires_at > current_timestamp and l.quantity_kg > 0)
                             or l.dispatched_kg > 0)
                  )
                """, Integer.class, orderId);
        return count == null ? 0 : count;
    }

    public boolean hasUndeliveredWarehousePortions(Long orderId, Long completingShipmentId) {
        if (orderId == null) return false;
        Boolean remaining = jdbc.queryForObject("""
                select exists (
                    select 1 from wh_reservations r
                    where r.order_id = ?
                      and exists (
                          select 1 from wh_reservation_lines rl2
                          where rl2.reservation_id = r.id
                            and ((r.status = 'ACTIVE' and r.expires_at > current_timestamp and rl2.quantity_kg > 0)
                                 or rl2.dispatched_kg > 0)
                      )
                      and (
                          (r.status = 'ACTIVE' and r.expires_at > current_timestamp
                           and exists (select 1 from wh_reservation_lines rl
                                       where rl.reservation_id = r.id and rl.quantity_kg > rl.dispatched_kg))
                          or not exists (
                              select 1 from wh_documents d
                              join agri_shipments s on s.id = d.handover_shipment_id
                              where d.reservation_id = r.id
                                and d.type = 'OUTBOUND'
                                and d.status = 'HANDED_OVER'
                                and (s.id = ? or s.status in ('DELIVERED', 'RECEIVED'))
                          )
                      )
                )
                """, Boolean.class, orderId, completingShipmentId);
        return Boolean.TRUE.equals(remaining);
    }

    public boolean hasCompleteHandover(Long orderId, Long shipmentId) {
        // ShipmentItem is the source of truth for shipments that allocate only
        // part of an order (or split one order over multiple trips).  The legacy
        // reservation-based calculation below compares against every allocation
        // at a warehouse, which can incorrectly block this shipment because a
        // different trip's reservation is still there.
        Map<String, BigDecimal> shipmentDemand = new HashMap<>();
        jdbc.query("""
                select si.product_id, sum(si.planned_quantity)
                from agri_shipment_items si
                join agri_order_items oi on oi.id=si.order_item_id
                where oi.order_id=? and si.shipment_id=?
                  and si.item_status <> 'CANCELLED'
                group by si.product_id
                """, rs -> {
                    BigDecimal val = rs.getBigDecimal(2);
                    if (val != null && val.signum() > 0)
                        shipmentDemand.put(rs.getString(1), val);
                }, orderId, shipmentId);
        if (!shipmentDemand.isEmpty()) {
            Map<String, BigDecimal> shipmentHandover = new HashMap<>();
            jdbc.query("""
                    select si.product_id, sum(l.quantity_kg)
                    from wh_documents d
                    join wh_reservations r on r.id=d.reservation_id
                    join wh_document_lines l on l.document_id=d.id
                    join agri_shipment_items si on si.id=l.shipment_item_id
                    join agri_order_items oi on oi.id=si.order_item_id
                    where d.type='OUTBOUND' and d.status='HANDED_OVER'
                      and r.order_id=? and d.handover_shipment_id=?
                      and oi.order_id=? and si.shipment_id=?
                      and si.item_status <> 'CANCELLED'
                    group by si.product_id
                    """, rs -> {
                        BigDecimal val = rs.getBigDecimal(2);
                        if (val != null && val.signum() > 0)
                            shipmentHandover.put(rs.getString(1), val);
                    }, orderId, shipmentId, orderId, shipmentId);
            return shipmentDemand.entrySet().stream().allMatch(entry ->
                    shipmentHandover.getOrDefault(entry.getKey(), BigDecimal.ZERO)
                            .compareTo(entry.getValue()) >= 0);
        }

        // Older shipments do not have ShipmentItem rows, so keep their
        // reservation and stock-balance based validation for compatibility.
        Map<String, BigDecimal> handedOver = new HashMap<>();
        Set<UUID> shipmentWarehouses = new HashSet<>();
        jdbc.query("""
                select d.warehouse_id, b.product_id, sum(l.quantity_kg)
                from wh_documents d join wh_reservations r on r.id=d.reservation_id
                join wh_document_lines l on l.document_id=d.id
                join wh_stock_balances b on b.warehouse_id=d.warehouse_id
                     and b.location_id=l.location_id and b.lot_id=l.lot_id
                where d.type='OUTBOUND' and d.status='HANDED_OVER'
                  and r.order_id=? and d.handover_shipment_id=?
                group by d.warehouse_id, b.product_id
                """, rs -> {
                    UUID whId = rs.getObject(1, UUID.class);
                    if (whId != null) shipmentWarehouses.add(whId);
                    handedOver.merge(rs.getString(2), rs.getBigDecimal(3), BigDecimal::add);
                }, orderId, shipmentId);
        if (handedOver.isEmpty() || shipmentWarehouses.isEmpty()) return false;
        var products = products(orderId);
        if (products.isEmpty()) return false;
        var aliases = legacyStockNames(orderId);
        var totalAllocated = allocatedKg(orderId);
        // Ensure full order demand is covered across all warehouses (no unreserved gap)
        boolean allOrderProductsCovered = products.stream().allMatch(product ->
                totalAllocated.getOrDefault(product, BigDecimal.ZERO).compareTo(demandKg(orderId, product)) >= 0);
        if (!allOrderProductsCovered) return false;

        // Ensure 100% of the reserved demand at the participating warehouse(s) for this shipment is handed over
        String whParams = String.join(",", Collections.nCopies(shipmentWarehouses.size(), "?"));
        List<Object> queryArgs = new ArrayList<>();
        queryArgs.add(orderId);
        queryArgs.addAll(shipmentWarehouses);
        Map<String, BigDecimal> warehouseDemand = new HashMap<>();
        jdbc.query("""
                select b.product_id, sum(case when r.status='ACTIVE' and r.expires_at > current_timestamp
                    then l.quantity_kg else l.dispatched_kg end)
                from wh_reservations r join wh_reservation_lines l on l.reservation_id=r.id
                join wh_stock_balances b on b.id=l.balance_id
                where r.order_id=? and r.warehouse_id in (%s)
                group by b.product_id
                """.formatted(whParams), rs -> {
                    BigDecimal val = rs.getBigDecimal(2);
                    if (val != null && val.signum() > 0) warehouseDemand.put(rs.getString(1), val);
                }, queryArgs.toArray());
        if (warehouseDemand.isEmpty()) return false;
        return warehouseDemand.entrySet().stream().allMatch(entry ->
                handedOver.getOrDefault(entry.getKey(), BigDecimal.ZERO).compareTo(entry.getValue()) >= 0);
    }

    private BigDecimal demandKg(Long orderId, String product) {
        record ItemQuantity(String quantity, String unit, String legacyStockName) {}
        var quantities = jdbc.query("select qty, to_jsonb(i)->>'ordered_unit', to_jsonb(i)->>'legacy_stock_name'"
                        + " from agri_order_items i where order_id=? and " + PRODUCT_KEY + "=?",
                (rs, n) -> new ItemQuantity(rs.getString(1), rs.getString(2), rs.getString(3)), orderId, product);
        if (quantities.isEmpty())
            throw new ConflictException("Product is not present in the order");
        BigDecimal total = BigDecimal.ZERO;
        for (var item : quantities) {
            Matcher match = QUANTITY.matcher(item.quantity() == null ? "" : item.quantity().trim());
            if (!match.matches())
                throw new WarehouseIntegrationException(
                        "Order quantity needs an agreed numeric/unit contract");
            BigDecimal count = new BigDecimal(match.group(1));
            if (count.signum() <= 0)
                throw new WarehouseIntegrationException("Order quantity must be positive");
            String unit = item.unit() != null ? item.unit()
                    : match.group(2) != null ? match.group(2) : match.group(3);
            if (unit == null) {
                var units =
                        jdbc.queryForList(
                                "select unit from agri_products where name=? and active=true",
                                String.class,
                                product);
                if (units.size() != 1)
                    throw new WarehouseIntegrationException(
                            "Order product name must resolve to exactly one active product to"
                                    + " determine its unit");
                unit = units.getFirst();
            }
            total = total.add(item.legacyStockName() == null ? weights.toKg(product, count, unit)
                    : weights.toKg(product, item.legacyStockName(), count, unit));
        }
        BigDecimal kg = total.setScale(3, RoundingMode.HALF_UP);
        if (kg.signum() <= 0)
            throw new WarehouseIntegrationException("Order quantity is below the warehouse precision of 0.001 kg");
        return kg;
    }
}
