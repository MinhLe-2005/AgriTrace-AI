package com.example.myfullstackapp.dto.distributor;

import com.example.myfullstackapp.entity.Order;

import java.util.List;
import java.util.Map;

public record DistributorOrderPageResponse(
        List<Order> content,
        int page,
        int size,
        long totalElements,
        int totalPages,
        Map<String, OrderWarehousePreparation> warehousePreparation
) { }
