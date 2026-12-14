package com.example.myfullstackapp.service;

import com.example.myfullstackapp.controller.FarmerController;
import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.Farm;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.repository.FarmRepository;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.repository.ShipmentRepository;
import com.example.myfullstackapp.repository.StockBalanceRepository;
import com.example.myfullstackapp.repository.StockMovementRepository;
import com.example.myfullstackapp.repository.TraceabilityRecordRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class FarmerFarmVerificationTest {

    @Mock
    private FarmRepository farmRepository;

    @Mock
    private FarmerOwnershipResolver ownershipResolver;

    private FarmerController buildController() {
        return new FarmerController(
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                farmRepository,
                null,
                ownershipResolver
        );
    }

    @Test
    void createFarmWithoutLandDocsSavesAsNotSubmitted() {
        when(farmRepository.existsByCodeIgnoreCase("NT-NEW-01")).thenReturn(false);
        when(ownershipResolver.resolveEffectiveOwnerId("farmer_hung", "NT-NEW-01")).thenReturn("farmer_hung");
        when(farmRepository.save(any())).thenAnswer(inv -> {
            Farm f = inv.getArgument(0);
            f.setId(99L);
            return f;
        });

        Farm req = Farm.builder()
                .code("nt-new-01")
                .name("Vườn Hữu Cơ Mới")
                .ownerId("farmer_hung")
                .address("Đà Lạt, Lâm Đồng")
                .areaHectares(3.0)
                .build();

        ResponseEntity<ApiResponse<Farm>> resp = buildController().createFarm(req);

        assertEquals(HttpStatus.OK, resp.getStatusCode());
        assertNotNull(resp.getBody());
        assertEquals("NOT_SUBMITTED", resp.getBody().data().getVerificationStatus());
    }

    @Test
    void attachLandDocsTransitionsFarmToPendingAndAdminApproves() {
        Farm stored = Farm.builder()
                .id(10L)
                .code("NT-DL-99")
                .name("Vườn Dâu Mới")
                .owner("Nguyễn Văn Hùng")
                .ownerId("farmer_hung")
                .address("Đà Lạt")
                .areaHectares(2.5)
                .verificationStatus("NOT_SUBMITTED")
                .build();

        when(farmRepository.findByCodeIgnoreCase("NT-DL-99")).thenReturn(Optional.of(stored));
        when(ownershipResolver.canModifyOwnedResource("farmer_hung")).thenReturn(true);
        when(farmRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        FarmerController controller = buildController();

        ResponseEntity<ApiResponse<Farm>> docResp = controller.resubmitFarmVerification(
                "NT-DL-99",
                Map.of(
                        "verificationDocType", "Giấy chứng nhận QSDĐ (Sổ đỏ)",
                        "verificationDocUrl", "/api/v1/farmer/uploads/so-do-test",
                        "verificationNote", "Sổ đỏ chính chủ thửa 12"
                )
        );
        assertEquals(HttpStatus.OK, docResp.getStatusCode());
        assertEquals("PENDING", stored.getVerificationStatus());

        var farmerAuth = new UsernamePasswordAuthenticationToken(
                "farmer@agritrace.vn",
                "n/a",
                List.of(new SimpleGrantedAuthority("ROLE_FARMER"))
        );
        when(ownershipResolver.currentAuthentication()).thenReturn(farmerAuth);

        ResponseEntity<ApiResponse<Farm>> forbiddenResp = controller.decideFarmVerification(
                "NT-DL-99",
                Map.of("action", "approve", "reason", "Self approve")
        );
        assertEquals(HttpStatus.FORBIDDEN, forbiddenResp.getStatusCode());

        var adminAuth = new UsernamePasswordAuthenticationToken(
                "admin@sportvenue.com",
                "n/a",
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))
        );
        when(ownershipResolver.currentAuthentication()).thenReturn(adminAuth);

        ResponseEntity<ApiResponse<Farm>> approveResp = controller.decideFarmVerification(
                "NT-DL-99",
                Map.of("action", "approve", "reason", "Giấy tờ đất canh tác hợp lệ")
        );
        assertEquals(HttpStatus.OK, approveResp.getStatusCode());
        assertEquals("APPROVED", stored.getVerificationStatus());
        assertEquals("Giấy tờ đất canh tác hợp lệ", stored.getVerificationDecisionReason());
    }

    @Test
    void rejectsDeleteBatchWhenAlreadyApprovedOrLinkedToWarehouseOrShipment() {
        HarvestLotRepository lots = mock(HarvestLotRepository.class);
        StockBalanceRepository balances = mock(StockBalanceRepository.class);
        StockMovementRepository movements = mock(StockMovementRepository.class);
        ShipmentRepository shipments = mock(ShipmentRepository.class);
        FarmerController controller = new FarmerController(
                lots, null, null, null, null, null, null, null, null, null, farmRepository, null, ownershipResolver);
        ReflectionTestUtils.setField(controller, "stockBalanceRepository", balances);
        ReflectionTestUtils.setField(controller, "stockMovementRepository", movements);
        ReflectionTestUtils.setField(controller, "shipmentRepository", shipments);

        HarvestLot approvedLot = HarvestLot.builder()
                .id(501L).code("LOT-APP-501").ownerId("farmer_hung").status("Đã duyệt xuất kho").build();
        when(lots.findByCodeIgnoreCase("LOT-APP-501")).thenReturn(Optional.of(approvedLot));
        when(ownershipResolver.canModifyOwnedResource("farmer_hung")).thenReturn(true);

        var res1 = controller.deleteBatch("LOT-APP-501");
        assertEquals(HttpStatus.CONFLICT, res1.getStatusCode());
        verify(lots, never()).deleteByCodeIgnoreCase("LOT-APP-501");

        HarvestLot pendingButShipped = HarvestLot.builder()
                .id(502L).code("LOT-SHIP-502").ownerId("farmer_hung").status("Chờ duyệt xuất kho").transportStatus("Chưa vận chuyển").build();
        when(lots.findByCodeIgnoreCase("LOT-SHIP-502")).thenReturn(Optional.of(pendingButShipped));
        when(balances.findByLotIdInOrderByExpiryDateAscReceivedAtAsc(List.of("502"))).thenReturn(List.of());
        when(movements.existsByLotId("502")).thenReturn(false);
        when(shipments.existsByLotCodeIgnoreCaseAndStatusNot("LOT-SHIP-502", "CANCELLED")).thenReturn(true);

        var res2 = controller.deleteBatch("LOT-SHIP-502");
        assertEquals(HttpStatus.CONFLICT, res2.getStatusCode());
        verify(lots, never()).deleteByCodeIgnoreCase("LOT-SHIP-502");
    }

    @Test
    void syncsTargetWarehouseIdOnStatusUpdateAndAutoLinksProductIdOnCreateBatch() {
        HarvestLotRepository lots = mock(HarvestLotRepository.class);
        ProductRepository products = mock(ProductRepository.class);
        TraceabilityRecordRepository traces = mock(TraceabilityRecordRepository.class);
        FarmerBatchEventStream stream = mock(FarmerBatchEventStream.class);
        WarehouseRepository whRepo = mock(WarehouseRepository.class);
        FarmerController controller = new FarmerController(
                lots, products, traces, new ObjectMapper(), null, null, null, null, null, stream,
                farmRepository, null, ownershipResolver);
        ReflectionTestUtils.setField(controller, "warehouseRepository", whRepo);

        UUID whOld = UUID.randomUUID();
        UUID whNew = UUID.randomUUID();
        Warehouse newWh = Warehouse.builder().id(whNew).name("Kho Sóng Thần HCM").active(true).build();
        when(whRepo.findById(whNew)).thenReturn(Optional.of(newWh));

        HarvestLot existing = HarvestLot.builder()
                .id(601L).code("LOT-WH-601").product("Xà Lách").ownerId("farmer_hung")
                .status("Chờ duyệt xuất kho").transportStatus("Chưa vận chuyển")
                .targetWarehouseId(whOld).transportDestination("Kho Đà Lạt").build();
        when(lots.findByCodeIgnoreCase("LOT-WH-601")).thenReturn(Optional.of(existing));
        when(ownershipResolver.canModifyOwnedResource("farmer_hung")).thenReturn(true);
        when(lots.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(traces.findByBatchCodeIgnoreCase("LOT-WH-601")).thenReturn(Optional.empty());

        var updateReq = new FarmerController.BatchStatusUpdateRequest();
        updateReq.setTargetWarehouseId(whNew);
        var updateResp = controller.updateBatchStatus("LOT-WH-601", updateReq);
        assertEquals(HttpStatus.OK, updateResp.getStatusCode());
        assertEquals(whNew, existing.getTargetWarehouseId());
        assertEquals("Kho Sóng Thần HCM", existing.getTransportDestination());

        // Auto-resolve productId when Farmer creates batch without productId
        Product catalogProd = Product.builder()
                .id("PROD-XL-01").name("Xà Lách Thủy Canh").ownerId("farmer_hung").farmCode("NT-DL-01").active(true).build();
        when(lots.existsByCodeIgnoreCase("LOT-NEW-602")).thenReturn(false);
        when(ownershipResolver.resolveEffectiveOwnerId(any(), any())).thenReturn("farmer_hung");
        when(products.findByOwnerIdIgnoreCaseAndActiveTrue("farmer_hung")).thenReturn(List.of(catalogProd));
        when(traces.findByBatchCodeIgnoreCase("LOT-NEW-602")).thenReturn(Optional.empty());

        HarvestLot batchReq = HarvestLot.builder()
                .code("LOT-NEW-602").product("Xà Lách Thủy Canh").qty("50").unit("kg")
                .harvestDate("14/12/2026").expiryDate("24/12/2026").farmCode("NT-DL-01").build();
        var createResp = controller.createBatch(batchReq);
        assertEquals(HttpStatus.OK, createResp.getStatusCode());
        assertEquals("PROD-XL-01", createResp.getBody().data().getProductId());
    }
}
