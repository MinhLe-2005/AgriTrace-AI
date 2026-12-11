package com.example.myfullstackapp.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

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
}
