package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.order.OrderJourneyResponse;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.service.OrderJourneyService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orders")
@RequiredArgsConstructor
public class OrderJourneyController {

    private final OrderRepository orderRepository;
    private final OrderJourneyService orderJourneyService;

    @GetMapping("/{orderCode}/journey")
    public ResponseEntity<ApiResponse<OrderJourneyResponse>> getOrderJourney(
            @PathVariable String orderCode,
            @RequestParam(required = false) String phone,
            Authentication authentication
    ) {
        String cleanCode = orderCode.replace("#", "").trim().toUpperCase();
        Order order = orderRepository.findByOrderCode(cleanCode)
                .filter(o -> OrderController.canViewOrder(o, phone, authentication))
                .orElse(null);
        if (order == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(ApiResponse.ok(
                "Lấy hành trình chuỗi cung ứng đơn hàng thành công",
                orderJourneyService.buildJourney(order)
        ));
    }
}
