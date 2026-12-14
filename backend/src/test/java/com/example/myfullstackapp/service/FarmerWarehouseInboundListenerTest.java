package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.example.myfullstackapp.entity.FarmerUploadedMedia;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

class FarmerWarehouseInboundListenerTest {

    @Test
    void sendsDefectEmailToFarmerOnDamagedInboundAndSkipsWhenClean() {
        HarvestLotRepository lots = mock(HarvestLotRepository.class);
        TraceabilityRecordRepository traces = mock(TraceabilityRecordRepository.class);
        FarmerBatchEventStream stream = mock(FarmerBatchEventStream.class);
        EmailService emailService = mock(EmailService.class);
        UserRepository users = mock(UserRepository.class);

        UUID farmerUserId = UUID.randomUUID();
        HarvestLot lot =
                HarvestLot.builder()
                        .id(201L)
                        .code("DN-DEMO-200")
                        .product("Xà Lách Thủy Canh")
                        .farmName("Nông Trại Xanh Đà Lạt")
                        .ownerId("farmer_" + farmerUserId)
                        .qty("200")
                        .unit("kg")
                        .harvestDate("11/12/2026")
                        .expiryDate("25/12/2026")
                        .build();

        when(lots.findByCodeIgnoreCase("DN-DEMO-200")).thenReturn(Optional.of(lot));
        when(lots.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(traces.findByBatchCodeIgnoreCase("DN-DEMO-200")).thenReturn(Optional.empty());
        when(users.findById(farmerUserId))
                .thenReturn(Optional.of(User.builder().id(farmerUserId).email("nongdan.real@gmail.com").build()));

        FarmerWarehouseInboundListener listener =
                new FarmerWarehouseInboundListener(lots, traces, stream, new ObjectMapper());
        listener.setEmailDependencies(emailService, users, "");
        listener.setAsyncEmail(false);

        // Case 1: 150/200 kg good + 50 kg damaged -> sends email + SSE WAREHOUSE_INBOUND_DEFECT
        var defectSummary =
                new WarehouseLotInboundEvent.LotReceiptSummary(
                        "DN-DEMO-200",
                        new BigDecimal("200"),
                        new BigDecimal("150"),
                        new BigDecimal("50"),
                        new BigDecimal("150"),
                        new BigDecimal("50"),
                        "Dập nát khi vận chuyển",
                        "[DN-MAT] DN-K01",
                        true);
        listener.onWarehouseInboundConfirmed(
                new WarehouseLotInboundEvent(
                        "Kho Lạnh Miền Trung - Đà Nẵng",
                        "warehouse@sportvenue.com",
                        List.of("DN-DEMO-200"),
                        List.of("DN-DEMO-200"),
                        List.of(defectSummary)));

        verify(emailService)
                .sendWarehouseInboundDefectEmail(
                        eq("nongdan.real@gmail.com"),
                        eq("Nông Trại Xanh Đà Lạt"),
                        eq("DN-DEMO-200"),
                        eq("Xà Lách Thủy Canh"),
                        eq("Kho Lạnh Miền Trung - Đà Nẵng"),
                        eq("[DN-MAT] DN-K01"),
                        eq("200"),
                        eq("150"),
                        eq("50"),
                        eq("25"),
                        eq("Dập nát khi vận chuyển"),
                        eq("warehouse@sportvenue.com"),
                        anyString());
        verify(stream)
                .broadcastBatchChanged(
                        any(), eq("WAREHOUSE_INBOUND_DEFECT"), contains("50 kg"), eq("WAREHOUSE"));

        // Case 2: Clean 200/200 kg (0 damaged) -> does NOT send defect email
        reset(emailService);
        var cleanSummary =
                new WarehouseLotInboundEvent.LotReceiptSummary(
                        "DN-DEMO-200",
                        new BigDecimal("200"),
                        new BigDecimal("200"),
                        BigDecimal.ZERO,
                        new BigDecimal("200"),
                        BigDecimal.ZERO,
                        null,
                        "[DN-MAT] DN-K01",
                        true);
        listener.onWarehouseInboundConfirmed(
                new WarehouseLotInboundEvent(
                        "Kho Lạnh Miền Trung - Đà Nẵng",
                        "warehouse@sportvenue.com",
                        List.of("DN-DEMO-200"),
                        List.of("DN-DEMO-200"),
                        List.of(cleanSummary)));
        verifyNoInteractions(emailService);

        // Case 3: SMTP error never breaks inbound sync
        doThrow(new RuntimeException("SMTP timeout"))
                .when(emailService)
                .sendWarehouseInboundDefectEmail(
                        any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any(), any());
        assertDoesNotThrow(
                () ->
                        listener.onWarehouseInboundConfirmed(
                                new WarehouseLotInboundEvent(
                                        "Kho Lạnh Miền Trung - Đà Nẵng",
                                        "warehouse@sportvenue.com",
                                        List.of("DN-DEMO-200"),
                                        List.of("DN-DEMO-200"),
                                        List.of(defectSummary))));
    }

    @Test
    void embedsInlineEvidencePhotoIntoDefectEmailWhenUploaded() {
        HarvestLotRepository lots = mock(HarvestLotRepository.class);
        TraceabilityRecordRepository traces = mock(TraceabilityRecordRepository.class);
        FarmerBatchEventStream stream = mock(FarmerBatchEventStream.class);
        EmailService emailService = mock(EmailService.class);
        UserRepository users = mock(UserRepository.class);
        FarmerMediaStorageService mediaService = mock(FarmerMediaStorageService.class);

        UUID mediaId = UUID.randomUUID();
        byte[] fakePng = new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47};
        String mediaUrl = "/api/v1/farmer/uploads/" + mediaId;
        when(mediaService.getMedia(mediaId))
                .thenReturn(
                        Optional.of(
                                FarmerUploadedMedia.builder()
                                        .id(mediaId)
                                        .fileName("hang-loi.png")
                                        .contentType("image/png")
                                        .data(fakePng)
                                        .build()));

        HarvestLot lot =
                HarvestLot.builder()
                        .id(305L)
                        .code("HN-LOT-80")
                        .product("Cà Chua Bi Hữu Cơ")
                        .farmName("Nông Trại Mộc Châu")
                        .ownerId("farmer@agritrace.vn")
                        .qty("80")
                        .unit("kg")
                        .harvestDate("11/12/2026")
                        .expiryDate("22/12/2026")
                        .build();
        when(lots.findByCodeIgnoreCase("HN-LOT-80")).thenReturn(Optional.of(lot));
        when(lots.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(traces.findByBatchCodeIgnoreCase("HN-LOT-80")).thenReturn(Optional.empty());

        FarmerWarehouseInboundListener listener =
                new FarmerWarehouseInboundListener(lots, traces, stream, new ObjectMapper());
        listener.setEmailDependencies(emailService, users, "");
        listener.setMediaStorageService(mediaService);
        listener.setAsyncEmail(false);

        var summary =
                new WarehouseLotInboundEvent.LotReceiptSummary(
                        "HN-LOT-80",
                        new BigDecimal("80"),
                        new BigDecimal("68"),
                        new BigDecimal("12"),
                        new BigDecimal("68"),
                        new BigDecimal("12"),
                        "Dập nát thùng số 2",
                        "[HN-MAT] HN-K01",
                        true,
                        mediaUrl);
        listener.onWarehouseInboundConfirmed(
                new WarehouseLotInboundEvent(
                        "Kho Lạnh Miền Bắc - Hà Nội",
                        "warehouse@sportvenue.com",
                        List.of("HN-LOT-80"),
                        List.of("HN-LOT-80"),
                        List.of(summary)));

        assertEquals(mediaUrl, lot.getDefectEvidenceUrl());
        assertEquals("PENDING", lot.getDefectAckStatus());
        verify(emailService)
                .sendWarehouseInboundDefectEmail(
                        eq("farmer@agritrace.vn"),
                        eq("Nông Trại Mộc Châu"),
                        eq("HN-LOT-80"),
                        eq("Cà Chua Bi Hữu Cơ"),
                        eq("Kho Lạnh Miền Bắc - Hà Nội"),
                        eq("[HN-MAT] HN-K01"),
                        eq("80"),
                        eq("68"),
                        eq("12"),
                        eq("15"),
                        eq("Dập nát thùng số 2"),
                        eq("warehouse@sportvenue.com"),
                        anyString(),
                        eq(fakePng),
                        eq("image/png"),
                        eq(mediaUrl));
    }

    @Test
    void preservesDefectNotesAcrossMultipleDamagedReceipts() {
        HarvestLotRepository lots = mock(HarvestLotRepository.class);
        TraceabilityRecordRepository traces = mock(TraceabilityRecordRepository.class);
        FarmerBatchEventStream stream = mock(FarmerBatchEventStream.class);

        HarvestLot lot = HarvestLot.builder()
                .id(404L)
                .code("DL-MULTI-100")
                .product("Dâu Tây")
                .farmName("Nông Trại A")
                .qty("100")
                .unit("kg")
                .harvestDate("11/12/2026")
                .expiryDate("20/12/2026")
                .build();
        when(lots.findByCodeIgnoreCase("DL-MULTI-100")).thenReturn(Optional.of(lot));
        when(lots.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(traces.findByBatchCodeIgnoreCase("DL-MULTI-100")).thenReturn(Optional.empty());

        FarmerWarehouseInboundListener listener =
                new FarmerWarehouseInboundListener(lots, traces, stream, new ObjectMapper());

        listener.onWarehouseInboundConfirmed(new WarehouseLotInboundEvent(
                "Kho Đà Lạt", "staff1", List.of("DL-MULTI-100"), List.of(),
                List.of(new WarehouseLotInboundEvent.LotReceiptSummary(
                        "DL-MULTI-100", new BigDecimal("100"), new BigDecimal("40"), new BigDecimal("10"),
                        new BigDecimal("40"), new BigDecimal("10"), "Thùng 1 dập", "K01", false))));

        listener.onWarehouseInboundConfirmed(new WarehouseLotInboundEvent(
                "Kho Đà Lạt", "staff2", List.of("DL-MULTI-100"), List.of("DL-MULTI-100"),
                List.of(new WarehouseLotInboundEvent.LotReceiptSummary(
                        "DL-MULTI-100", new BigDecimal("100"), new BigDecimal("45"), new BigDecimal("5"),
                        new BigDecimal("85"), new BigDecimal("15"), "Thùng 2 mốc nhẹ", "K02", true))));

        assertTrue(lot.getDefectNote().contains("Thùng 1 dập"));
        assertTrue(lot.getDefectNote().contains("Thùng 2 mốc nhẹ"));
        assertEquals(85.0, lot.getReceivedGoodKg());
        assertEquals(15.0, lot.getDamagedKg());
    }
}
