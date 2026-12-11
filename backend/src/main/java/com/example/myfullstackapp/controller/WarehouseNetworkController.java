package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseNetworkDto.*;
import com.example.myfullstackapp.service.WarehouseNetworkService;

import lombok.RequiredArgsConstructor;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/warehouses/network")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseNetworkController {
    private final WarehouseNetworkService networkService;

    @GetMapping("/overview")
    public ApiResponse<NetworkOverviewResponse> overview(
            @RequestParam(required = false) String region) {
        return ApiResponse.ok("Warehouse network overview retrieved", networkService.overview(region));
    }

    @GetMapping("/inventory")
    public ApiResponse<List<NetworkStockItem>> searchInventory(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String region,
            @RequestParam(required = false) UUID warehouseId,
            @RequestParam(required = false) String zoneType) {
        return ApiResponse.ok(
                "Cross-warehouse inventory retrieved",
                networkService.searchNetworkInventory(q, region, warehouseId, zoneType));
    }

    @GetMapping("/managers")
    public ApiResponse<List<ManagerOption>> managers() {
        return ApiResponse.ok(
                "Eligible warehouse managers retrieved", networkService.listEligibleManagers());
    }
}
