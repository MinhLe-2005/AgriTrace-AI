package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.ActiveStatusRequest;
import com.example.myfullstackapp.dto.warehouse.WarehouseZoneDto.*;
import com.example.myfullstackapp.service.WarehouseZoneService;

import jakarta.validation.Valid;

import lombok.RequiredArgsConstructor;

import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/warehouses/{warehouseId}/zones")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseZoneController {
    private final WarehouseZoneService zoneService;

    @GetMapping
    public ApiResponse<List<ZoneResponse>> list(@PathVariable UUID warehouseId) {
        return ApiResponse.ok("Warehouse zones retrieved", zoneService.list(warehouseId));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<ZoneResponse> create(
            @PathVariable UUID warehouseId, @Valid @RequestBody ZoneCreateRequest request) {
        return ApiResponse.ok("Warehouse zone created", zoneService.create(warehouseId, request));
    }

    @PutMapping("/{zoneId}")
    public ApiResponse<ZoneResponse> update(
            @PathVariable UUID warehouseId,
            @PathVariable UUID zoneId,
            @Valid @RequestBody ZoneUpdateRequest request) {
        return ApiResponse.ok(
                "Warehouse zone updated", zoneService.update(warehouseId, zoneId, request));
    }

    @PutMapping("/{zoneId}/status")
    public ApiResponse<ZoneResponse> setActive(
            @PathVariable UUID warehouseId,
            @PathVariable UUID zoneId,
            @Valid @RequestBody ActiveStatusRequest request) {
        return ApiResponse.ok(
                "Warehouse zone status updated",
                zoneService.setActive(warehouseId, zoneId, request.active()));
    }

    @DeleteMapping("/{zoneId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deactivate(@PathVariable UUID warehouseId, @PathVariable UUID zoneId) {
        zoneService.setActive(warehouseId, zoneId, false);
    }
}
