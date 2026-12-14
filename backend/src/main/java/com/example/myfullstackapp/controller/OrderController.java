package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.dto.order.CancelOrderRequest;
import com.example.myfullstackapp.dto.order.CreateOrderRequest;
import com.example.myfullstackapp.dto.order.UpdateOrderStatusRequest;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/v1/orders")
@RequiredArgsConstructor
@Slf4j
public class OrderController {

    private final OrderRepository orderRepository;
    private final ProductRepository productRepository;
    private final com.example.myfullstackapp.service.LoyaltyService loyaltyService;

    private final com.example.myfullstackapp.service.StockReservationService stockReservations;
    private final com.example.myfullstackapp.service.FarmerWarehouseInventoryService warehouseInventoryService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.WarehouseOrderQuery warehouseOrderQuery;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.service.OrderDeliverySyncService deliverySyncService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.service.OrderCancellationService orderCancellationService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.example.myfullstackapp.repository.VoucherRepository voucherRepository;

    private com.example.myfullstackapp.service.OrderCancellationService cancellationService() {
        if (orderCancellationService == null) {
            orderCancellationService = new com.example.myfullstackapp.service.OrderCancellationService(
                    orderRepository, productRepository, loyaltyService, stockReservations, warehouseInventoryService);
        }
        return orderCancellationService;
    }

    private static final Set<String> NON_CANCELLABLE_STATUSES = Set.of("SHIPPING", "PARTIAL", "DELIVERED", "CANCELLED", "REFUNDED");


    @GetMapping
    public ResponseEntity<List<Order>> getOrders(
            @RequestParam(required = false) String email,
            Authentication authentication
    ) {
        boolean loggedIn = isLoggedIn(authentication);
        if (!loggedIn) {
            return ResponseEntity.ok(List.of());
        }
        boolean manager = canManageDistribution(authentication);
        if (manager && (email == null || email.isBlank())) {
            List<Order> all = orderRepository.findAllByOrderByCreatedAtDesc();
            enrichOrderItemLots(all);
            return ResponseEntity.ok(all);
        }
        // Regular users can only read their own orders; managers may filter by ?email=
        String targetEmail = (manager && email != null && !email.isBlank())
                ? email.trim()
                : authentication.getName();
        List<Order> list = orderRepository.findByUserEmailOrderByCreatedAtDesc(targetEmail);
        enrichOrderItemLots(list);
        return ResponseEntity.ok(list);
    }

    private static boolean canManageDistribution(Authentication authentication) {
        return authentication != null && authentication.getAuthorities().stream().anyMatch(authority ->
                "ROLE_DISTRIBUTOR".equals(authority.getAuthority()) || "ROLE_ADMIN".equals(authority.getAuthority())
        );
    }

    /**
     * Tra cứu đơn theo mã. Được phép khi: là ADMIN/DISTRIBUTOR, là chủ đơn (đã đăng nhập),
     * hoặc khách cung cấp đúng số điện thoại người nhận. Sai điều kiện trả 404 để không lộ đơn tồn tại.
     */
    @GetMapping("/{orderCode}")
    public ResponseEntity<Order> getOrderByCode(
            @PathVariable String orderCode,
            @RequestParam(required = false) String phone,
            Authentication authentication
    ) {
        return orderRepository.findByOrderCode(orderCode.trim().toUpperCase())
                .filter(order -> canViewOrder(order, phone, authentication))
                .map(order -> {
                    enrichOrderItemLots(List.of(order));
                    return ResponseEntity.ok(order);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    static boolean canViewOrder(Order order, String phone, Authentication authentication) {
        if (isLoggedIn(authentication)) {
            if (canManageDistribution(authentication)) return true;
            if (order.getUserEmail() != null && order.getUserEmail().equalsIgnoreCase(authentication.getName())) return true;
        }
        String given = normalizePhone(phone);
        String actual = normalizePhone(order.getReceiverPhone());
        return given.length() >= 9 && given.equals(actual);
    }

    private static String normalizePhone(String phone) {
        if (phone == null) return "";
        String digits = phone.replaceAll("[^0-9]", "");
        if (digits.startsWith("84") && digits.length() > 10) digits = "0" + digits.substring(2);
        return digits;
    }

    private static boolean isLoggedIn(Authentication authentication) {
        return authentication != null && authentication.isAuthenticated()
                && !(authentication instanceof org.springframework.security.authentication.AnonymousAuthenticationToken);
    }

    private static final String ORDER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();

    private String generateOrderCode() {
        for (int attempt = 0; attempt < 10; attempt++) {
            StringBuilder sb = new StringBuilder("AGRI-");
            for (int i = 0; i < 8; i++) sb.append(ORDER_CODE_ALPHABET.charAt(RANDOM.nextInt(ORDER_CODE_ALPHABET.length())));
            String code = sb.toString();
            if (orderRepository.findByOrderCode(code).isEmpty()) return code;
        }
        throw new IllegalStateException("Không thể sinh mã đơn hàng, vui lòng thử lại");
    }

    @PostMapping
    @Transactional
    public ResponseEntity<Order> createOrder(
            @Valid @RequestBody CreateOrderRequest req,
            Authentication authentication
    ) {
        boolean loggedIn = isLoggedIn(authentication);
        boolean isAdmin = canManageDistribution(authentication);
        String email = (loggedIn && !isAdmin)
                ? authentication.getName()
                : ((req.getUserEmail() != null && !req.getUserEmail().isBlank())
                        ? req.getUserEmail().trim()
                        : (loggedIn ? authentication.getName() : "customer@gmail.com"));
        if (email == null || email.isBlank()) {
            email = "customer@gmail.com";
        }

        String orderCode = generateOrderCode();

        String paymentMethod = req.getPaymentMethod() != null ? req.getPaymentMethod().trim().toUpperCase(java.util.Locale.ROOT) : "COD";
        if (!Set.of("COD", "PAYOS").contains(paymentMethod))
            throw new IllegalArgumentException("Phương thức thanh toán chưa được hỗ trợ.");
        // Order lifecycle initial status based on payment method
        String initialStatus = "CONFIRMED";
        if ("PAYOS".equals(paymentMethod)) {
            initialStatus = "PENDING_PAYMENT";
        }

        // Subtotal calculation: prioritize accurate subtotal from request
        long subtotal = req.getSubtotal() != null ? req.getSubtotal() : 0L;
        if (subtotal <= 0L && req.getItems() != null) {
            for (var itemDto : req.getItems()) {
                long itemPrice = itemDto.getPrice() != null ? itemDto.getPrice() : 0L;
                subtotal += itemPrice;
            }
        }

        // Enforce 1-use per account + Shopee voucher rules for all vouchers
        if (req.getVoucherUsed() != null && !req.getVoucherUsed().isBlank() && email != null) {
            String rawVoucher = req.getVoucherUsed().trim().toUpperCase();
            String[] parts = rawVoucher.split("[+,;]");
            long priorOrderCount = orderRepository.countByUserEmailIgnoreCaseAndStatusNot(email, "CANCELLED");
            java.util.List<String> itemCerts = req.getItems() != null
                    ? req.getItems().stream()
                            .map(com.example.myfullstackapp.dto.order.CreateOrderRequest.OrderItemDto::getCert)
                            .filter(c -> c != null && !c.isBlank())
                            .toList()
                    : java.util.List.of();
            java.util.Set<String> usedCodes = new java.util.HashSet<>(
                    com.example.myfullstackapp.service.VoucherRuleHelper.extractDistinctUsedCodes(
                            orderRepository.findUsedVoucherStringsByUser(email.trim())));
            for (String part : parts) {
                String token = part.trim();
                int parenIdx = token.indexOf('(');
                if (parenIdx > 0) {
                    token = token.substring(0, parenIdx).trim();
                }
                if (token.length() < 3) continue;
                if (usedCodes.contains(token)) {
                    throw new IllegalArgumentException("Mỗi tài khoản chỉ được sử dụng mã giảm giá [" + token + "] 1 lần duy nhất. Bạn đã áp dụng mã này ở đơn hàng trước đó.");
                }
                if (voucherRepository != null) {
                    var voucherOpt = voucherRepository.findByCodeIgnoreCase(token);
                    if (voucherOpt.isPresent()) {
                        var v = voucherOpt.get();
                        if (!Boolean.TRUE.equals(v.getActive())) {
                            throw new IllegalArgumentException("Mã ưu đãi [" + token + "] hiện đang tạm dừng.");
                        }
                        if (com.example.myfullstackapp.service.VoucherRuleHelper.isExpired(v.getExp(), java.time.LocalDate.now())) {
                            throw new IllegalArgumentException("Mã ưu đãi [" + token + "] đã hết hạn sử dụng.");
                        }
                        if (v.getOwnerEmail() != null && !v.getOwnerEmail().isBlank()
                                && !v.getOwnerEmail().equalsIgnoreCase(email.trim())) {
                            throw new IllegalArgumentException("Mã ưu đãi [" + token + "] chỉ dành riêng cho tài khoản đã đổi điểm.");
                        }
                        String reqTier = com.example.myfullstackapp.service.LoyaltyService.normalizeTier(v.getMinTier());
                        if (com.example.myfullstackapp.service.LoyaltyService.tierRank(reqTier) > 1 && loyaltyService != null) {
                            var membership = loyaltyService.getOrCreateMembership(email);
                            String userTier = membership != null
                                    ? com.example.myfullstackapp.service.LoyaltyService.normalizeTier(membership.getTier())
                                    : "BRONZE";
                            if (!com.example.myfullstackapp.service.LoyaltyService.meetsTier(userTier, reqTier)) {
                                throw new IllegalArgumentException("Mã [" + token + "] yêu cầu từ "
                                        + com.example.myfullstackapp.service.LoyaltyService.tierLabel(reqTier) + " trở lên.");
                            }
                        }
                        if (Boolean.TRUE.equals(v.getFirstOrderOnly()) && priorOrderCount > 0) {
                            throw new IllegalArgumentException("Mã [" + token + "] chỉ áp dụng cho đơn hàng đầu tiên.");
                        }
                        if (v.getApplicableCert() != null && !v.getApplicableCert().isBlank() && !itemCerts.isEmpty()
                                && !com.example.myfullstackapp.service.VoucherRuleHelper.matchesCert(v.getApplicableCert(), itemCerts)) {
                            throw new IllegalArgumentException("Mã [" + token + "] chỉ áp dụng cho nông sản đạt chứng nhận " + v.getApplicableCert() + ".");
                        }
                        long minOrder = com.example.myfullstackapp.service.VoucherRuleHelper.parseAmountVnd(v.getMinOrder());
                        if (subtotal > 0 && subtotal < minOrder) {
                            throw new IllegalArgumentException(String.format("Đơn hàng tối thiểu từ %,d đ để áp dụng mã [%s].", minOrder, token));
                        }
                    }
                }
            }
        }

        long shippingFee = req.getShippingFee() != null ? req.getShippingFee() : 0L;
        long discount = req.getDiscount() != null ? req.getDiscount() : 0L;
        long total = (req.getTotal() != null && req.getTotal() > 0L)
                ? req.getTotal()
                : Math.max(0L, subtotal + shippingFee - discount);
        int points = subtotal > 0L
                ? com.example.myfullstackapp.service.LoyaltyService.computeBasePointsFromOrder(subtotal, 0L)
                : com.example.myfullstackapp.service.LoyaltyService.computeBasePointsFromOrder(total, shippingFee);

        Order order = Order.builder()
                .orderCode(orderCode)
                .userEmail(email)
                .receiverName(req.getReceiverName())
                .receiverPhone(req.getReceiverPhone())
                .receiverAddress(req.getReceiverAddress())
                .deliverySlot(req.getDeliverySlot() != null ? req.getDeliverySlot() : "Bất kỳ lúc nào")
                .deliveryNote(req.getDeliveryNote())
                .driverName(null)
                .driverPhone(null)
                .status(initialStatus)
                .paymentMethod(paymentMethod)
                .voucherUsed(req.getVoucherUsed())
                .subtotal(subtotal)
                .shippingFee(shippingFee)
                .discount(discount)
                .total(total)
                .pointsAwarded(points)
                .lotCode(req.getLotCode())
                .createdAt(LocalDateTime.now())
                .items(new ArrayList<>())
                .build();

        if (req.getItems() != null) {
            for (var itemDto : req.getItems()) {
                Product product = null;
                if (itemDto.getProductId() != null && !itemDto.getProductId().isBlank()) {
                    product = productRepository.findById(itemDto.getProductId().trim())
                            .filter(p -> Boolean.TRUE.equals(p.getActive()))
                            .orElseThrow(() -> new ConflictException("Mặt hàng đã ngừng bán hoặc không còn trong danh mục."));
                } else if (productRepository.countByName(itemDto.getName()) > 1 || itemDto.getName().startsWith("SKU:")) {
                    throw new ConflictException("Đơn hàng phải gửi mã mặt hàng khi tên có thể trùng.");
                }
                OrderItem item = OrderItem.builder()
                        .order(order)
                        .name(product == null ? itemDto.getName() : product.getName())
                        .productId(product == null ? null : product.getId())
                        .orderedUnit(product == null ? null : product.getUnit())
                        .legacyStockName(product != null && !product.getName().startsWith("SKU:")
                                && productRepository.countByName(product.getName()) == 1 ? product.getName() : null)
                        .origin(itemDto.getOrigin() != null ? itemDto.getOrigin() : "Đà Lạt, Lâm Đồng")
                        .cert(itemDto.getCert() != null ? itemDto.getCert() : "VietGAP")
                        .qty(itemDto.getQty() != null ? itemDto.getQty() : "1")
                        .price(itemDto.getPrice() != null ? itemDto.getPrice() : 0L)
                        .image(itemDto.getImage())
                        .build();
                order.getItems().add(item);

            }
        }

        Order saved = orderRepository.saveAndFlush(order);
        stockReservations.reserveNewOrder(saved).ifPresent(saved::setLotCode);
        enrichOrderItemLots(List.of(saved));
        saved = orderRepository.saveAndFlush(saved);
        Set<String> reservedKeys = stockReservations.reservedProductKeys(saved.getId());
        boolean hasWarehouseReservation = !reservedKeys.isEmpty() || stockReservations.hasAnyReservation(saved.getId());
        saved.getItems().stream()
                .filter(item -> isFarmOnlyOrderItem(item, reservedKeys, hasWarehouseReservation))
                .sorted(java.util.Comparator.comparing(OrderItem::getName))
                .forEach(item -> deductProductStock(item.getProductId(), item.getName(), item.getQty()));

        // Points are only awarded immediately if the order is already PAID;
        // For PENDING_PAYMENT (VietQR) points are awarded upon payment confirmation;
        // For COD points are awarded upon successful delivery & payment confirmation.
        if ("PAID".equalsIgnoreCase(saved.getStatus())) {
            int basePts = com.example.myfullstackapp.service.LoyaltyService.resolveOrderBasePoints(saved);
            if (basePts > 0) {
                loyaltyService.awardOrderPoints(
                        email,
                        saved.getTotal() != null ? saved.getTotal() : 0L,
                        saved.getOrderCode(),
                        basePts
                );
            }
        }

        return ResponseEntity.ok(saved);
    }

    @PatchMapping("/{orderCode}/cancel")
    @Transactional
    public ApiResponse<Order> cancelOrder(
            @PathVariable String orderCode,
            @RequestBody(required = false) CancelOrderRequest request,
            Authentication authentication
    ) {
        Order order = orderRepository.findByOrderCodeForUpdate(orderCode.trim().toUpperCase())
                .filter(candidate -> canViewOrder(candidate, request == null ? null : request.getPhone(), authentication))
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + orderCode));

        String currentStatus = order.getStatus() != null ? order.getStatus().trim().toUpperCase() : "CONFIRMED";
        if ("CANCELLED".equals(currentStatus)) {
            return ApiResponse.ok("Đơn hàng đã ở trạng thái hủy.", order);
        }
        if (NON_CANCELLABLE_STATUSES.contains(currentStatus)) {
            throw new IllegalArgumentException("Không thể hủy đơn hàng khi đơn đã chuyển sang trạng thái " + currentStatus);
        }
        if (stockReservations.hasDispatchedStock(order.getId())) {
            throw new com.example.myfullstackapp.exception.ConflictException(
                    "Đơn hàng đã được kho xuất hàng, không thể tự hủy. Vui lòng liên hệ hỗ trợ.");
        }

        applyCancellation(order, request != null && request.getReason() != null ? request.getReason() : "Khách hàng yêu cầu hủy đơn");
        Order saved = orderRepository.save(order);
        return ApiResponse.ok("Hủy đơn hàng thành công!", saved);
    }

    /** Hủy đơn: đặt trạng thái, hoàn tồn kho và thu hồi điểm đã tích (nếu đã cộng). Dùng chung cho /cancel và /status. */
    private void applyCancellation(Order order, String reason) {
        cancellationService().applyCancellation(order, reason);
    }

    @PatchMapping("/{orderCode}/status")
    @PreAuthorize("hasAnyRole('ADMIN', 'DISTRIBUTOR', 'WAREHOUSE', 'WAREHOUSE_STAFF', 'FARMER', 'CUSTOMER')")
    @Transactional
    public ApiResponse<Order> updateStatus(
            @PathVariable String orderCode,
            @Valid @RequestBody UpdateOrderStatusRequest request,
            Authentication authentication
    ) {
        Order order = orderRepository.findByOrderCodeForUpdate(orderCode.trim().toUpperCase())
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + orderCode));

        String currentStatus = order.getStatus() != null ? order.getStatus().toUpperCase() : "CONFIRMED";
        String newStatus = request.getStatus().trim().toUpperCase();

        boolean isStaff = authentication != null && authentication.getAuthorities().stream()
                .map(a -> a.getAuthority())
                .anyMatch(role -> Set.of(
                        "ROLE_ADMIN", "ROLE_DISTRIBUTOR", "ROLE_WAREHOUSE", "ROLE_WAREHOUSE_STAFF", "ROLE_FARMER"
                ).contains(role));
        if (!isStaff) {
            String callerEmail = authentication != null ? authentication.getName() : null;
            boolean isOwner = callerEmail != null && order.getUserEmail() != null
                    && callerEmail.equalsIgnoreCase(order.getUserEmail().trim());
            if (!isOwner || !"SHIPPING".equals(currentStatus) || !"DELIVERED".equals(newStatus)) {
                throw new AccessDeniedException("Chỉ cho phép khách hàng xác nhận đã nhận đơn hàng đang giao của chính mình");
            }
            if ("COD".equalsIgnoreCase(order.getPaymentMethod())) {
                throw new AccessDeniedException("Đơn thanh toán tiền mặt (COD) cần Tài xế giao hàng hoặc Quản trị viên xác nhận đã thu tiền.");
            }
        }
        if (!OrderStatusRules.KNOWN_STATUSES.contains(newStatus)) {
            throw new IllegalArgumentException("Trạng thái không hợp lệ: " + newStatus);
        }
        if (newStatus.equals(currentStatus)) {
            return ApiResponse.ok("Trạng thái đơn hàng không thay đổi", order);
        }
        if (!OrderStatusRules.canTransition(currentStatus, newStatus)) {
            throw new IllegalArgumentException("Không thể chuyển đơn #" + orderCode + " từ " + currentStatus + " sang " + newStatus);
        }
        if ("SHIPPING".equals(newStatus))
            throw new com.example.myfullstackapp.exception.ConflictException("Cập nhật xuất phát từ chuyến đã được Kho bàn giao.");
        if (com.example.myfullstackapp.service.PayOSService.isPayos(order)
                && Set.of("PAID", "CONFIRMED", "SHIPPING", "DELIVERED").contains(newStatus)
                && !com.example.myfullstackapp.service.PayOSService.isVerifiedPayos(order))
            throw new com.example.myfullstackapp.exception.ConflictException("Đơn đang chờ payOS xác nhận thanh toán.");

        if ("CANCELLED".equals(newStatus)) {
            applyCancellation(order, "Quản trị viên hủy đơn");
        } else {
            order.setStatus(newStatus);
        }
        if ("REFUNDED".equals(newStatus)) {
            stockReservations.releaseForClosedOrder(order.getId());
            // Hoàn tiền: thu hồi điểm đã tích. Không hoàn kho vì hàng có thể đã giao tới khách.
            loyaltyService.revokeOrderPoints(order.getUserEmail(), order.getOrderCode(),
                    order.getTotal() != null ? order.getTotal() : 0L);
        }
        if (("PAID".equals(newStatus) || "DELIVERED".equals(newStatus)
                || ("PENDING_PAYMENT".equals(currentStatus) && "CONFIRMED".equals(newStatus)))
                && order.getPaidAt() == null) {
            order.setPaidAt(LocalDateTime.now());
            if ("PENDING_ADMIN_APPROVAL".equals(order.getPaymentRef()) || order.getPaymentRef() == null) {
                order.setPaymentRef("COD".equalsIgnoreCase(order.getPaymentMethod())
                        ? "COD-PAID-" + order.getOrderCode()
                        : "ADMIN_VERIFIED_VIETQR");
            }
        }
        if ("PAID".equals(newStatus)
                || ("PENDING_PAYMENT".equals(currentStatus) && "CONFIRMED".equals(newStatus))) {
            stockReservations.extendExpiryOnPayment(order.getId());
        }
        Order saved = orderRepository.save(order);
        if ("DELIVERED".equals(newStatus) && deliverySyncService != null) {
            try {
                deliverySyncService.syncCustomerDelivered(saved);
            } catch (Exception e) {
                log.warn("Non-fatal error syncing DELIVERED state for order #{}: {}", saved.getOrderCode(), e.getMessage());
            }
        }
        if ("PAID".equals(newStatus) || "DELIVERED".equals(newStatus)
                || ("PENDING_PAYMENT".equals(currentStatus) && "CONFIRMED".equals(newStatus))) {
            int basePts = com.example.myfullstackapp.service.LoyaltyService.resolveOrderBasePoints(saved);
            if (basePts > 0) {
                loyaltyService.awardOrderPoints(
                        saved.getUserEmail(),
                        saved.getTotal() != null ? saved.getTotal() : 0L,
                        saved.getOrderCode(),
                        basePts
                );
            }
        }
        return ApiResponse.ok("Cập nhật trạng thái đơn hàng thành công", saved);
    }

    @PostMapping("/{orderCode}/report-transfer")
    @Transactional
    public ApiResponse<Order> reportTransfer(
            @PathVariable String orderCode,
            @RequestParam(required = false) String note
    ) {
        Order order = orderRepository.findByOrderCode(orderCode.trim().toUpperCase())
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + orderCode));

        if (!"PENDING_PAYMENT".equalsIgnoreCase(order.getStatus())) {
            throw new IllegalArgumentException("Đơn hàng #" + orderCode + " không ở trạng thái chờ thanh toán");
        }

        order.setPaymentRef("PENDING_ADMIN_APPROVAL");
        stockReservations.extendExpiryOnPayment(order.getId());
        if (note != null && !note.isBlank()) {
            order.setDeliveryNote((order.getDeliveryNote() != null ? order.getDeliveryNote() + " | " : "") + "Khách báo CK: " + note.trim());
        }
        Order saved = orderRepository.save(order);
        log.info("Khách hàng đã báo chuyển khoản cho đơn #{}, đang chờ Quản trị viên đối soát", orderCode);
        return ApiResponse.ok("Đã ghi nhận thông báo chuyển khoản. Quản trị viên/Kế toán đang đối soát sao kê để duyệt đơn.", saved);
    }

    @PostMapping("/{orderCode}/reject-transfer")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ApiResponse<Order> rejectTransfer(
            @PathVariable String orderCode,
            @RequestParam(required = false) String reason
    ) {
        Order order = orderRepository.findByOrderCode(orderCode.trim().toUpperCase())
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy đơn hàng #" + orderCode));

        order.setPaymentRef("REJECTED_TRANSFER");
        if (reason != null && !reason.isBlank()) {
            order.setDeliveryNote((order.getDeliveryNote() != null ? order.getDeliveryNote() + " | " : "") + "Từ chối CK: " + reason.trim());
        }
        Order saved = orderRepository.save(order);
        log.info("Quản trị viên từ chối xác nhận chuyển khoản đơn #{}. Lý do: {}", orderCode, reason);
        return ApiResponse.ok("Đã từ chối xác nhận chuyển khoản cho đơn hàng #" + orderCode, saved);
    }

    private void deductProductStock(String productId, String productName, String qtyStr) {
        if (productId == null && productName == null) return;
        int qty = com.example.myfullstackapp.service.OrderCancellationService.parseQuantity(qtyStr);
        if (productId != null && !productId.isBlank()) {
            Product p = productRepository.findById(productId.trim()).orElse(null);
            if (p != null && p.getStockLeft() != null) {
                if (p.getStockLeft() < qty) {
                    throw new ConflictException("Sản phẩm " + p.getName() + " không đủ số lượng khả dụng tại vườn (còn " + p.getStockLeft() + ").");
                }
                p.setStockLeft(Math.max(0, p.getStockLeft() - qty));
                productRepository.save(p);
                return;
            }
        }
        if (productName == null) return;
        try {
            List<Product> products = productRepository.findAll();
            for (Product p : products) {
                if (productName.equalsIgnoreCase(p.getName()) && p.getStockLeft() != null) {
                    p.setStockLeft(Math.max(0, p.getStockLeft() - qty));
                    productRepository.save(p);
                    break;
                }
            }
        } catch (Exception e) {
            log.warn("Could not deduct stock for {}: {}", productName, e.getMessage());
        }
    }

    private boolean isFarmOnlyOrderItem(OrderItem item, Set<String> reservedKeys, boolean hasWarehouseReservation) {
        if (item == null) return false;
        if (item.getProductId() == null || item.getProductId().isBlank()) return true;
        if (!hasWarehouseReservation) return true;
        if (reservedKeys == null || reservedKeys.isEmpty()) return false;
        String skuKey = "SKU:" + item.getProductId().trim();
        if (reservedKeys.contains(skuKey)) return false;
        if (item.getLegacyStockName() != null && reservedKeys.contains(item.getLegacyStockName())) return false;
        if (item.getName() != null && reservedKeys.contains(item.getName())) return false;
        return true;
    }

    private void enrichOrderItemLots(List<Order> orders) {
        if (warehouseOrderQuery == null || orders == null || orders.isEmpty()) return;
        List<Long> ids = orders.stream()
                .map(Order::getId)
                .filter(java.util.Objects::nonNull)
                .toList();
        if (ids.isEmpty()) return;
        try {
            var summariesByOrder = warehouseOrderQuery.itemLotSummaries(ids);
            for (Order order : orders) {
                if (order.getId() == null || order.getItems() == null) continue;
                var byProduct = summariesByOrder.get(order.getId());
                if (byProduct == null || byProduct.isEmpty()) continue;
                for (OrderItem item : order.getItems()) {
                    String skuKey = item.getProductId() != null && !item.getProductId().isBlank()
                            ? "SKU:" + item.getProductId()
                            : null;
                    String summary = skuKey != null ? byProduct.get(skuKey) : null;
                    if (summary == null && item.getLegacyStockName() != null) {
                        summary = byProduct.get(item.getLegacyStockName());
                    }
                    if (summary == null && item.getName() != null) {
                        summary = byProduct.get(item.getName());
                    }
                    if (summary != null && !summary.isBlank()) {
                        item.setLotCodes(summary);
                    }
                }
            }
        } catch (Exception e) {
            log.debug("Could not enrich per-item lot summaries: {}", e.getMessage());
        }
    }
}
