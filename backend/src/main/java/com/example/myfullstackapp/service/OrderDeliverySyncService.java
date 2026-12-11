package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.event.DistributorShipmentChanged;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;

/**
 * Propagates customer delivery confirmation ("DELIVERED") back to linked Distributor
 * shipments, tracking logs, notifications, and live SSE dashboards.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class OrderDeliverySyncService {

    private final ShipmentRepository shipmentRepository;
    private final ShipmentTrackingEventRepository trackingEventRepository;
    private final OrderRepository orderRepository;
    private final DistributorNotificationService notificationService;
    private final ApplicationEventPublisher events;

    @Transactional
    public void syncCustomerDelivered(Order deliveredOrder) {
        if (deliveredOrder == null || deliveredOrder.getOrderCode() == null) {
            return;
        }
        String cleanOrderCode = deliveredOrder.getOrderCode().replace("#", "").trim().toUpperCase(Locale.ROOT);
        if (cleanOrderCode.isBlank()) {
            return;
        }

        List<Shipment> matchedShipments = findLinkedActiveShipments(deliveredOrder, cleanOrderCode);
        Instant now = Instant.now();

        if (matchedShipments.isEmpty()) {
            if (deliveredOrder.getDistributorEmail() != null && !deliveredOrder.getDistributorEmail().isBlank()) {
                notificationService.notifyDistributor(
                        deliveredOrder.getDistributorEmail(),
                        DistributorNotificationType.STATUS_UPDATED,
                        "Khách đã xác nhận nhận hàng",
                        "Khách hàng đã xác nhận đã nhận đơn #" + cleanOrderCode + ".",
                        cleanOrderCode
                );
                events.publishEvent(new DistributorShipmentChanged(
                        deliveredOrder.getShipmentCode(),
                        deliveredOrder.getDistributorEmail(),
                        now
                ));
            }
            return;
        }

        for (Shipment shipment : matchedShipments) {
            String currentStatus = shipment.getStatus() == null ? "" : shipment.getStatus().trim().toUpperCase(Locale.ROOT);
            if (!"DELIVERED".equals(currentStatus) && !"RECEIVED".equals(currentStatus)) {
                boolean allOrdersDelivered = areAllLinkedOrdersDelivered(shipment, cleanOrderCode);
                if (allOrdersDelivered && ("IN_TRANSIT".equals(currentStatus) || "PREPARING".equals(currentStatus))) {
                    if (shipment.getDispatchTime() == null) {
                        shipment.setDispatchTime(now);
                    }
                    shipment.setStatus("DELIVERED");
                    if (shipment.getActualArrival() == null) {
                        shipment.setActualArrival(now);
                    }
                    shipmentRepository.save(shipment);
                }

                String location = deliveredOrder.getReceiverAddress() != null && !deliveredOrder.getReceiverAddress().isBlank()
                        ? deliveredOrder.getReceiverAddress().trim()
                        : shipment.getDestination();
                trackingEventRepository.save(ShipmentTrackingEvent.builder()
                        .shipment(shipment)
                        .location(location)
                        .temperatureC(shipment.getTemperatureC())
                        .status("DELIVERED")
                        .note("Khách hàng xác nhận đã nhận đơn #" + cleanOrderCode)
                        .eventTime(now)
                        .build());
            }

            if (shipment.getDistributorEmail() != null && !shipment.getDistributorEmail().isBlank()) {
                notificationService.notifyDistributor(
                        shipment.getDistributorEmail(),
                        DistributorNotificationType.STATUS_UPDATED,
                        "Khách đã xác nhận nhận hàng",
                        "Khách hàng đã xác nhận đã nhận đơn #" + cleanOrderCode + " (Chuyến " + shipment.getShipmentCode() + ").",
                        shipment.getShipmentCode()
                );
                notificationService.notifyAdmins(
                        DistributorNotificationType.STATUS_UPDATED,
                        "Khách xác nhận nhận đơn #" + cleanOrderCode,
                        "Khách hàng đã xác nhận đã nhận đơn #" + cleanOrderCode + " thuộc chuyến " + shipment.getShipmentCode() + ".",
                        shipment.getShipmentCode()
                );
                events.publishEvent(new DistributorShipmentChanged(
                        shipment.getShipmentCode(),
                        shipment.getDistributorEmail(),
                        now
                ));
            }
        }
    }

    private List<Shipment> findLinkedActiveShipments(Order order, String cleanOrderCode) {
        Map<String, Shipment> found = new LinkedHashMap<>();
        if (order.getShipmentCode() != null && !order.getShipmentCode().isBlank()) {
            shipmentRepository.findByShipmentCodeIgnoreCase(order.getShipmentCode().trim())
                    .filter(s -> !"CANCELLED".equalsIgnoreCase(s.getStatus()))
                    .ifPresent(s -> found.put(s.getShipmentCode().toUpperCase(Locale.ROOT), s));
        }
        for (Shipment s : shipmentRepository.findAllByOrderByCreatedAtDesc()) {
            if ("CANCELLED".equalsIgnoreCase(s.getStatus()) || s.getOrderCodes() == null) {
                continue;
            }
            boolean matches = Arrays.stream(s.getOrderCodes().split(","))
                    .map(code -> code.replace("#", "").trim().toUpperCase(Locale.ROOT))
                    .anyMatch(cleanOrderCode::equals);
            if (matches && s.getShipmentCode() != null) {
                found.putIfAbsent(s.getShipmentCode().toUpperCase(Locale.ROOT), s);
            }
        }
        return new ArrayList<>(found.values());
    }

    private boolean areAllLinkedOrdersDelivered(Shipment shipment, String newlyDeliveredOrderCode) {
        if (shipment.getOrderCodes() == null || shipment.getOrderCodes().isBlank()) {
            return true;
        }
        List<String> codes = Arrays.stream(shipment.getOrderCodes().split(","))
                .map(code -> code.replace("#", "").trim().toUpperCase(Locale.ROOT))
                .filter(code -> !code.isBlank())
                .distinct()
                .toList();
        if (codes.size() <= 1) {
            return true;
        }
        List<Order> linkedOrders = orderRepository.findByOrderCodeIn(codes);
        Map<String, String> statuses = new HashMap<>();
        for (Order o : linkedOrders) {
            if (o.getOrderCode() != null) {
                statuses.put(o.getOrderCode().trim().toUpperCase(Locale.ROOT),
                        o.getStatus() == null ? "" : o.getStatus().trim().toUpperCase(Locale.ROOT));
            }
        }
        statuses.put(newlyDeliveredOrderCode, "DELIVERED");
        return codes.stream().allMatch(code -> {
            String st = statuses.getOrDefault(code, "");
            return "DELIVERED".equals(st) || "COMPLETED".equals(st) || "CANCELLED".equals(st);
        });
    }
}
