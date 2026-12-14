package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseOperations.*;
import com.example.myfullstackapp.service.*;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.*;

@RestController
@RequestMapping("/api/v1/warehouses/{warehouseId}")
@RequiredArgsConstructor
@Validated
@PreAuthorize("hasAnyRole('WAREHOUSE','ADMIN')")
public class StockReservationController {
    private final StockReservationService reservations;
    private final WarehouseWeightService weights;

    @Autowired(required = false)
    private WarehouseCustomerOrderSyncService customerOrderSync;

    public record RejectOrderRequest(@NotBlank @Size(max = 300) String reason) {}

    @GetMapping("/eligible-orders/expired-paid")
    public ApiResponse<List<EligibleOrder>> expiredPaidOrders(@PathVariable UUID warehouseId) {
        return ApiResponse.ok("Paid orders awaiting stock", reservations.expiredPaidOrders(warehouseId));
    }

    @GetMapping("/eligible-orders/lookup")
    public ApiResponse<EligibleOrder> lookupOrder(
            @PathVariable UUID warehouseId, @RequestParam @NotBlank @Size(max = 64) String reference) {
        return ApiResponse.ok("Warehouse order retrieved", reservations.lookupOrder(warehouseId, reference));
    }

    @GetMapping("/reservations/{id}")
    public ApiResponse<ReservationView> get(@PathVariable UUID warehouseId, @PathVariable UUID id) {
        return ApiResponse.ok("Reservation retrieved", reservations.getView(warehouseId, id));
    }

    @PostMapping("/fefo")
    public ApiResponse<List<AllocationView>> preview(
            @PathVariable UUID warehouseId, @Valid @RequestBody FefoInput input) {
        return ApiResponse.ok(
                "FEFO allocation suggested", reservations.preview(warehouseId, input));
    }

    @PostMapping("/reservations")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<ReservationView> create(
            @PathVariable UUID warehouseId,
            @Valid @RequestBody ReserveInput input,
            Principal actor) {
        return ApiResponse.ok(
                "Stock reserved", reservations.create(warehouseId, input, actor.getName()));
    }

    @PostMapping("/reservations/prepare-order/{orderId}")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<ReservationView> prepareOrder(
            @PathVariable UUID warehouseId,
            @PathVariable @Min(1) long orderId,
            Principal actor) {
        return ApiResponse.ok(
                "Đã bắt đầu chuẩn bị hàng cho đơn",
                reservations.startPreparingOrder(warehouseId, orderId, actor.getName()));
    }

    @GetMapping("/reservations")
    public ApiResponse<List<ReservationView>> list(
            @PathVariable UUID warehouseId, @RequestParam(defaultValue = "0") @Min(0) int page) {
        return ApiResponse.ok("Reservations retrieved", reservations.list(warehouseId, page));
    }

    @PutMapping("/reservations/{id}/release")
    public ApiResponse<ReservationView> release(
            @PathVariable UUID warehouseId, @PathVariable UUID id) {
        return ApiResponse.ok("Reservation released", reservations.release(warehouseId, id));
    }

    @PutMapping("/reservations/{id}/reconcile")
    public ApiResponse<ReservationView> reconcile(
            @PathVariable UUID warehouseId, @PathVariable UUID id) {
        return ApiResponse.ok("Reservation reallocated", reservations.reconcile(warehouseId, id));
    }

    @PostMapping("/reservations/{id}/reject-order")
    public ApiResponse<WarehouseCustomerOrderSyncService.RejectOrderResult> rejectOrder(
            @PathVariable UUID warehouseId,
            @PathVariable UUID id,
            @Valid @RequestBody RejectOrderRequest request,
            Principal actor) {
        if (customerOrderSync == null) {
            throw new IllegalStateException("Dịch vụ đồng bộ hủy đơn khách hàng chưa sẵn sàng.");
        }
        String actorName = actor != null ? actor.getName() : "warehouse";
        return ApiResponse.ok(
                "Đã từ chối xuất & hủy đơn hàng, thông báo đã gửi về Khách hàng",
                customerOrderSync.rejectOrderFromWarehouse(
                        warehouseId, id, request.reason(), actorName));
    }

    @PostMapping("/orders/{orderId}/reject")
    public ApiResponse<WarehouseCustomerOrderSyncService.RejectOrderResult> rejectOpenOrder(
            @PathVariable UUID warehouseId,
            @PathVariable long orderId,
            @Valid @RequestBody RejectOrderRequest request,
            Principal actor) {
        if (customerOrderSync == null) {
            throw new IllegalStateException("Dịch vụ đồng bộ hủy đơn khách hàng chưa sẵn sàng.");
        }
        String actorName = actor != null ? actor.getName() : "warehouse";
        return ApiResponse.ok(
                "Đã hủy đơn hàng do thiếu hàng và thông báo cho Khách hàng",
                customerOrderSync.rejectOpenOrderFromWarehouse(
                        warehouseId, orderId, request.reason(), actorName));
    }

    @GetMapping("/unit-conversions")
    public ApiResponse<List<UnitConversionView>> conversions(@PathVariable UUID warehouseId) {
        return ApiResponse.ok("Measured unit conversions retrieved", weights.list(warehouseId));
    }

    @PutMapping("/unit-conversions")
    public ApiResponse<UnitConversionView> conversion(
            @PathVariable UUID warehouseId,
            @Valid @RequestBody UnitConversionInput input,
            Principal actor) {
        return ApiResponse.ok(
                "Measured unit conversion saved",
                weights.save(warehouseId, input, actor.getName()));
    }
}
