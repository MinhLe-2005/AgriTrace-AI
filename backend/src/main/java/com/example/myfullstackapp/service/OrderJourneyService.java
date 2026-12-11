package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.OrderWarehousePreparation;
import com.example.myfullstackapp.dto.order.OrderJourneyResponse;
import com.example.myfullstackapp.dto.order.OrderJourneyResponse.*;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/**
 * Aggregates live cross-role supply chain visibility (Farmer -> Warehouse -> Distributor)
 * for a single customer order so the customer tracking view reflects real operational state.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OrderJourneyService {

    private final FarmRepository farmRepository;
    private final FarmerCertificateRepository certificateRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final ShipmentRepository shipmentRepository;
    private final ShipmentTrackingEventRepository trackingEventRepository;
    private final WarehouseOrderQuery warehouseOrderQuery;
    private final JdbcTemplate jdbcTemplate;

    @Transactional(readOnly = true)
    public OrderJourneyResponse buildJourney(Order order) {
        FarmStage farmStage = resolveFarmStage(order);
        WarehouseStage warehouseStage = resolveWarehouseStage(order);
        DistributorStage distributorStage = resolveDistributorStage(order);

        return new OrderJourneyResponse(
                order.getOrderCode(),
                order.getStatus(),
                order.getLotCode(),
                farmStage,
                warehouseStage,
                distributorStage
        );
    }

    private FarmStage resolveFarmStage(Order order) {
        String candidateFarmName = null;
        if (order.getItems() != null && !order.getItems().isEmpty()) {
            candidateFarmName = order.getItems().get(0).getOrigin();
        }
        String cleanLot = order.getLotCode() != null ? order.getLotCode().replace("#", "").trim() : null;
        Optional<HarvestLot> lotOpt = (cleanLot != null && !cleanLot.isBlank())
                ? harvestLotRepository.findByCodeIgnoreCase(cleanLot)
                : Optional.empty();
        if ((candidateFarmName == null || candidateFarmName.isBlank()) && lotOpt.isPresent()) {
            candidateFarmName = lotOpt.get().getFarmName();
        }

        Farm matchedFarm = matchFarm(candidateFarmName, lotOpt.map(HarvestLot::getFarmCode).orElse(null));
        if (matchedFarm == null) {
            return new FarmStage(
                    lotOpt.map(HarvestLot::getFarmCode).orElse(null),
                    candidateFarmName != null && !candidateFarmName.isBlank() ? candidateFarmName : "Trang trại liên kết AgriTrace",
                    null,
                    null,
                    null,
                    null,
                    lotOpt.map(HarvestLot::getCert).orElse("VietGAP"),
                    null,
                    null,
                    List.of()
            );
        }

        List<CertificateSummary> certs = certificateRepository.findByFarmCode(matchedFarm.getCode()).stream()
                .filter(c -> !"EXPIRED".equalsIgnoreCase(c.getStatus()))
                .limit(5)
                .map(c -> new CertificateSummary(c.getCertNumber(), c.getName(), c.getExpiryDate(), c.getStatus()))
                .toList();

        return new FarmStage(
                matchedFarm.getCode(),
                matchedFarm.getName(),
                matchedFarm.getOwner(),
                matchedFarm.getProvince(),
                matchedFarm.getAddress(),
                matchedFarm.getAreaHectares(),
                matchedFarm.getCertStandard(),
                matchedFarm.getVerificationStatus(),
                matchedFarm.getRating(),
                certs
        );
    }

    private Farm matchFarm(String farmName, String farmCode) {
        if (farmCode != null && !farmCode.isBlank()) {
            Optional<Farm> byCode = farmRepository.findByCodeIgnoreCase(farmCode.trim());
            if (byCode.isPresent()) return byCode.get();
        }
        if (farmName == null || farmName.isBlank()) return null;
        String needle = farmName.trim().toLowerCase(Locale.ROOT);
        List<Farm> farms = farmRepository.findAllByOrderByIdAsc();
        for (Farm f : farms) {
            if (f.getName() != null && f.getName().trim().equalsIgnoreCase(needle)) {
                return f;
            }
        }
        for (Farm f : farms) {
            if (f.getName() != null && (f.getName().toLowerCase(Locale.ROOT).contains(needle)
                    || needle.contains(f.getName().toLowerCase(Locale.ROOT)))) {
                return f;
            }
        }
        String cleanNeedle = normalizeText(needle);
        for (Farm f : farms) {
            String prov = normalizeText(f.getProvince());
            String fname = normalizeText(f.getName());
            if ((!prov.isBlank() && cleanNeedle.contains(prov))
                    || (cleanNeedle.contains("da lat") && fname.contains("da lat"))
                    || (cleanNeedle.contains("moc chau") && fname.contains("moc chau"))
                    || (cleanNeedle.contains("cao lanh") && fname.contains("cao lanh"))) {
                return f;
            }
        }
        return null;
    }

    private String normalizeText(String raw) {
        if (raw == null) return "";
        return java.text.Normalizer.normalize(raw, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT)
                .trim();
    }

    private WarehouseStage resolveWarehouseStage(Order order) {
        String prepStatus = null;
        try {
            OrderWarehousePreparation prep = warehouseOrderQuery.preparation(List.of(order.getOrderCode()))
                    .get(order.getOrderCode());
            if (prep != null && prep.status() != null) {
                prepStatus = prep.status().name();
            }
        } catch (Exception ex) {
            log.debug("Could not query warehouse preparation for order {}: {}", order.getOrderCode(), ex.getMessage());
        }

        List<String> lotSummaries = new ArrayList<>();
        try {
            Map<String, String> byProduct = warehouseOrderQuery.itemLotSummaries(List.of(order.getId()))
                    .getOrDefault(order.getId(), Map.of());
            lotSummaries.addAll(byProduct.values());
        } catch (Exception ex) {
            log.debug("Could not query lot summaries for order {}: {}", order.getOrderCode(), ex.getMessage());
        }

        String warehouseName = null;
        String warehouseLocation = null;
        BigDecimal targetTemp = null;
        BigDecimal sensorTemp = null;
        BigDecimal sensorHumidity = null;
        Instant sensorRecordedAt = null;

        try {
            var whRows = jdbcTemplate.queryForList("""
                    select distinct w.id as wh_id, w.name as wh_name, w.location as wh_location, w.temp_target_c
                    from wh_reservations r
                    join warehouses w on w.id = r.warehouse_id
                    where r.order_id = ?
                      and r.status in ('ACTIVE', 'CONSUMED')
                    order by w.name
                    """, order.getId());
            if (!whRows.isEmpty()) {
                warehouseName = whRows.stream()
                        .map(row -> Objects.toString(row.get("wh_name"), "").trim())
                        .filter(s -> !s.isBlank())
                        .distinct()
                        .collect(java.util.stream.Collectors.joining(" · "));
                warehouseLocation = whRows.stream()
                        .map(row -> Objects.toString(row.get("wh_location"), "").trim())
                        .filter(s -> !s.isBlank())
                        .distinct()
                        .collect(java.util.stream.Collectors.joining(" · "));
                Map<String, Object> wh = whRows.get(0);
                UUID whId = (UUID) wh.get("wh_id");
                if (wh.get("temp_target_c") instanceof BigDecimal dec) {
                    targetTemp = dec;
                }
                if (whId != null) {
                    var sensorRows = jdbcTemplate.queryForList("""
                            select temperature, humidity, recorded_at
                            from wh_sensor_readings
                            where warehouse_id = ?
                            order by recorded_at desc
                            limit 1
                            """, whId);
                    if (!sensorRows.isEmpty()) {
                        Map<String, Object> sr = sensorRows.get(0);
                        if (sr.get("temperature") instanceof BigDecimal t) sensorTemp = t;
                        if (sr.get("humidity") instanceof BigDecimal h) sensorHumidity = h;
                        Object recAt = sr.get("recorded_at");
                        if (recAt instanceof Timestamp ts) sensorRecordedAt = ts.toInstant();
                        else if (recAt instanceof Instant inst) sensorRecordedAt = inst;
                    }
                }
            }
        } catch (DataAccessException ex) {
            log.debug("Warehouse sensor telemetry lookup skipped for order {}: {}", order.getOrderCode(), ex.getMessage());
        }

        return new WarehouseStage(
                prepStatus,
                warehouseName,
                warehouseLocation,
                targetTemp,
                sensorTemp,
                sensorHumidity,
                sensorRecordedAt,
                lotSummaries
        );
    }

    private DistributorStage resolveDistributorStage(Order order) {
        Shipment shipment = findLinkedShipment(order);
        if (shipment == null) {
            boolean hasOrderDriver = order.getDriverName() != null && !order.getDriverName().isBlank();
            return new DistributorStage(
                    order.getShipmentCode(),
                    null,
                    hasOrderDriver ? order.getDriverName() : null,
                    hasOrderDriver ? order.getDriverPhone() : null,
                    null,
                    null,
                    order.getReceiverAddress(),
                    null,
                    null,
                    null,
                    null,
                    List.of(),
                    trimToNull(order.getDeliveryProofPhotoUrl())
            );
        }

        List<TrackingStop> stops = trackingEventRepository.findByShipmentIdOrderByEventTimeDesc(shipment.getId())
                .stream()
                .limit(12)
                .map(ev -> new TrackingStop(
                        ev.getLocation(),
                        ev.getTemperatureC(),
                        ev.getHumidityPercent(),
                        ev.getLatitude(),
                        ev.getLongitude(),
                        ev.getStatus(),
                        ev.getNote(),
                        ev.getEventTime(),
                        trimToNull(ev.getProofPhotoUrl())
                ))
                .toList();

        Double latestTemp = stops.stream()
                .map(TrackingStop::temperatureC)
                .filter(Objects::nonNull)
                .findFirst()
                .orElse(shipment.getTemperatureC());

        String deliveryProofPhotoUrl = Optional.ofNullable(trimToNull(order.getDeliveryProofPhotoUrl()))
                .orElseGet(() -> stops.stream()
                        .filter(stop -> "DELIVERED".equals(stop.status()) || "RECEIVED".equals(stop.status()))
                        .map(TrackingStop::proofPhotoUrl)
                        .filter(Objects::nonNull)
                        .findFirst()
                        .orElse(null));

        return new DistributorStage(
                shipment.getShipmentCode(),
                shipment.getStatus(),
                shipment.getDriverName(),
                shipment.getDriverPhone(),
                shipment.getVehicleNumber(),
                shipment.getOrigin(),
                shipment.getDestination(),
                latestTemp,
                shipment.getDispatchTime(),
                shipment.getEstimatedArrival(),
                shipment.getActualArrival(),
                stops,
                deliveryProofPhotoUrl
        );
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private Shipment findLinkedShipment(Order order) {
        if (order.getShipmentCode() != null && !order.getShipmentCode().isBlank()) {
            Optional<Shipment> byCode = shipmentRepository.findByShipmentCodeIgnoreCase(order.getShipmentCode().trim());
            if (byCode.isPresent()) return byCode.get();
        }
        String cleanCode = order.getOrderCode() != null ? order.getOrderCode().trim().toUpperCase(Locale.ROOT) : "";
        if (!cleanCode.isBlank()) {
            for (Shipment s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
                if ("CANCELLED".equalsIgnoreCase(s.getStatus())) continue;
                if (s.getOrderCodes() == null) continue;
                boolean matched = Arrays.stream(s.getOrderCodes().split(","))
                        .map(c -> c.replace("#", "").trim().toUpperCase(Locale.ROOT))
                        .anyMatch(cleanCode::equals);
                if (matched) return s;
            }
        }
        return null;
    }
}
