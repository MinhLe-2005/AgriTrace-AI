package com.example.myfullstackapp.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.example.myfullstackapp.config.SecurityConfig;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.exception.WarehouseIntegrationException;
import com.example.myfullstackapp.repository.WarehouseLotQuery;
import com.example.myfullstackapp.security.*;
import com.example.myfullstackapp.service.*;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.UUID;

@WebMvcTest({
    InboundReceiptController.class,
    InventoryController.class,
    StockMovementController.class,
    OutboundReceiptController.class,
    StockReservationController.class
})
@ActiveProfiles("warehouse-test")
@Import({SecurityConfig.class, RestAuthenticationEntryPoint.class, RestAccessDeniedHandler.class})
class InboundReceiptControllerTest {
    private final String base = "/api/v1/warehouses/" + UUID.randomUUID() + "/inbound-receipts";
    @Autowired
    private MockMvc mvc;
    @MockitoBean
    private WarehouseDocumentService receipts;
    @MockitoBean
    private InventoryService inventory;
    @MockitoBean
    private WarehouseLotQuery lots;
    @MockitoBean
    private StockMovementService stockMovements;
    @MockitoBean
    private StockReservationService reservations;
    @MockitoBean
    private WarehouseWeightService weights;
    @MockitoBean
    private JwtTokenService jwtTokenService;
    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @Test
    void anonymousCannotReadReceipts() throws Exception {
        mvc.perform(get(base)).andExpect(status().isUnauthorized());
        verifyNoInteractions(receipts);
    }

    @Test
    void customerCannotReserveOrConfigureWeight() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        mvc.perform(
                        post(warehouseBase + "/reservations")
                                .with(user("customer").roles("CUSTOMER"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"orderId\":1,\"productId\":\"Rau\",\"quantityKg\":1,\"ttlMinutes\":30}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get(warehouseBase + "/unit-conversions")
                                .with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isForbidden());
        verifyNoInteractions(reservations, weights);
    }

    @Test
    void handoverActorComesFromAuthenticatedPrincipal() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        UUID documentId = UUID.randomUUID();
        mvc.perform(
                        put(warehouseBase + "/documents/" + documentId + "/handover")
                                .with(user("handover-staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"reference\":\"REF-001\"}"))
                .andExpect(status().isOk());
        verify(receipts).handover(any(), eq(documentId), any(), eq("handover-staff"));
    }

    @Test
    void inventoryAndLedgerUseWarehouseAuthorization() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        mvc.perform(get(warehouseBase + "/inventory").with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get(warehouseBase + "/movements")
                                .param("from", "2026-10-01")
                                .param("to", "2026-10-29")
                                .with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isForbidden());
        verifyNoInteractions(inventory, stockMovements);
    }

    @Test
    void inventoryRejectsInvalidPagination() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        mvc.perform(
                        get(warehouseBase + "/inventory")
                                .param("page", "-1")
                                .with(user("staff").roles("WAREHOUSE")))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(inventory);
    }

    @ParameterizedTest
    @ValueSource(strings = {"FARMER", "CUSTOMER", "DISTRIBUTOR"})
    void otherRolesCannotConfirm(String role) throws Exception {
        mvc.perform(
                        put(base + "/" + UUID.randomUUID() + "/confirm")
                                .with(user("other").roles(role)))
                .andExpect(status().isForbidden());
        verifyNoInteractions(receipts);
    }

    @Test
    void emptyLinesAndNegativeQuantitiesAreRejected() throws Exception {
        var staff = user("staff").roles("WAREHOUSE");
        mvc.perform(
                        post(base)
                                .with(staff)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"lines\":[]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post(base)
                                .with(staff)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"lines\":[{\"lotId\":\"1\",\"locationId\":\""
                                                + UUID.randomUUID()
                                                + "\",\"quantityKg\":-1}]}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(receipts);
    }

    @Test
    void actorComesFromAuthenticatedPrincipal() throws Exception {
        mvc.perform(
                        post(base)
                                .with(user("verified-staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"lines\":[{\"lotId\":\"1\",\"locationId\":\""
                                                + UUID.randomUUID()
                                                + "\",\"quantityKg\":1}]}"))
                .andExpect(status().isCreated());
        verify(receipts).create(any(), any(), any(), eq("verified-staff"));
    }

    @Test
    void farmerContractFailureReturns503() throws Exception {
        when(inventory.requireWarehouse(any())).thenReturn(warehouse());
        when(lots.approved(isNull(), any()))
                .thenThrow(new WarehouseIntegrationException("Farmer integration unavailable"));
        mvc.perform(get(base + "/eligible-lots").with(user("admin").roles("ADMIN")))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.errorCode").value("WAREHOUSE_INTEGRATION_UNAVAILABLE"));
    }

    @Test
    void eligibleLotsByCodeAndSearchQuery() throws Exception {
        when(inventory.requireWarehouse(any())).thenReturn(warehouse());
        var lot =
                new LotSummary(
                        "12",
                        "Xoài Cát",
                        "LOT-XC-01",
                        java.time.LocalDate.of(2026, 12, 31),
                        new java.math.BigDecimal("120.000"),
                        "KG",
                        "APPROVED");
        when(lots.eligibleByCode(eq("LOT-XC-01"), any())).thenReturn(lot);
        when(lots.approved(eq("XC"), any())).thenReturn(java.util.List.of(lot));

        mvc.perform(
                        get(base + "/eligible-lots/by-code")
                                .param("code", "LOT-XC-01")
                                .with(user("staff").roles("WAREHOUSE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.lotCode").value("LOT-XC-01"));

        mvc.perform(
                        get(base + "/eligible-lots")
                                .param("q", "XC")
                                .with(user("staff").roles("WAREHOUSE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].lotCode").value("LOT-XC-01"));

        mvc.perform(
                        get(base + "/eligible-lots/by-code")
                                .param("code", " ")
                                .with(user("staff").roles("WAREHOUSE")))
                .andExpect(status().isBadRequest());

        mvc.perform(
                        get(base + "/eligible-lots/by-code")
                                .param("code", "LOT-XC-01")
                                .with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isForbidden());
    }

    private com.example.myfullstackapp.entity.Warehouse warehouse() {
        var warehouse = new com.example.myfullstackapp.entity.Warehouse();
        warehouse.setName("Kho thử");
        return warehouse;
    }

    @Test
    void malformedBodyReturns400() throws Exception {
        mvc.perform(
                        post(base)
                                .with(user("staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void warehouseStaffCanUpdateDraftDocumentAndInboundReceipt() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        UUID documentId = UUID.randomUUID();
        String payload =
                "{\"note\":\"Sửa nháp\",\"lines\":[{\"lotId\":\"12\",\"locationId\":\""
                        + UUID.randomUUID()
                        + "\",\"quantityKg\":5}]}";
        mvc.perform(
                        put(warehouseBase + "/documents/" + documentId)
                                .with(user("staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isOk());
        verify(receipts).updateDraft(any(), eq(documentId), any());

        mvc.perform(
                        put(base + "/" + documentId)
                                .with(user("staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isOk());
        verify(receipts).updateInboundDraft(any(), eq(documentId), any());

        mvc.perform(
                        put(warehouseBase + "/documents/" + documentId)
                                .with(user("customer").roles("CUSTOMER"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isForbidden());
    }

    @Test
    void receiveTransferBindsOptionalTargetLocationIdAndPrincipal() throws Exception {
        String warehouseBase = base.substring(0, base.lastIndexOf('/'));
        UUID documentId = UUID.randomUUID();
        UUID lineId = UUID.randomUUID();
        UUID destLocationId = UUID.randomUUID();
        String payload =
                "{\"lines\":[{\"lineId\":\""
                        + lineId
                        + "\",\"receivedKg\":25.5,\"targetLocationId\":\""
                        + destLocationId
                        + "\"}],\"note\":\"Nhận tại kệ đích\"}";

        mvc.perform(
                        put(warehouseBase + "/documents/" + documentId + "/receive")
                                .with(user("dest-staff").roles("WAREHOUSE"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isOk());

        verify(receipts)
                .receiveTransfer(
                        any(),
                        eq(documentId),
                        argThat(
                                input ->
                                        input.lines().size() == 1
                                                && lineId.equals(input.lines().getFirst().lineId())
                                                && destLocationId.equals(
                                                        input.lines()
                                                                .getFirst()
                                                                .targetLocationId())),
                        eq("dest-staff"));
    }
}
