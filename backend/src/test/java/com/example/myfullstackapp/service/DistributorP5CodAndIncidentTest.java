package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DistributorP5CodAndIncidentTest {

    private CodReconciliationRepository codRepo;
    private ColdChainIncidentRepository incidentRepo;
    private OrderRepository orderRepo;
    private ShipmentRepository shipmentRepo;
    private ShipmentItemRepository shipmentItemRepo;
    private CodReconciliationService codService;
    private ColdChainIncidentService incidentService;

    @BeforeEach
    void setUp() {
        codRepo = mock(CodReconciliationRepository.class);
        incidentRepo = mock(ColdChainIncidentRepository.class);
        orderRepo = mock(OrderRepository.class);
        shipmentRepo = mock(ShipmentRepository.class);
        shipmentItemRepo = mock(ShipmentItemRepository.class);

        codService = new CodReconciliationService(codRepo, orderRepo, shipmentRepo);
        incidentService = new ColdChainIncidentService(incidentRepo, shipmentItemRepo, shipmentRepo, orderRepo, codRepo);

        when(codRepo.save(any())).thenAnswer(inv -> {
            CodReconciliation r = inv.getArgument(0);
            if (r.getId() == null) r.setId(1L);
            return r;
        });
        when(incidentRepo.save(any())).thenAnswer(inv -> {
            ColdChainIncident inc = inv.getArgument(0);
            if (inc.getId() == null) inc.setId(10L);
            return inc;
        });
        when(shipmentRepo.save(any())).thenAnswer(inv -> {
            Shipment s = inv.getArgument(0);
            if (s.getId() == null) s.setId(77L);
            return s;
        });
    }

    @Test
    void task20_codLifecycleOnlyMarksOrderPaidWhenVerified() {
        Order order = Order.builder().id(10L).orderCode("ORD-COD").paymentMethod("COD").total(250_000L).build();
        Shipment shipment = Shipment.builder().id(5L).shipmentCode("SHIP-COD").distributorEmail("dist@example.com").build();

        when(codRepo.findByOrderIdAndShipmentId(10L, 5L)).thenReturn(Optional.empty());
        CodReconciliation created = codService.ensureForCodDelivery(order, shipment);
        assertEquals(CodReconciliationStatus.PENDING_COLLECTION, created.getStatus());
        assertNull(order.getPaidAt());

        when(codRepo.findById(1L)).thenReturn(Optional.of(created));
        when(shipmentRepo.findById(5L)).thenReturn(Optional.of(shipment));
        when(orderRepo.findById(10L)).thenReturn(Optional.of(order));

        codService.collect(1L, 250_000L, "https://img/cod1.jpg", "Thu đủ", "dist@example.com", false);
        assertEquals(CodReconciliationStatus.COLLECTED, created.getStatus());

        codService.handOver(1L, 250_000L, "https://img/cod2.jpg", "Nộp tiền", "dist@example.com", false);
        assertEquals(CodReconciliationStatus.HANDED_OVER, created.getStatus());

        CodReconciliation verified = codService.verify(1L, "Khớp sổ", "admin@example.com", true);
        assertEquals(CodReconciliationStatus.VERIFIED, verified.getStatus());
        assertNotNull(order.getPaidAt());
        assertEquals("COD-PAID-ORD-COD", order.getPaymentRef());
    }

    @Test
    void task21_incidentWorkflowLinksItemLotOrderCodAndClosesCleanly() {
        Order order = Order.builder().id(10L).orderCode("ORD-INC").paymentMethod("COD").total(200_000L).build();
        OrderItem oi = OrderItem.builder().id(101L).order(order).productId("1").name("Xà lách").qty("5 kg").price(40000L).build();
        Shipment shipment = Shipment.builder().id(5L).shipmentCode("SHIP-INC").distributorEmail("dist@example.com")
                .driverName("Tài xế A").vehicleNumber("51H-1").origin("Kho").destination("Khách").build();
        ShipmentItem si = ShipmentItem.builder().id(501L).shipment(shipment).orderItem(oi).lotCode("LOT-INC")
                .plannedQuantity(new BigDecimal("5.000")).damagedQuantity(new BigDecimal("2.000"))
                .itemStatus(ShipmentItemStatus.DAMAGED).unit("kg").build();
        CodReconciliation cod = CodReconciliation.builder().id(1L).orderId(10L).shipmentId(5L).expectedAmount(200_000L).build();

        when(codRepo.findByOrderIdAndShipmentId(10L, 5L)).thenReturn(Optional.of(cod));
        when(incidentRepo.findByShipmentItemId(501L)).thenReturn(Optional.empty());

        ColdChainIncident inc = incidentService.createFromReceiveLine(si, "https://img/dmg.jpg", "Dập nát 2kg");
        assertEquals(ColdChainIncidentStatus.OPEN, inc.getStatus());
        assertEquals(501L, inc.getShipmentItemId());
        assertEquals("LOT-INC", inc.getLotCode());
        assertEquals(101L, inc.getOrderItemId());
        assertEquals(10L, inc.getOrderId());
        assertEquals(1L, inc.getCodReconciliationId());

        when(incidentRepo.findById(10L)).thenReturn(Optional.of(inc));
        when(shipmentItemRepo.findById(501L)).thenReturn(Optional.of(si));
        when(codRepo.findById(1L)).thenReturn(Optional.of(cod));
        when(orderRepo.findById(10L)).thenReturn(Optional.of(order));

        incidentService.review(10L, ColdChainIncidentDecision.RETURN_GOODS, "Thu hồi 2kg", "admin@example.com", true);
        assertEquals(ColdChainIncidentStatus.DECISION_MADE, inc.getStatus());

        incidentService.createReturnShipment(10L, null, null, "admin@example.com", true);
        assertEquals(ColdChainIncidentStatus.RETURN_SHIPMENT_CREATED, inc.getStatus());
        assertNotNull(inc.getReturnShipmentId());

        incidentService.adjustInventory(10L, new BigDecimal("2.000"), "Nhập trả kho 2kg", true);
        assertEquals(ColdChainIncidentStatus.INVENTORY_ADJUSTED, inc.getStatus());
        assertEquals(new BigDecimal("2.000"), si.getReturnedQuantity());

        incidentService.adjustCodAndRefund(10L, 80_000L, true);
        assertEquals(ColdChainIncidentStatus.COD_REFUND_ADJUSTED, inc.getStatus());
        assertEquals(120_000L, cod.getExpectedAmount());
        assertEquals(80_000L, order.getRefundAmount());

        incidentService.close(10L, true);
        assertEquals(ColdChainIncidentStatus.CLOSED, inc.getStatus());
    }
}

