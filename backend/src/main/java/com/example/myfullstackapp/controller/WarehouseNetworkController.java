package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseNetworkDto.*;
import com.example.myfullstackapp.service.WarehouseAccessService;
import com.example.myfullstackapp.service.WarehouseNetworkService;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/warehouses/network")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseNetworkController {
    private final WarehouseNetworkService networkService;

    @Autowired(required = false)
    private WarehouseAccessService accessService;

    @GetMapping("/overview")
    public ApiResponse<NetworkOverviewResponse> overview(
            @RequestParam(required = false) String region, Authentication auth) {
        Set<UUID> allowed =
                accessService != null && auth != null
                        ? accessService.scopedWarehouseIds(auth).orElse(null)
                        : null;
        return ApiResponse.ok(
                "Warehouse network overview retrieved", networkService.overview(region, allowed));
    }

    @GetMapping("/inventory")
    public ApiResponse<List<NetworkStockItem>> searchInventory(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String region,
            @RequestParam(required = false) UUID warehouseId,
            @RequestParam(required = false) String zoneType,
            Authentication auth) {
        Set<UUID> allowed =
                accessService != null && auth != null
                        ? accessService.scopedWarehouseIds(auth).orElse(null)
                        : null;
        return ApiResponse.ok(
                "Cross-warehouse inventory retrieved",
                networkService.searchNetworkInventory(q, region, warehouseId, zoneType, allowed));
    }

    @GetMapping("/managers")
    public ApiResponse<List<ManagerOption>> managers(Authentication auth) {
        if (accessService != null) {
            accessService.assertCanManageAnyWarehouse(auth);
        }
        return ApiResponse.ok(
                "Eligible warehouse managers retrieved", networkService.listEligibleManagers());
    }
}
