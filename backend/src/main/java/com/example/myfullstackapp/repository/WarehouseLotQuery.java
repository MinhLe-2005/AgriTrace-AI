package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.LotSummary;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.exception.*;

import lombok.RequiredArgsConstructor;

import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.*;
import java.util.*;

/** Read-only adapter for the Farmer-owned schema observed on origin/main. */
@Repository
@RequiredArgsConstructor
public class WarehouseLotQuery {
    private final JdbcTemplate jdbc;
    private static final String SELECT =
            "select id, coalesce('SKU:' || nullif(to_jsonb(l)->>'product_id', ''), product) as product_key,"
                    + " product, code, expiry_date, qty, unit, status from agri_harvest_lots l";

    /** Optional Farmer metadata, read in batches without altering its schema. */
    public Map<String, LocalDate> harvestDates(Collection<String> ids) {
        Map<String, LocalDate> result = new HashMap<>();
        if (ids.isEmpty()
                || !Boolean.TRUE.equals(
                        jdbc.queryForObject(
                                "select to_regclass('agri_harvest_lots') is not null",
                                Boolean.class))) return result;
        var ordered = new ArrayList<>(ids);
        for (int offset = 0; offset < ordered.size(); offset += 500) {
            var batch = ordered.subList(offset, Math.min(ordered.size(), offset + 500));
            jdbc.query(
                    "select id::text as"
                        + " lot_id,coalesce(to_jsonb(l)->>'harvest_date',to_jsonb(l)->>'harvestDate')"
                        + " as harvested from agri_harvest_lots l where id::text in ("
                            + String.join(",", Collections.nCopies(batch.size(), "?"))
                            + ")",
                    rs -> {
                        String raw = rs.getString("harvested");
                        if (raw == null || raw.isBlank()) return;
                        LocalDate day;
                        try {
                            day = LocalDate.parse(raw.trim());
                        } catch (DateTimeParseException first) {
                            try {
                                day =
                                        LocalDate.parse(
                                                raw.trim(),
                                                DateTimeFormatter.ofPattern("dd/MM/uuuu")
                                                        .withResolverStyle(ResolverStyle.STRICT));
                            } catch (DateTimeParseException invalid) {
                                return;
                            }
                        }
                        result.put(rs.getString("lot_id"), day);
                    },
                    batch.toArray());
        }
        return result;
    }

    public LotSummary get(String id) {
        return read(id, false);
    }

    public Map<String, LotSummary> getMany(Collection<String> ids) {
        Map<String, LotSummary> result = new HashMap<>();
        if (ids.isEmpty()) return result;
        List<Long> numeric =
                ids.stream()
                        .map(
                                id -> {
                                    try {
                                        return Long.parseLong(id);
                                    } catch (NumberFormatException invalid) {
                                        throw new IllegalArgumentException(
                                                "Farmer lot ID must be numeric");
                                    }
                                })
                        .distinct()
                        .sorted()
                        .toList();
        try {
            for (int offset = 0; offset < numeric.size(); offset += 500) {
                var batch = numeric.subList(offset, Math.min(numeric.size(), offset + 500));
                jdbc.query(
                        SELECT
                                + " where id in ("
                                + String.join(",", Collections.nCopies(batch.size(), "?"))
                                + ")",
                        rs -> {
                            var lot =
                                    map(
                                            Long.toString(rs.getLong("id")),
                                            rs.getString("product_key"),
                                            rs.getString("code"),
                                            rs.getString("expiry_date"),
                                            rs.getString("qty"),
                                            rs.getString("unit"),
                                            rs.getString("status"), rs.getString("product"));
                            result.put(lot.id(), lot);
                        },
                        batch.toArray());
            }
            return result;
        } catch (DataAccessException failure) {
            throw new WarehouseIntegrationException(
                    "Farmer lot schema is not available for inventory queries");
        }
    }

    public LotSummary lockForReceipt(String id) {
        return read(id, true);
    }

    private LotSummary read(String id, boolean lock) {
        long numericId;
        try {
            numericId = Long.parseLong(id);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Farmer lot ID must be numeric");
        }
        try {
            var rows =
                    jdbc.query(
                            SELECT + " where id=?" + (lock ? " for update" : ""),
                            (rs, n) ->
                                    map(
                                            Long.toString(rs.getLong("id")),
                                            rs.getString("product_key"),
                                            rs.getString("code"),
                                            rs.getString("expiry_date"),
                                            rs.getString("qty"),
                                            rs.getString("unit"),
                                            rs.getString("status"), rs.getString("product")),
                            numericId);
            return rows.stream()
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("Harvest lot not found"));
        } catch (DataAccessException ex) {
            throw new WarehouseIntegrationException(
                    "Farmer integration requires"
                            + " agri_harvest_lots(id,product,code,expiry_date,qty,unit,status). No"
                            + " Farmer table was created or changed.");
        }
    }

    public LotSummary eligibleByCode(String code) {
        return eligibleByCode(code, null);
    }

    public LotSummary eligibleByCode(String code, Warehouse warehouse) {
        var matches = jdbc.query(
                SELECT + " where lower(code)=lower(?) order by id limit 2",
                (rs, n) -> map(rs.getString("id"), rs.getString("product_key"), rs.getString("code"),
                        rs.getString("expiry_date"), rs.getString("qty"), rs.getString("unit"), rs.getString("status"), rs.getString("product")),
                code.trim());
        if (matches.isEmpty()) throw new ResourceNotFoundException("Không tìm thấy lô mang mã này.");
        if (matches.size() > 1) throw new ConflictException("Mã lô bị trùng. Hãy đối chiếu với nông trại.");
        var lot = matches.getFirst();
        if (!"APPROVED".equals(lot.status())) throw new ConflictException("Lô chưa được duyệt nhập kho.");
        if (lot.expiryDate().isBefore(com.example.myfullstackapp.service.InventoryService.today()))
            throw new ConflictException("Lô đã hết hạn sử dụng.");
        var enriched = enrichWithLogistics(List.of(lot), warehouse).getFirst();
        if (warehouse != null && enriched.targetWarehouseId() != null
                && !warehouse.getId().equals(enriched.targetWarehouseId())) {
            String targetLabel = enriched.targetWarehouseName() != null && !enriched.targetWarehouseName().isBlank()
                    ? enriched.targetWarehouseName()
                    : enriched.targetWarehouseId().toString();
            throw new ConflictException(
                    "Lô " + enriched.lotCode() + " được nông trại gửi riêng đến " + targetLabel
                            + ", không thuộc phạm vi tiếp nhận của " + warehouse.getName() + ".");
        }
        if (enriched.remainingReceivableKg() != null && enriched.remainingReceivableKg().signum() == 0)
            throw new ConflictException("Lô đã được nhập đủ số lượng.");
        return enriched;
    }

    public List<LotSummary> approved() {
        return approved(null);
    }

    /**
     * Tìm các lô đã duyệt, còn hạn và chưa được nhập đủ.
     * Tìm theo mã lô hoặc tên sản phẩm khi có từ khóa.
     */
    public List<LotSummary> approved(String q) {
        return approved(q, null);
    }

    public List<LotSummary> approved(String q, Warehouse warehouse) {
        try {
            String keyword = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
            String pattern = "%" + keyword + "%";
            LocalDate today = com.example.myfullstackapp.service.InventoryService.today();
            List<LotSummary> eligible = new ArrayList<>();
            long before = Long.MAX_VALUE;
            while (eligible.size() < 200) {
                record RawApprovedRow(String id, String productKey, String code, String expiry,
                        String qty, String unit, String status, String product) {}
                var rawRows = jdbc.query(SELECT + """
                         where status=? and id<? and (?='' or lower(code) like ? or lower(product) like ?)
                         order by id desc limit 200
                        """, (rs, n) -> new RawApprovedRow(
                        rs.getString("id"), rs.getString("product_key"), rs.getString("code"),
                        rs.getString("expiry_date"), rs.getString("qty"), rs.getString("unit"), rs.getString("status"), rs.getString("product")),
                        "Đã duyệt xuất kho", before, keyword, pattern, pattern);
                var page = new ArrayList<LotSummary>(rawRows.size());
                for (var raw : rawRows) {
                    try {
                        page.add(map(raw.id(), raw.productKey(), raw.code(), raw.expiry(),
                                raw.qty(), raw.unit(), raw.status(), raw.product()));
                    } catch (WarehouseIntegrationException ignoredUnconvertibleLot) {
                        // Isolate legacy/unconvertible lots so valid lots remain receivable.
                    }
                }
                var candidates = page.stream().filter(lot -> !lot.expiryDate().isBefore(today)).toList();
                for (var lot : enrichWithLogistics(candidates, warehouse)) {
                    if (warehouse != null
                            && lot.targetWarehouseId() != null
                            && !warehouse.getId().equals(lot.targetWarehouseId())) {
                        continue;
                    }
                    if (lot.remainingReceivableKg() == null || lot.remainingReceivableKg().signum() > 0)
                        eligible.add(lot);
                }
                if (rawRows.size() < 200) break;
                before = Long.parseLong(rawRows.getLast().id());
            }
            return eligible.stream().limit(200).toList();
        } catch (DataAccessException ex) {
            throw new WarehouseIntegrationException(
                    "Farmer lot schema is not available. Integrate the Farmer module before"
                            + " receiving stock.");
        }
    }

    private List<LotSummary> enrichWithLogistics(List<LotSummary> lots, Warehouse warehouse) {
        if (lots.isEmpty()) return lots;
        List<String> lotIds = lots.stream().map(LotSummary::id).distinct().toList();
        List<String> lowerCodes = lots.stream()
                .map(LotSummary::lotCode)
                .filter(c -> c != null && !c.isBlank())
                .map(c -> c.trim().toLowerCase(Locale.ROOT))
                .distinct()
                .toList();

        Map<String, BigDecimal> receivedByLotId = new HashMap<>();
        if (hasTable("wh_stock_movements")) {
            for (int offset = 0; offset < lotIds.size(); offset += 500) {
                var batch = lotIds.subList(offset, Math.min(lotIds.size(), offset + 500));
                jdbc.query(
                        "select lot_id, coalesce(sum(delta_kg), 0) as received_kg from wh_stock_movements"
                                + " where type='INBOUND' and lot_id in ("
                                + String.join(",", Collections.nCopies(batch.size(), "?"))
                                + ") group by lot_id",
                        rs -> {
                            receivedByLotId.put(rs.getString("lot_id"), rs.getBigDecimal("received_kg"));
                        },
                        batch.toArray());
            }
        }

        Map<String, BigDecimal> damagedByLotId = new HashMap<>();
        if (hasTable("wh_document_lines") && hasTable("wh_documents")) {
            for (int offset = 0; offset < lotIds.size(); offset += 500) {
                var batch = lotIds.subList(offset, Math.min(lotIds.size(), offset + 500));
                try {
                    jdbc.query(
                            "select l.lot_id, coalesce(sum(coalesce((to_jsonb(l)->>'damaged_kg')::numeric, 0)), 0) as damaged_kg"
                                    + " from wh_document_lines l join wh_documents d on d.id = l.document_id"
                                    + " where d.type='INBOUND' and d.status='CONFIRMED' and l.lot_id in ("
                                    + String.join(",", Collections.nCopies(batch.size(), "?"))
                                    + ") group by l.lot_id",
                            rs -> {
                                damagedByLotId.put(rs.getString("lot_id"), rs.getBigDecimal("damaged_kg"));
                            },
                            batch.toArray());
                } catch (DataAccessException ignored) {
                    // Column may not exist yet on older test schemas
                }
            }
        }

        Map<String, String> transportStatusByLotId = new HashMap<>();
        Map<String, String> transportDestByLotId = new HashMap<>();
        Map<String, String> farmNameByLotId = new HashMap<>();
        Map<String, UUID> targetWarehouseByLotId = new HashMap<>();
        if (hasTable("agri_harvest_lots")) {
            for (int offset = 0; offset < lotIds.size(); offset += 500) {
                var batch = lotIds.subList(offset, Math.min(lotIds.size(), offset + 500));
                jdbc.query(
                        "select id::text as lot_id,"
                                + " to_jsonb(l)->>'farm_name' as farm_name,"
                                + " to_jsonb(l)->>'transport_status' as transport_status,"
                                + " to_jsonb(l)->>'transport_destination' as transport_destination,"
                                + " nullif(to_jsonb(l)->>'target_warehouse_id', '') as target_warehouse_id"
                                + " from agri_harvest_lots l where id::text in ("
                                + String.join(",", Collections.nCopies(batch.size(), "?"))
                                + ")",
                        rs -> {
                            String id = rs.getString("lot_id");
                            String fn = rs.getString("farm_name");
                            if (fn != null && !fn.isBlank()) {
                                farmNameByLotId.put(id, fn.trim());
                            }
                            String ts = rs.getString("transport_status");
                            if (ts != null && !ts.isBlank()) {
                                transportStatusByLotId.put(id, ts.trim());
                            }
                            String td = rs.getString("transport_destination");
                            if (td != null && !td.isBlank()) {
                                transportDestByLotId.put(id, td.trim());
                            }
                            String tw = rs.getString("target_warehouse_id");
                            if (tw != null && !tw.isBlank()) {
                                try {
                                    targetWarehouseByLotId.put(id, UUID.fromString(tw.trim()));
                                } catch (IllegalArgumentException ignored) {
                                }
                            }
                        },
                        batch.toArray());
            }
        }

        record WarehouseMeta(UUID id, String code, String name, String province, String location) {}
        List<WarehouseMeta> activeWarehouses = new ArrayList<>();
        Map<UUID, String> warehouseNameById = new HashMap<>();
        if (hasTable("warehouses")) {
            try {
                jdbc.query(
                        "select id, to_jsonb(w)->>'code' as code, name, to_jsonb(w)->>'province' as province, location"
                                + " from warehouses w where active = true",
                        rs -> {
                            UUID wid = rs.getObject("id", UUID.class);
                            String name = rs.getString("name");
                            activeWarehouses.add(
                                    new WarehouseMeta(
                                            wid,
                                            rs.getString("code"),
                                            name,
                                            rs.getString("province"),
                                            rs.getString("location")));
                            warehouseNameById.put(wid, name);
                        });
            } catch (DataAccessException ignored) {
            }
        }

        record InboundShipment(
                String code,
                String status,
                BigDecimal remainingKg,
                String driverName,
                String vehicleNumber,
                Double temperatureC,
                String destination) {}
        Map<String, InboundShipment> shipmentByLotCode = new HashMap<>();
        Map<String, BigDecimal> outstandingByLot = new HashMap<>();
        Map<String, BigDecimal> receivableAtWarehouse = new HashMap<>();
        Set<String> ambiguous = new HashSet<>();
        if (!lowerCodes.isEmpty() && hasTable("agri_shipments")) {
            for (int offset = 0; offset < lowerCodes.size(); offset += 500) {
                var batch = lowerCodes.subList(offset, Math.min(lowerCodes.size(), offset + 500));
                var params = new ArrayList<Object>();
                String matchesWarehouse = "true";
                if (warehouse != null) {
                    params.add(warehouse.getId());
                    params.add(warehouse.getName());
                    matchesWarehouse = "((to_jsonb(s)->>'destination_warehouse_id')::uuid=?"
                            + " or (to_jsonb(s)->>'destination_warehouse_id' is null"
                            + " and lower(trim(s.destination))=lower(trim(?))))";
                }
                params.addAll(batch);
                jdbc.query(
                        "select lower(lot_code) as lot_key, shipment_code, status,"
                                + " to_jsonb(s)->>'driver_name' as driver_name,"
                                + " to_jsonb(s)->>'vehicle_number' as vehicle_number,"
                                + " coalesce((to_jsonb(s)->>'temperature_c')::double precision,"
                                + " (to_jsonb(s)->>'temperaturec')::double precision) as temperature_c,"
                                + " s.destination as shipment_destination,"
                                + " (to_jsonb(s)->>'planned_quantity_kg')::numeric"
                                + " - coalesce((to_jsonb(s)->>'received_quantity_kg')::numeric, 0) as remaining_kg,"
                                + " " + matchesWarehouse + " as matches_warehouse"
                                + " from agri_shipments s"
                                + " where lot_code is not null and upper(status) in ('PREPARING','IN_TRANSIT','DELIVERED')"
                                + " and nullif(trim(order_codes), '') is null"
                                + " and not exists (select 1 from wh_documents d where d.handover_shipment_id=s.id"
                                + " and (d.type='OUTBOUND' or (d.type='TRANSFER' and d.status<>'CANCELLED')))"
                                + " and lower(lot_code) in ("
                                + String.join(",", Collections.nCopies(batch.size(), "?"))
                                + ")",
                        rs -> {
                            String key = rs.getString("lot_key");
                            BigDecimal remainingKg = rs.getBigDecimal("remaining_kg");
                            if (remainingKg != null) outstandingByLot.merge(key, remainingKg, BigDecimal::add);
                            String status = rs.getString("status");
                            if (!rs.getBoolean("matches_warehouse") || "PREPARING".equalsIgnoreCase(status)) return;
                            if (remainingKg != null) receivableAtWarehouse.merge(key, remainingKg, BigDecimal::add);
                            Double tempC = rs.getObject("temperature_c") == null ? null : rs.getDouble("temperature_c");
                            if (shipmentByLotCode.putIfAbsent(key,
                                    new InboundShipment(
                                            rs.getString("shipment_code"),
                                            status,
                                            remainingKg,
                                            rs.getString("driver_name"),
                                            rs.getString("vehicle_number"),
                                            tempC,
                                            rs.getString("shipment_destination"))) != null)
                                ambiguous.add(key);
                        },
                        params.toArray());
            }
        }
        ambiguous.forEach(shipmentByLotCode::remove);

        return lots.stream()
                .map(lot -> {
                    BigDecimal initialKg = initialKg(lot);
                    BigDecimal received = receivedByLotId.getOrDefault(lot.id(), BigDecimal.ZERO);
                    BigDecimal damaged = damagedByLotId.getOrDefault(lot.id(), BigDecimal.ZERO);
                    BigDecimal accounted = received.add(damaged);
                    BigDecimal remaining = initialKg == null ? null : initialKg.subtract(accounted).max(BigDecimal.ZERO);
                    String transportStatus = transportStatusByLotId.get(lot.id());
                    UUID intendedWhId = targetWarehouseByLotId.get(lot.id());
                    String transportDest = transportDestByLotId.get(lot.id());
                    if (intendedWhId == null && transportDest != null && !transportDest.isBlank()) {
                        String normDest = normalizeText(transportDest);
                        if (!normDest.contains("luu tai kho bao quan nong trai")) {
                            List<UUID> matched = new ArrayList<>();
                            for (var wm : activeWarehouses) {
                                String normName = normalizeText(wm.name());
                                String normCode = normalizeText(wm.code());
                                String normProv = normalizeText(wm.province());
                                if ((!normName.isEmpty() && (normDest.equals(normName) || normDest.contains(normName) || normName.contains(normDest)))
                                        || (!normCode.isEmpty() && normDest.contains(normCode))
                                        || (!normProv.isEmpty() && normProv.length() >= 4 && normDest.contains(normProv))) {
                                    matched.add(wm.id());
                                }
                            }
                            if (matched.size() == 1) {
                                intendedWhId = matched.getFirst();
                            }
                        }
                    }
                    String intendedWhName = intendedWhId != null
                            ? warehouseNameById.getOrDefault(intendedWhId, transportDest)
                            : transportDest;
                    String codeKey = lot.lotCode() == null ? null : lot.lotCode().trim().toLowerCase(Locale.ROOT);
                    InboundShipment shipment = codeKey == null ? null : shipmentByLotCode.get(codeKey);
                    if (shipment != null && shipment.remainingKg() != null)
                        remaining = remaining == null ? shipment.remainingKg() : remaining.min(shipment.remainingKg());
                    else if (warehouse != null && remaining != null && codeKey != null) {
                        BigDecimal unassigned = remaining.subtract(outstandingByLot.getOrDefault(codeKey, BigDecimal.ZERO))
                                .max(BigDecimal.ZERO);
                        remaining = unassigned.add(receivableAtWarehouse.getOrDefault(codeKey, BigDecimal.ZERO));
                    }
                    return new LotSummary(
                            lot.id(),
                            lot.productId(),
                            lot.lotCode(),
                            lot.expiryDate(),
                            lot.initialQuantity(),
                            lot.unit(),
                            lot.status(),
                            received,
                            remaining,
                            transportStatus,
                            shipment == null ? null : shipment.code(),
                            shipment == null ? null : shipment.status(),
                            lot.productName(),
                            damaged,
                            intendedWhId,
                            intendedWhName,
                            farmNameByLotId.get(lot.id()),
                            shipment == null ? null : shipment.driverName(),
                            shipment == null ? null : shipment.vehicleNumber(),
                            shipment == null ? null : shipment.temperatureC(),
                            shipment == null ? null : shipment.destination());
                })
                .toList();
    }

    public void assertLotRoutedToWarehouse(String lotId, Warehouse warehouse) {
        if (lotId == null || warehouse == null) return;
        LotSummary base = get(lotId);
        LotSummary enriched = enrichWithLogistics(List.of(base), warehouse).getFirst();
        if (enriched.targetWarehouseId() != null && !warehouse.getId().equals(enriched.targetWarehouseId())) {
            String targetLabel = enriched.targetWarehouseName() != null && !enriched.targetWarehouseName().isBlank()
                    ? enriched.targetWarehouseName()
                    : enriched.targetWarehouseId().toString();
            throw new ConflictException(
                    "Lô " + enriched.lotCode() + " được nông trại gửi riêng đến " + targetLabel
                            + ", không thuộc phạm vi tiếp nhận của " + warehouse.getName() + ".");
        }
    }

    private static String normalizeText(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String nfd = java.text.Normalizer.normalize(raw, java.text.Normalizer.Form.NFD);
        return nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'd')
                .toLowerCase(Locale.ROOT)
                .trim();
    }

    private boolean hasTable(String tableName) {
        try {
            return Boolean.TRUE.equals(jdbc.queryForObject("select to_regclass(?) is not null", Boolean.class, tableName));
        } catch (DataAccessException ex) {
            return false;
        }
    }

    public static BigDecimal initialKg(LotSummary lot) {
        if (lot.initialQuantity() == null || lot.unit() == null) return null;
        return switch (lot.unit().trim().toUpperCase(Locale.ROOT)) {
            case "KG" -> lot.initialQuantity();
            case "T", "TON", "TONNE" -> lot.initialQuantity().multiply(new BigDecimal("1000"));
            case "G" -> lot.initialQuantity().movePointLeft(3);
            default -> null;
        };
    }

    static LotSummary map(
            String id,
            String product,
            String code,
            String expiry,
            String qty,
            String unit,
            String status) {
        return map(id, product, code, expiry, qty, unit, status, product);
    }

    private static LotSummary map(String id, String product, String code, String expiry,
            String qty, String unit, String status, String productName) {
        LocalDate expiryDate;
        try {
            expiryDate = LocalDate.parse(expiry, DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (DateTimeParseException first) {
            try {
                expiryDate =
                        LocalDate.parse(
                                expiry,
                                DateTimeFormatter.ofPattern("dd/MM/uuuu")
                                        .withResolverStyle(ResolverStyle.STRICT));
            } catch (DateTimeParseException second) {
                throw new WarehouseIntegrationException(
                        "Lot " + id + " has an invalid expiry date");
            }
        }
        if (qty == null || !qty.trim().matches("[0-9]+(\\.[0-9]{1,3})?"))
            throw new WarehouseIntegrationException(
                    "Lot "
                            + id
                            + " requires a positive numeric quantity without unit text or grouping"
                            + " separators");
        BigDecimal initial = new BigDecimal(qty.trim());
        if (initial.signum() <= 0 || product == null || product.isBlank())
            throw new WarehouseIntegrationException("Lot quantity and product must be present");
        String rawUnit = unit == null ? "" : unit.trim().toLowerCase(Locale.ROOT);
        var packaged = java.util.regex.Pattern
                .compile("^(?:[\\p{L}]+\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(kg|g|gam|t|ton|tonne|tấn)$")
                .matcher(rawUnit);
        if (packaged.matches()) {
            initial = initial.multiply(new BigDecimal(packaged.group(1).replace(',', '.')));
            rawUnit = packaged.group(2);
        }
        String weightUnit =
                switch (rawUnit) {
                    case "kg" -> "KG";
                    case "g", "gam" -> "G";
                    case "t", "ton", "tonne", "tấn" -> "T";
                    default ->
                            throw new WarehouseIntegrationException(
                                    "Lot "
                                            + id
                                            + " requires an agreed conversion from "
                                            + unit
                                            + " to KG");
                };
        return new LotSummary(
                id,
                product,
                code,
                expiryDate,
                initial,
                weightUnit,
                "Đã duyệt xuất kho".equals(status) ? "APPROVED" : "PENDING",
                null, null, null, null, null, productName);
    }
}
