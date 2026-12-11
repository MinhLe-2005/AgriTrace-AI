package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.DistributorNotificationType;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.Shipment;
import com.example.myfullstackapp.entity.ShipmentTrackingEvent;
import com.example.myfullstackapp.event.DistributorShipmentChanged;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.ShipmentTrackingEventRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OrderDeliverySyncServiceTest {

    @Test
    void customerConfirmingDeliveredUpdatesSingleOrderShipmentAndNotifiesDistributor() {
        ShipmentRepository shipmentRepo = mock(ShipmentRepository.class);
        ShipmentTrackingEventRepository eventRepo = mock(ShipmentTrackingEventRepository.class);
        OrderRepository orderRepo = mock(OrderRepository.class);
        DistributorNotificationService notifService = mock(DistributorNotificationService.class);
        ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);

        OrderDeliverySyncService service = new OrderDeliverySyncService(
                shipmentRepo, eventRepo, orderRepo, notifService, publisher
        );

        Order order = Order.builder()
                .orderCode("AGRI-DELIVER-1")
                .shipmentCode("SHIP-001")
                .receiverAddress("12 Nguyễn Huệ, Quận 1")
                .status("DELIVERED")
                .build();

        Shipment shipment = Shipment.builder()
                .id(10L)
                .shipmentCode("SHIP-001")
                .distributorEmail("driver@agri.vn")
                .orderCodes("AGRI-DELIVER-1")
                .destination("Quận 1, TP.HCM")
                .temperatureC(4.2)
                .status("IN_TRANSIT")
                .build();

        when(shipmentRepo.findByShipmentCodeIgnoreCase("SHIP-001")).thenReturn(Optional.of(shipment));
        when(shipmentRepo.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(shipment));
        when(shipmentRepo.save(any(Shipment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(eventRepo.save(any(ShipmentTrackingEvent.class))).thenAnswer(inv -> inv.getArgument(0));

        service.syncCustomerDelivered(order);

        assertEquals("DELIVERED", shipment.getStatus());
        assertNotNull(shipment.getActualArrival());

        ArgumentCaptor<ShipmentTrackingEvent> eventCaptor = ArgumentCaptor.forClass(ShipmentTrackingEvent.class);
        verify(eventRepo).save(eventCaptor.capture());
        assertEquals("DELIVERED", eventCaptor.getValue().getStatus());
        assertEquals("12 Nguyễn Huệ, Quận 1", eventCaptor.getValue().getLocation());

        verify(notifService).notifyDistributor(
                eq("driver@agri.vn"),
                eq(DistributorNotificationType.STATUS_UPDATED),
                anyString(),
                contains("AGRI-DELIVER-1"),
                eq("SHIP-001")
        );
        verify(publisher).publishEvent(any(DistributorShipmentChanged.class));
    }

    @Test
    void multiOrderShipmentStaysInTransitUntilAllOrdersDelivered() {
        ShipmentRepository shipmentRepo = mock(ShipmentRepository.class);
        ShipmentTrackingEventRepository eventRepo = mock(ShipmentTrackingEventRepository.class);
        OrderRepository orderRepo = mock(OrderRepository.class);
        DistributorNotificationService notifService = mock(DistributorNotificationService.class);
        ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);

        OrderDeliverySyncService service = new OrderDeliverySyncService(
                shipmentRepo, eventRepo, orderRepo, notifService, publisher
        );

        Order order1 = Order.builder()
                .orderCode("AGRI-100")
                .shipmentCode("SHIP-MULTI")
                .receiverAddress("Thủ Đức")
                .status("DELIVERED")
                .build();
        Order order2 = Order.builder()
                .orderCode("AGRI-101")
                .shipmentCode("SHIP-MULTI")
                .receiverAddress("Bình Thạnh")
                .status("SHIPPING")
                .build();

        Shipment shipment = Shipment.builder()
                .id(11L)
                .shipmentCode("SHIP-MULTI")
                .distributorEmail("driver@agri.vn")
                .orderCodes("AGRI-100,AGRI-101")
                .destination("TP.HCM")
                .status("IN_TRANSIT")
                .build();

        when(shipmentRepo.findByShipmentCodeIgnoreCase("SHIP-MULTI")).thenReturn(Optional.of(shipment));
        when(shipmentRepo.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(shipment));
        when(orderRepo.findByOrderCodeIn(List.of("AGRI-100", "AGRI-101"))).thenReturn(List.of(order1, order2));

        service.syncCustomerDelivered(order1);

        assertEquals("IN_TRANSIT", shipment.getStatus());
        verify(shipmentRepo, never()).save(any());
        verify(eventRepo).save(any(ShipmentTrackingEvent.class));
        verify(notifService).notifyDistributor(
                eq("driver@agri.vn"),
                eq(DistributorNotificationType.STATUS_UPDATED),
                anyString(),
                contains("AGRI-100"),
                eq("SHIP-MULTI")
        );
    }
}
