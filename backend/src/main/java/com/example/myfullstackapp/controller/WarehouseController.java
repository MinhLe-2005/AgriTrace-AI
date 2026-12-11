package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.*;
import com.example.myfullstackapp.service.WarehouseAccessService;
import com.example.myfullstackapp.service.WarehouseService;

import jakarta.validation.Valid;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.util.List;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/warehouses")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseController {
    private final WarehouseService warehouseService;

    @Autowired(required = false)
    private WarehouseAccessService accessService;

    public record WarehouseDestination(
            UUID id,
            String code,
            String name,
            String region,
            String province,
            String warehouseType,
            String location) {}

    @GetMapping("/destinations")
    @PreAuthorize("hasAnyRole('FARMER', 'DISTRIBUTOR', 'WAREHOUSE', 'ADMIN')")
    public ApiResponse<List<WarehouseDestination>> destinations() {
        return ApiResponse.ok(
                "Active warehouse destinations",
                warehouseService.getAll().stream()
                        .filter(WarehouseResponse::active)
                        .map(
                                warehouse ->
                                        new WarehouseDestination(
                                                warehouse.id(),
                                                warehouse.code(),
                                                warehouse.name(),
                                                warehouse.region(),
                                                warehouse.province(),
                                                warehouse.warehouseType(),
                                                warehouse.location()))
                        .toList());
    }

    @GetMapping
    public ApiResponse<List<WarehouseResponse>> getAll(Authentication auth) {
        List<WarehouseResponse> list = warehouseService.getAll();
        if (accessService != null && auth != null) {
            Set<UUID> allowed = accessService.scopedWarehouseIds(auth).orElse(null);
            if (allowed != null) {
                list = list.stream().filter(w -> allowed.contains(w.id())).toList();
            }
        }
        return ApiResponse.ok("Warehouses retrieved", list);
    }

    @GetMapping("/{id}")
    public ApiResponse<WarehouseResponse> getById(@PathVariable UUID id) {
        return ApiResponse.ok("Warehouse retrieved", warehouseService.getById(id));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<WarehouseResponse>> create(
            @Valid @RequestBody WarehouseCreateRequest request) {
        WarehouseResponse warehouse = warehouseService.create(request);
        var location =
                ServletUriComponentsBuilder.fromCurrentRequest()
                        .path("/{id}")
                        .buildAndExpand(warehouse.id())
                        .toUri();
        return ResponseEntity.created(location)
                .body(ApiResponse.ok("Warehouse created", warehouse));
    }

    @PutMapping("/{id}")
    public ApiResponse<WarehouseResponse> update(
            @PathVariable UUID id, @Valid @RequestBody WarehouseUpdateRequest request) {
        return ApiResponse.ok("Warehouse updated", warehouseService.update(id, request));
    }

    @PutMapping("/{id}/status")
    public ApiResponse<WarehouseResponse> setActive(
            @PathVariable UUID id, @Valid @RequestBody ActiveStatusRequest request) {
        return ApiResponse.ok(
                "Warehouse status updated", warehouseService.setActive(id, request.active()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deactivate(@PathVariable UUID id) {
        warehouseService.setActive(id, false);
    }

    @GetMapping("/{id}/capacity")
    public ApiResponse<WarehouseCapacityResponse> getCapacity(@PathVariable UUID id) {
        return ApiResponse.ok("Warehouse capacity retrieved", warehouseService.getCapacity(id));
    }
}
