package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.order.OrderJourneyResponse;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.repository.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OrderJourneyServiceTest {

    @Test
    void buildJourneyConnectsFarmWarehouseAndDistributorStages() {
        FarmRepository farmRepo = mock(FarmRepository.class);
        FarmerCertificateRepository certRepo = mock(FarmerCertificateRepository.class);
        HarvestLotRepository lotRepo = mock(HarvestLotRepository.class);
        ShipmentRepository shipmentRepo = mock(ShipmentRepository.class);
        ShipmentTrackingEventRepository eventRepo = mock(ShipmentTrackingEventRepository.class);
        WarehouseOrderQuery whQuery = mock(WarehouseOrderQuery.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);

        OrderJourneyService service = new OrderJourneyService(
                farmRepo, certRepo, lotRepo, shipmentRepo, eventRepo, whQuery, jdbc
        );

        Order order = Order.builder()
                .id(42L)
                .orderCode("AGRI-9999")
                .status("SHIPPING")
                .lotCode("LOT-XL-2026-08")
                .shipmentCode("SHIP-01")
                .receiverAddress("123 Cầu Giấy, Hà Nội")
                .items(List.of(OrderItem.builder()
                        .name("Xà Lách Lô Lô Xanh")
                        .origin("Nông Trại Xanh Thủy Canh Đà Lạt")
                        .cert("VietGAP")
                        .build()))
                .build();

        Farm farm = new Farm();
        farm.setCode("FARM-DL-01");
        farm.setName("Nông Trại Xanh Thủy Canh Đà Lạt");
        farm.setProvince("Lâm Đồng");
        farm.setCertStandard("VietGAP");
        farm.setRating(4.9);

        FarmerCertificate cert = new FarmerCertificate();
        cert.setCertNumber("VG-2026-888");
        cert.setName("Chứng nhận VietGAP 2026");
        cert.setStatus("ACTIVE");

        Shipment shipment = Shipment.builder()
                .id(7L)
                .shipmentCode("SHIP-01")
                .driverName("Lê Hoàng Tài Xế")
                .driverPhone("0909111222")
                .vehicleNumber("29C-888.99")
                .origin("Kho Đà Lạt")
                .destination("Hà Nội")
                .temperatureC(3.8)
                .status("IN_TRANSIT")
                .build();

        ShipmentTrackingEvent stop = ShipmentTrackingEvent.builder()
                .location("Trạm trung chuyển Đà Nẵng")
                .temperatureC(3.6)
                .humidityPercent(86.0)
                .status("IN_TRANSIT")
                .note("Chuỗi lạnh ổn định")
                .eventTime(Instant.now())
                .build();

        when(lotRepo.findByCodeIgnoreCase("LOT-XL-2026-08")).thenReturn(Optional.empty());
        when(farmRepo.findAllByOrderByIdAsc()).thenReturn(List.of(farm));
        when(certRepo.findByFarmCode("FARM-DL-01")).thenReturn(List.of(cert));
        when(whQuery.preparation(anyCollection())).thenReturn(Map.of());
        when(whQuery.itemLotSummaries(anyCollection())).thenReturn(Map.of(42L, Map.of("Xà Lách", "LOT-XL-2026-08 (1 kg)")));
        when(shipmentRepo.findByShipmentCodeIgnoreCase("SHIP-01")).thenReturn(Optional.of(shipment));
        when(eventRepo.findByShipmentIdOrderByEventTimeDesc(7L)).thenReturn(List.of(stop));

        OrderJourneyResponse journey = service.buildJourney(order);

        assertNotNull(journey.farm());
        assertEquals("FARM-DL-01", journey.farm().farmCode());
        assertEquals(1, journey.farm().certificates().size());
        assertNotNull(journey.warehouse());
        assertEquals(1, journey.warehouse().lotSummaries().size());
        assertNotNull(journey.distributor());
        assertEquals("Lê Hoàng Tài Xế", journey.distributor().driverName());
        assertEquals("29C-888.99", journey.distributor().vehicleNumber());
        assertEquals(3.6, journey.distributor().temperatureC());
        assertEquals(1, journey.distributor().trackingEvents().size());
    }
}
