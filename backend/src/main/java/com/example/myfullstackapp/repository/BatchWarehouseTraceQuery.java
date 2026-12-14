package com.example.myfullstackapp.repository;

import com.example.myfullstackapp.dto.traceability.TraceabilityChainResponse.Measurement;
import com.example.myfullstackapp.dto.traceability.TraceabilityChainResponse.WarehouseStop;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Repository
@RequiredArgsConstructor
public class BatchWarehouseTraceQuery {
    private final NamedParameterJdbcTemplate jdbc;

    // Keep the ledger discoverable even if a Farmer record has since been removed.
    private static final String LOT_IDS = """
            WITH lot_ids AS (
                SELECT id::text AS id FROM agri_harvest_lots WHERE upper(code) = upper(:code)
                UNION SELECT lot_id FROM wh_stock_balances WHERE upper(lot_code) = upper(:code)
            )
            """;

    public List<WarehouseStop> warehouseStops(String code) {
        return jdbc.query(LOT_IDS + """
                , balances AS (
                    SELECT warehouse_id, sum(quantity_kg) AS on_hand
                    FROM wh_stock_balances WHERE lot_id IN (SELECT id FROM lot_ids) GROUP BY warehouse_id
                ), stays AS (
                    SELECT warehouse_id,
                        min(occurred_at) FILTER (WHERE type IN ('INBOUND','TRANSFER_IN')) AS first_receipt,
                        max(occurred_at) AS last_change
                    FROM wh_stock_movements WHERE lot_id IN (SELECT id FROM lot_ids) GROUP BY warehouse_id
                ), lot_locations AS (
                    SELECT DISTINCT warehouse_id, location_id
                    FROM wh_stock_movements
                    WHERE lot_id IN (SELECT id FROM lot_ids) AND location_id IS NOT NULL
                    UNION
                    SELECT DISTINCT warehouse_id, location_id
                    FROM wh_stock_balances
                    WHERE lot_id IN (SELECT id FROM lot_ids) AND location_id IS NOT NULL
                ), lot_zones AS (
                    SELECT DISTINCT sl.warehouse_id, sl.zone_id
                    FROM lot_locations ll
                    JOIN storage_locations sl ON sl.id = ll.location_id
                    WHERE sl.zone_id IS NOT NULL
                )
                SELECT w.id, w.name, w.location, w.temp_target_c::double precision AS temp_target_c, s.first_receipt,
                       coalesce(b.on_hand, 0) AS quantity, r.temperature, r.humidity, r.recorded_at, r.simulated
                FROM stays s JOIN warehouses w ON w.id = s.warehouse_id
                LEFT JOIN balances b ON b.warehouse_id = w.id
                LEFT JOIN LATERAL (
                    SELECT sr.temperature, sr.humidity, sr.recorded_at, false AS simulated
                    FROM wh_sensor_readings sr JOIN wh_sensor_devices dev ON dev.id = sr.device_id
                    WHERE sr.warehouse_id = w.id
                      AND sr.recorded_at >= s.first_receipt
                      AND sr.recorded_at <= CASE WHEN coalesce(b.on_hand, 0) > 0 THEN now() ELSE s.last_change END
                      AND (
                          sr.location_id IN (SELECT location_id FROM lot_locations WHERE warehouse_id = w.id)
                          OR (sr.location_id IS NULL AND coalesce(sr.zone_id, dev.zone_id) IN (SELECT zone_id FROM lot_zones WHERE warehouse_id = w.id))
                          OR (sr.location_id IS NULL AND coalesce(sr.zone_id, dev.zone_id) IS NULL)
                      )
                    ORDER BY
                        CASE
                            WHEN sr.location_id IS NOT NULL THEN 1
                            WHEN coalesce(sr.zone_id, dev.zone_id) IS NOT NULL THEN 2
                            ELSE 3
                        END,
                        sr.recorded_at DESC,
                        sr.received_at DESC,
                        sr.id
                    LIMIT 1
                ) r ON true
                WHERE s.first_receipt IS NOT NULL ORDER BY s.first_receipt, w.id
                """, Map.of("code", code), (rs, row) -> {
            var measured = rs.getTimestamp("recorded_at");
            var measurement = measured == null ? null : new Measurement(rs.getBigDecimal("temperature"),
                    rs.getBigDecimal("humidity"), measured.toInstant(), rs.getBoolean("simulated"));
            return new WarehouseStop(rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("location"),
                    rs.getTimestamp("first_receipt").toInstant(), rs.getObject("temp_target_c", Double.class),
                    rs.getBigDecimal("quantity"), measurement);
        });
    }

    public record Dispatch(long shipmentId, BigDecimal quantityKg, Instant handedOverAt) {}

    public List<Dispatch> dispatches(String code) {
        return jdbc.query(LOT_IDS + """
                SELECT d.handover_shipment_id, sum(l.quantity_kg) AS quantity, min(d.handed_over_at) AS handover
                FROM wh_document_lines l JOIN wh_documents d ON d.id = l.document_id
                WHERE l.lot_id IN (SELECT id FROM lot_ids)
                  AND d.type = 'OUTBOUND' AND d.status = 'HANDED_OVER' AND d.handover_shipment_id IS NOT NULL
                GROUP BY d.handover_shipment_id ORDER BY handover, d.handover_shipment_id
                """, Map.of("code", code), (rs, row) -> new Dispatch(rs.getLong("handover_shipment_id"),
                rs.getBigDecimal("quantity"), rs.getTimestamp("handover").toInstant()));
    }

    public Map<String, Integer> lotTraceScores() {
        return jdbc.query("""
                WITH tracked AS (
                    SELECT upper(l.code) AS batch_code, l.id::text AS lot_id FROM agri_harvest_lots l
                    UNION
                    SELECT upper(b.lot_code) AS batch_code, b.lot_id FROM wh_stock_balances b WHERE b.lot_code IS NOT NULL
                    UNION
                    SELECT upper(s.lot_code) AS batch_code, NULL::text AS lot_id
                    FROM agri_shipments s
                    WHERE s.lot_code IS NOT NULL AND coalesce(upper(s.status), '') <> 'CANCELLED'
                )
                SELECT t.batch_code,
                       MAX(
                           (CASE
                               WHEN t.lot_id IS NOT NULL AND EXISTS (
                                   SELECT 1 FROM wh_stock_movements m
                                   WHERE m.lot_id = t.lot_id
                                     AND m.type IN ('INBOUND', 'TRANSFER_IN')
                               ) THEN 1 ELSE 0 END)
                           +
                           (CASE
                               WHEN (t.lot_id IS NOT NULL AND EXISTS (
                                   SELECT 1 FROM wh_document_lines dl
                                   JOIN wh_documents d ON d.id = dl.document_id
                                   WHERE dl.lot_id = t.lot_id
                                     AND d.type = 'OUTBOUND'
                                     AND d.status = 'HANDED_OVER'
                                     AND d.handover_shipment_id IS NOT NULL
                               )) OR EXISTS (
                                   SELECT 1 FROM agri_shipments s
                                   WHERE upper(s.lot_code) = t.batch_code
                                     AND coalesce(upper(s.status), '') <> 'CANCELLED'
                               ) THEN 2 ELSE 0 END)
                           + 1
                       ) AS score
                FROM tracked t
                WHERE t.batch_code IS NOT NULL
                GROUP BY t.batch_code
                """, (rs, row) -> Map.entry(rs.getString("batch_code"), rs.getInt("score")))
                .stream()
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, Math::max));
    }

    /**
     * Chỉ lấy các mã lô hiện đang có tồn kho thực tế > 0 trong Warehouse,
     * không bị giữ kiểm dịch và còn hạn sử dụng (chưa hết hạn).
     */
    public Set<String> activeInStockLotCodes() {
        return new HashSet<>(jdbc.queryForList("""
                SELECT DISTINCT upper(trim(sb.lot_code))
                FROM wh_stock_balances sb
                WHERE sb.quantity_kg > 0
                  AND coalesce(sb.held, false) = false
                  AND (sb.expiry_date IS NULL OR sb.expiry_date >= CURRENT_DATE)
                  AND sb.lot_code IS NOT NULL
                  AND trim(sb.lot_code) <> ''
                """, Map.of(), String.class));
    }
}
