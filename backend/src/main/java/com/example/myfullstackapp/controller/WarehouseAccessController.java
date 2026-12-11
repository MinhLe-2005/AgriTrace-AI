package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseAccessDto.*;
import com.example.myfullstackapp.service.WarehouseAccessService;

import jakarta.validation.Valid;

import lombok.RequiredArgsConstructor;

import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/warehouses")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('WAREHOUSE', 'ADMIN')")
public class WarehouseAccessController {
    private final WarehouseAccessService accessService;

    @GetMapping("/my-access")
    public ApiResponse<MyWarehouseAccessResponse> myAccess(Authentication authentication) {
        return ApiResponse.ok(
                "Warehouse access scope retrieved", accessService.myAccess(authentication));
    }

    @GetMapping("/{warehouseId}/assignments")
    public ApiResponse<List<AssignmentView>> listAssignments(@PathVariable UUID warehouseId) {
        return ApiResponse.ok(
                "Warehouse staff assignments retrieved",
                accessService.listAssignments(warehouseId));
    }

    @PutMapping("/{warehouseId}/assignments")
    public ApiResponse<AssignmentView> upsertAssignment(
            @PathVariable UUID warehouseId,
            @Valid @RequestBody AssignmentRequest request,
            Principal actor) {
        return ApiResponse.ok(
                "Warehouse staff assignment saved",
                accessService.upsertAssignment(warehouseId, request, actor.getName()));
    }

    @DeleteMapping("/{warehouseId}/assignments/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeAssignment(@PathVariable UUID warehouseId, @PathVariable UUID userId) {
        accessService.removeAssignment(warehouseId, userId);
    }
}
