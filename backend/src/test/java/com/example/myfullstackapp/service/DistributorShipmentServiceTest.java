package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.CreateShipmentRequest;
import com.example.myfullstackapp.dto.distributor.CreateTrackingEventRequest;
import com.example.myfullstackapp.dto.distributor.UpdateShipmentStatusRequest;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ShipmentReceiptRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

import java.util.List;
import java.util.Optional;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DistributorShipmentServiceTest {
    private ShipmentRepository shipments;
    private ShipmentTrackingEventRepository trackingEvents;
    private ShipmentReceiptRepository receipts;
    private OrderRepository orders;
    private DistributorNotificationService notifications;
    private DistributorShipmentService service;
    private com.example.myfullstackapp.repository.WarehouseOrderQuery warehouseOrders;

    @BeforeEach
    void setUp() {
        shipments = mock(ShipmentRepository.class);
        trackingEvents = mock(ShipmentTrackingEventRepository.class);
        receipts = mock(ShipmentReceiptRepository.class);
        orders = mock(OrderRepository.class);
        notifications = mock(DistributorNotificationService.class);
        warehouseOrders = mock(com.example.myfullstackapp.repository.WarehouseOrderQuery.class);
        service = new DistributorShipmentService(shipments, trackingEvents, mock(DistributorShipmentChatService.class), receipts, orders, mock(HarvestLotRepository.class), mock(ApplicationEventPublisher.class), notifications,
                warehouseOrders, mock(com.example.myfullstackapp.repository.WarehouseDocumentRepository.class),
                mock(com.example.myfullstackapp.repository.WarehouseRepository.class),
                mock(com.example.myfullstackapp.repository.WarehouseLotQuery.class),
                mock(com.example.myfullstackapp.repository.StockMovementRepository.class));
        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(any())).thenReturn(List.of());
        when(receipts.findByShipmentId(any())).thenReturn(Optional.empty());
    }

    @Test
    void customerShipmentCannotDepartBeforeWarehouseHandover() {
        var order = Order.builder().id(10L).orderCode("ORDER-10").status("CONFIRMED").paymentMethod("COD").build();
        var shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").orderCodes("ORDER-10")
                .distributorEmail("distributor@example.com").status("PREPARING").build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORDER-10"))).thenReturn(List.of(order));
        var departure = new UpdateShipmentStatusRequest("IN_TRANSIT", "Warehouse", null, null, null, null, null, null, null);

        assertThrows(ConflictException.class,
                () -> service.updateStatus("SHIP-1", departure, "distributor@example.com", false));
        assertEquals("CONFIRMED", order.getStatus());
        assertEquals("PREPARING", shipment.getStatus());
        verify(trackingEvents, never()).save(any());

        when(warehouseOrders.hasCompleteHandover(10L, 1L)).thenReturn(true);
        service.updateStatus("SHIP-1", departure, "distributor@example.com", false);
        assertEquals("SHIPPING", order.getStatus());
    }

    @Test
    void deliveringShipmentDoesNotReopenCancelledOrder() {
        var order = Order.builder().id(10L).orderCode("ORDER-10").status("CANCELLED").build();
        var shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").orderCodes("ORDER-10")
                .distributorEmail("distributor@example.com").status("IN_TRANSIT").build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORDER-10"))).thenReturn(List.of(order));
        service.updateStatus("SHIP-1",
                new UpdateShipmentStatusRequest("DELIVERED", "Customer", null, null, null, null, null, null, null),
                "distributor@example.com", false);
        assertEquals("CANCELLED", order.getStatus());
        assertEquals("DELIVERED", shipment.getStatus());
    }

    @Test
    void recordsWarehouseHandoverThenClosesReceiptOnlyOnce() {
        Shipment shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1")
                .distributorEmail("distributor@example.com").status("IN_TRANSIT").build();

        service.recordWarehouseHandover(shipment, "Kho A", "BB-1", List.of("LOT-1"));
        assertEquals("LOT-1", shipment.getLotCode());
        assertEquals("IN_TRANSIT", shipment.getStatus());
        verify(trackingEvents).save(argThat(event -> event.getNote().contains("BB-1")));

        service.recordWarehouseReceipt(shipment, "Kho B", "Đã nhận đủ");
        service.recordWarehouseReceipt(shipment, "Kho B", "Đã nhận đủ");

        assertEquals("RECEIVED", shipment.getStatus());
        verify(trackingEvents).save(argThat(event ->
                "RECEIVED".equals(event.getStatus()) && "Kho B".equals(event.getLocation())));
        verify(notifications, times(2)).notifyDistributor(eq("distributor@example.com"),
                eq(DistributorNotificationType.SHIPMENT_UPDATED), anyString(), anyString(), eq("SHIP-1"));
    }

    @Test
    void acceptsOnScheduleTrackingWithoutChangingShipmentLifecycle() {
        Shipment shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").distributorEmail("distributor@example.com")
                .status("IN_TRANSIT").driverName("Driver").vehicleNumber("51A-123.45").origin("A").destination("B")
                .productSummary("Produce").build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));

        service.addTrackingEvent("SHIP-1", new CreateTrackingEventRequest(
                "Toll station", 4.1, 82.0, "ON_SCHEDULE", "Cold chain stable", 10.762622, 106.660172, 15.0), "distributor@example.com", false);

        assertEquals("IN_TRANSIT", shipment.getStatus());
        verify(trackingEvents).save(argThat(event -> "ON_SCHEDULE".equals(event.getStatus())
                && Double.valueOf(10.762622).equals(event.getLatitude())
                && Double.valueOf(106.660172).equals(event.getLongitude())
                && Double.valueOf(15.0).equals(event.getAccuracyMeters())));
    }

    @Test
    void rejectsDuplicateLifecycleStatusAndKeepsItForTrackingUpdates() {
        Shipment shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").distributorEmail("distributor@example.com")
                .status("IN_TRANSIT").driverName("Driver").vehicleNumber("51A-123.45").origin("A").destination("B")
                .productSummary("Produce").build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));

        assertThrows(IllegalArgumentException.class, () -> service.updateStatus("SHIP-1",
                new UpdateShipmentStatusRequest("IN_TRANSIT", "Toll station", 4.1, null, "Position ping", null, null, null, null),
                "distributor@example.com", false));
        verify(trackingEvents, never()).save(any());
    }

    @Test
    void refreshesRecentDuplicateGpsPingInsteadOfAddingAnotherTimelineMarker() {
        Shipment shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").distributorEmail("distributor@example.com")
                .status("IN_TRANSIT").driverName("Driver").vehicleNumber("51A-123.45").origin("A").destination("B")
                .productSummary("Produce").temperatureC(4.5).build();
        ShipmentTrackingEvent previousGps = ShipmentTrackingEvent.builder().shipment(shipment)
                .location("GPS: 10.762622, 106.660172").temperatureC(4.5).latitude(10.762622).longitude(106.660172)
                .accuracyMeters(15.0).status("IN_TRANSIT").note("Vị trí GPS trực tiếp từ thiết bị tài xế.")
                .eventTime(Instant.now().minusSeconds(10)).build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));
        when(trackingEvents.findFirstByShipmentIdAndLatitudeIsNotNullAndLongitudeIsNotNullOrderByEventTimeDesc(1L))
                .thenReturn(Optional.of(previousGps));
        when(trackingEvents.findByShipmentIdOrderByEventTimeAsc(1L)).thenReturn(List.of(previousGps));

        service.addTrackingEvent("SHIP-1", new CreateTrackingEventRequest(
                "GPS: 10.762622, 106.660172", 4.5, null, "IN_TRANSIT", "Vị trí GPS trực tiếp từ thiết bị tài xế.",
                10.762622, 106.660172, 8.0), "distributor@example.com", false);

        verify(trackingEvents).save(same(previousGps));
        assertEquals(8.0, previousGps.getAccuracyMeters());
    }

    @Test
    void rejectsShipmentClaimWhenOrderIsAlreadyOwnedByAnotherDistributor() {
        Order order = Order.builder().orderCode("ORD-1").status("CONFIRMED").distributorEmail("other@example.com").build();
        when(shipments.findByShipmentCodeIgnoreCase(any())).thenReturn(Optional.empty());
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-1"))).thenReturn(List.of(order));

        CreateShipmentRequest request = new CreateShipmentRequest("SHIP-2", List.of("ORD-1"), "Driver", "0900000000",
                "51A-123.45", "Warehouse", "Customer", "Produce", null, 4.0, null, null, null);

        assertThrows(ConflictException.class, () -> service.create(request, "distributor@example.com", false));
        verify(shipments, never()).save(any());
    }

    @Test
    void allowsShipmentClaimWhenOrderIsPaid() {
        Order order = Order.builder().orderCode("ORD-PAID").status("PAID").build();
        when(shipments.findByShipmentCodeIgnoreCase(any())).thenReturn(Optional.empty());
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-PAID"))).thenReturn(List.of(order));
        when(shipments.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        CreateShipmentRequest request = new CreateShipmentRequest("SHIP-3", List.of("ORD-PAID"), "Driver", "0900000000",
                "51A-123.45", "Warehouse", "Customer", "Produce", null, 4.0, null, null, null);

        var response = service.create(request, "distributor@example.com", false);
        assertEquals("SHIP-3", response.shipmentCode());
        assertEquals("distributor@example.com", order.getDistributorEmail());
        assertEquals("SHIP-3", order.getShipmentCode());
        verify(notifications).notifyDistributor("distributor@example.com", DistributorNotificationType.SHIPMENT_ASSIGNED,
                "Có chuyến hàng mới", "Bạn được phân công xử lý chuyến SHIP-3.", "SHIP-3");
    }

    @Test
    void informsAdminsWhenDistributorChangesShipmentStatus() {
        Shipment shipment = Shipment.builder().id(1L).shipmentCode("SHIP-1").distributorEmail("distributor@example.com")
                .status("PREPARING").driverName("Driver").vehicleNumber("51A-123.45").origin("A").destination("B")
                .productSummary("Produce").build();
        when(shipments.findByCodeForUpdate("SHIP-1")).thenReturn(Optional.of(shipment));

        service.updateStatus("SHIP-1", new UpdateShipmentStatusRequest(
                "IN_TRANSIT", "Warehouse", 4.0, null, null, null, null, null, null),
                "distributor@example.com", false);

        verify(notifications).notifyAdmins(DistributorNotificationType.STATUS_UPDATED,
                "Distributor đã cập nhật trạng thái", "Chuyến SHIP-1 đã chuyển sang trạng thái IN_TRANSIT.", "SHIP-1");
    }

    @Test
    void supportsMultiWarehouseSplitShipmentsWithoutPrematurelyCompletingOrder() {
        Order order = Order.builder()
                .id(77L)
                .orderCode("ORD-SPLIT")
                .status("SHIPPING")
                .distributorEmail("distributor@example.com")
                .shipmentCode("SHIP-DONG")
                .build();
        when(shipments.findByShipmentCodeIgnoreCase(any())).thenReturn(Optional.empty());
        when(orders.findAllByOrderCodeInForUpdate(List.of("ORD-SPLIT"))).thenReturn(List.of(order));
        when(shipments.existsLegacyShipmentForOrderCode("ORD-SPLIT")).thenReturn(true);
        when(shipments.countActiveShipmentsForOrderCode("ORD-SPLIT")).thenReturn(1);
        when(warehouseOrders.countReservedWarehouses(77L)).thenReturn(2);
        when(shipments.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        CreateShipmentRequest secondReq = new CreateShipmentRequest("SHIP-TAY", List.of("ORD-SPLIT"), "Driver 2",
                "0901112222", "51C-888.99", "Kho Tây", "Customer", "Produce part 2", null, 4.0, null, null, null);
        var created = service.create(secondReq, "distributor@example.com", false);
        assertEquals("SHIP-TAY", created.shipmentCode());
        assertEquals("SHIP-DONG", order.getShipmentCode());

        // Delivering SHIP-DONG keeps order in SHIPPING while Kho Tây portion is still pending
        Shipment shipDong = Shipment.builder().id(1L).shipmentCode("SHIP-DONG").orderCodes("ORD-SPLIT")
                .distributorEmail("distributor@example.com").status("IN_TRANSIT").build();
        when(shipments.findByCodeForUpdate("SHIP-DONG")).thenReturn(Optional.of(shipDong));
        when(warehouseOrders.hasUndeliveredWarehousePortions(77L, 1L)).thenReturn(true);

        service.updateStatus("SHIP-DONG",
                new UpdateShipmentStatusRequest("DELIVERED", "Customer", 4.0, null, null, null, null, null, null),
                "distributor@example.com", false);
        assertEquals("SHIPPING", order.getStatus());

        // Delivering SHIP-TAY completes the entire order
        Shipment shipTay = Shipment.builder().id(2L).shipmentCode("SHIP-TAY").orderCodes("ORD-SPLIT")
                .distributorEmail("distributor@example.com").status("IN_TRANSIT").build();
        when(shipments.findByCodeForUpdate("SHIP-TAY")).thenReturn(Optional.of(shipTay));
        when(warehouseOrders.hasUndeliveredWarehousePortions(77L, 2L)).thenReturn(false);

        service.updateStatus("SHIP-TAY",
                new UpdateShipmentStatusRequest("DELIVERED", "Customer", 4.0, null, null, null, null, null, null),
                "distributor@example.com", false);
        assertEquals("DELIVERED", order.getStatus());
    }

    @Test
    void deliveringShipmentMarksPaidAndAwardsOrderLoyaltyPoints() {
        LoyaltyService loyalty = mock(LoyaltyService.class);
        org.springframework.test.util.ReflectionTestUtils.setField(service, "loyaltyService", loyalty);

        Order order = Order.builder()
                .id(88L)
                .orderCode("AGRI-DELIV-88")
                .userEmail("khach@agri.vn")
                .total(250_000L)
                .pointsAwarded(25)
                .status("SHIPPING")
                .paymentMethod("COD")
                .distributorEmail("distributor@example.com")
                .build();
        Shipment shipment = Shipment.builder()
                .id(3L)
                .shipmentCode("SHIP-88")
                .orderCodes("AGRI-DELIV-88")
                .distributorEmail("distributor@example.com")
                .status("IN_TRANSIT")
                .build();
        when(shipments.findByCodeForUpdate("SHIP-88")).thenReturn(Optional.of(shipment));
        when(orders.findAllByOrderCodeInForUpdate(List.of("AGRI-DELIV-88"))).thenReturn(List.of(order));
        when(warehouseOrders.hasUndeliveredWarehousePortions(88L, 3L)).thenReturn(false);

        service.updateStatus("SHIP-88",
                new UpdateShipmentStatusRequest("DELIVERED", "Quận 1", 4.1, null, null, null, null, null, null),
                "distributor@example.com", false);

        assertEquals("DELIVERED", order.getStatus());
        org.junit.jupiter.api.Assertions.assertNotNull(order.getPaidAt());
        verify(loyalty).awardOrderPoints("khach@agri.vn", 250_000L, "AGRI-DELIV-88", 25);
    }

    @Test
    void compressedDeliveryProofPhotoPropagatesAndInvalidUrlIsRejected() throws Exception {
        String compressedWebp = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
        Order order = Order.builder()
                .id(99L)
                .orderCode("AGRI-POD-99")
                .userEmail("khach@agri.vn")
                .total(120_000L)
                .status("SHIPPING")
                .paymentMethod("COD")
                .distributorEmail("distributor@example.com")
                .build();
        Shipment shipment = Shipment.builder()
                .id(9L)
                .shipmentCode("SHIP-POD-99")
                .orderCodes("AGRI-POD-99")
                .distributorEmail("distributor@example.com")
                .status("IN_TRANSIT")
                .destination("Quận 1, TP.HCM")
                .temperatureC(4.0)
                .build();
        when(shipments.findByCodeForUpdate("SHIP-POD-99")).thenReturn(Optional.of(shipment));
        when(orders.findAllByOrderCodeInForUpdate(List.of("AGRI-POD-99"))).thenReturn(List.of(order));
        when(warehouseOrders.hasUndeliveredWarehousePortions(99L, 9L)).thenReturn(false);
        when(trackingEvents.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(receipts.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // Verify Jackson record deserialization with overloaded constructors
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        UpdateShipmentStatusRequest decodedStatus = mapper.readValue(
                "{\"status\":\"DELIVERED\",\"location\":\"Quận 1\",\"proofPhotoUrl\":\"" + compressedWebp + "\"}",
                UpdateShipmentStatusRequest.class);
        assertEquals(compressedWebp, decodedStatus.proofPhotoUrl());

        service.updateStatus("SHIP-POD-99", decodedStatus, "distributor@example.com", false);
        assertEquals("DELIVERED", shipment.getStatus());
        assertEquals(compressedWebp, order.getDeliveryProofPhotoUrl());
        verify(trackingEvents).save(argThat(ev -> compressedWebp.equals(ev.getProofPhotoUrl())));

        String receiptWebp = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";
        service.receive("SHIP-POD-99",
                new com.example.myfullstackapp.dto.distributor.ReceiveShipmentRequest(
                        "Nguyễn Văn An", "0909123456", "Nhận đủ", "AGRITRACE-SHIP-POD-99", null, receiptWebp),
                "distributor@example.com", false);
        assertEquals(receiptWebp, order.getDeliveryProofPhotoUrl());
        verify(receipts).save(argThat(r -> receiptWebp.equals(r.getProofPhotoUrl())));

        assertThrows(IllegalArgumentException.class, () -> service.updateStatus(
                "SHIP-POD-99",
                new UpdateShipmentStatusRequest("DELIVERED", "Quận 1", null, null, null, null, null, null, null, "data:image/svg+xml;base64,PHN2Zz4="),
                "distributor@example.com",
                false));

        String oversized = "data:image/webp;base64," + "A".repeat(120_000);
        assertThrows(IllegalArgumentException.class, () -> service.updateStatus(
                "SHIP-POD-99",
                new UpdateShipmentStatusRequest("DELIVERED", "Quận 1", null, null, null, null, null, null, null, oversized),
                "distributor@example.com",
                false));
    }
}
