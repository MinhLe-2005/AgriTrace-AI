package com.example.myfullstackapp.service;

import com.example.myfullstackapp.config.AppProperties;
import com.example.myfullstackapp.dto.payment.PaymentLinkResponse;
import com.example.myfullstackapp.dto.payment.PayOSWebhookRequest;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderStatusRules;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.OrderRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class PayOSService {
    private final AppProperties appProperties;
    private final OrderRepository orderRepository;
    private final LoyaltyService loyaltyService;
    private final ObjectMapper objectMapper;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private StockReservationService stockReservations;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private OrderCancellationService orderCancellationService;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5)).build();

    @Transactional
    public PaymentLinkResponse createPaymentLink(String orderCode, String returnUrl, String cancelUrl) {
        Order order = lockOrder(orderCode);
        if (!isPayos(order) || !"PENDING_PAYMENT".equals(OrderStatusRules.normalize(order.getStatus())))
            throw new ConflictException("Đơn hàng không ở trạng thái chờ thanh toán payOS.");
        if (order.getTotal() == null || order.getTotal() <= 0)
            throw new IllegalArgumentException("Số tiền cần thanh toán phải lớn hơn 0.");

        Instant expiresAt = resolvePaymentExpiresAt(order);
        boolean holdExpired = !Instant.now().isBefore(expiresAt)
                && !OrderStatusRules.isPaymentHoldExempt(order.getPaymentRef());
        if (holdExpired && !present(order.getPaymentLinkId())) {
            throw new ConflictException("Đơn hàng đã hết thời gian giữ hàng 30 phút để thanh toán VietQR. Vui lòng đặt lại đơn mới.");
        }

        var payos = appProperties.getPayos();
        if (!hasCredentials() || !present(payos.getChecksumKey()))
            throw new ConflictException("Thanh toán payOS chưa được cấu hình.");

        long amount = order.getTotal();
        long numericCode = order.getPayosOrderCode() != null ? order.getPayosOrderCode()
                : Math.multiplyExact(order.getId(), 10000L);
        String description = "AGRI " + order.getOrderCode().replaceAll("[^a-zA-Z0-9]", "");
        description = description.substring(0, Math.min(25, description.length()));
        returnUrl = present(returnUrl) ? returnUrl : "http://localhost:3000/checkout/success?orderCode=" + orderCode;
        cancelUrl = present(cancelUrl) ? cancelUrl : "http://localhost:3000/checkout/cancel?orderCode=" + orderCode;

        if (present(order.getPaymentLinkId())) {
            var existing = fetchPayment(numericCode);
            if (existing == null || !matchesPayment(order, existing, "id"))
                throw new ConflictException("Chưa tải lại được liên kết payOS của đơn. Vui lòng thử lại.");
            if (holdExpired && !providerConfirmsFullPayment(order, existing)) {
                throw new ConflictException("Mã QR thanh toán đã hết hạn (quá 30 phút giữ hàng). Vui lòng đặt lại đơn mới.");
            }
            if (!holdExpired && needsQrMetadataRecovery(order, existing)) {
                var recreated = cancelAndRecreatePaymentLink(
                        order, existing, numericCode, amount, description, returnUrl, cancelUrl, expiresAt);
                if (recreated != null) {
                    return recreated;
                }
            }
            return existingLink(order, existing, description, expiresAt.getEpochSecond());
        }

        return requestNewPaymentLink(order, numericCode, amount, description, returnUrl, cancelUrl, expiresAt);
    }

    private PaymentLinkResponse requestNewPaymentLink(
            Order order,
            long numericCode,
            long amount,
            String description,
            String returnUrl,
            String cancelUrl,
            Instant expiresAt
    ) {
        var payos = appProperties.getPayos();
        String signed = "amount=" + amount + "&cancelUrl=" + cancelUrl + "&description=" + description
                + "&orderCode=" + numericCode + "&returnUrl=" + returnUrl;
        long requestedExpireEpoch = expiresAt.getEpochSecond();
        long providerExpireEpoch = Math.max(Instant.now().plusSeconds(60).getEpochSecond(), requestedExpireEpoch);
        var body = Map.of("orderCode", numericCode, "amount", amount, "description", description,
                "cancelUrl", cancelUrl, "returnUrl", returnUrl, "expiredAt", providerExpireEpoch,
                "signature", hmac(signed, payos.getChecksumKey()));

        var data = callProvider(providerRequest(paymentRequestsUrl()).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.valueToTree(body).toString())).build());
        boolean recovered = data == null;
        if (recovered) data = fetchPayment(numericCode);
        String linkId = data == null ? "" : data.path(recovered ? "id" : "paymentLinkId").asText();
        if (data == null || !validLinkId(linkId) || !equalsNumber(data, "orderCode", numericCode)
                || !equalsNumber(data, "amount", amount))
            throw new ConflictException("Chưa tạo được liên kết payOS. Đơn hàng vẫn đang chờ thanh toán.");

        order.setPayosOrderCode(numericCode);
        order.setPaymentLinkId(linkId);
        if (present(data.path("bin").asText(""))) {
            order.setPayosBin(data.path("bin").asText(""));
        }
        if (present(data.path("accountNumber").asText(""))) {
            order.setPayosAccountNumber(data.path("accountNumber").asText(""));
        }
        if (present(data.path("accountName").asText(""))) {
            order.setPayosAccountName(data.path("accountName").asText(""));
        }
        if (recovered) return existingLink(order, data, description, requestedExpireEpoch);

        return buildResponseFromProviderData(order, data, linkId, data.path("status").asText("PENDING"), description, requestedExpireEpoch);
    }

    static boolean needsQrMetadataRecovery(Order order, JsonNode existing) {
        if (order == null || order.getId() == null || existing == null) return false;
        String providerStatus = existing.path("status").asText("");
        if (!"PENDING".equals(providerStatus) && !"CANCELLED".equals(providerStatus)) return false;
        if (!equalsNumber(existing, "amountPaid", 0)) return false;
        if ("CANCELLED".equals(providerStatus)) return true;
        boolean missingPersisted = !present(order.getPayosBin()) || !present(order.getPayosAccountNumber());
        boolean missingFromProvider = !present(existing.path("bin").asText(""))
                || !present(existing.path("accountNumber").asText(""));
        return missingPersisted && missingFromProvider;
    }

    private PaymentLinkResponse cancelAndRecreatePaymentLink(
            Order order,
            JsonNode existing,
            long numericCode,
            long amount,
            String description,
            String returnUrl,
            String cancelUrl,
            Instant expiresAt
    ) {
        String existingStatus = existing.path("status").asText("");
        if (!"CANCELLED".equals(existingStatus)) {
            var cancelBody = Map.of("cancellationReason", "Cap nhat ma VietQR cho don hang");
            var cancelled = callProvider(providerRequest(paymentRequestsUrl() + "/" + numericCode + "/cancel")
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.valueToTree(cancelBody).toString()))
                    .build());
            if (cancelled == null || !"CANCELLED".equals(cancelled.path("status").asText(""))
                    || !equalsNumber(cancelled, "amountPaid", 0)) {
                return null;
            }
        }
        long baseCode = Math.multiplyExact(order.getId(), 10000L);
        long nextNumericCode = (numericCode >= baseCode && numericCode < baseCode + 9999L)
                ? numericCode + 1L
                : baseCode + 1L;
        return requestNewPaymentLink(order, nextNumericCode, amount, description, returnUrl, cancelUrl, expiresAt);
    }

    @Transactional
    public boolean processWebhook(PayOSWebhookRequest request) {
        if (request == null || !hasValidSignature(request))
            throw new IllegalArgumentException("Chữ ký webhook payOS không hợp lệ.");
        JsonNode data = request.getData();
        if (!Boolean.TRUE.equals(request.getSuccess()) || !"00".equals(request.getCode())
                || !"00".equals(data.path("code").asText()) || !"VND".equals(data.path("currency").asText())
                || !data.path("orderCode").isIntegralNumber() || !data.path("orderCode").canConvertToLong()
                || !data.path("amount").isIntegralNumber() || !data.path("amount").canConvertToLong()
                || data.path("amount").longValue() <= 0
                || !validLinkId(data.path("paymentLinkId").asText()) || !present(data.path("reference").asText())) {
            return false;
        }

        var found = orderRepository.findPayosPaymentForUpdate(data.path("orderCode").longValue(),
                data.path("paymentLinkId").asText());
        if (found.isEmpty()) return false;
        Order order = found.get();
        if (!isPayos(order) || order.getTotal() == null || order.getTotal() <= 0) return false;
        if (isVerifiedPayos(order)) return true;
        if (!"PENDING_PAYMENT".equals(OrderStatusRules.normalize(order.getStatus()))) return false;

        if (!equalsNumber(data, "amount", order.getTotal())
                && !providerConfirmsFullPayment(order, fetchPayment(order.getPayosOrderCode()))) return false;
        confirmPayment(order, data.path("reference").asText());
        return true;
    }

    @Transactional
    public String checkStatus(String orderCode) {
        Order order = lockOrder(orderCode);
        if (!isPayos(order)) return order.getStatus();
        String status = OrderStatusRules.normalize(order.getStatus());
        if (!"PENDING_PAYMENT".equals(status)) {
            if (isVerifiedPayos(order) && !java.util.Set.of("CANCELLED", "REFUNDED").contains(status)) return "PAID";
            return "PAID".equals(status) && !isVerifiedPayos(order) ? "PENDING_PAYMENT" : status;
        }
        if (!hasCredentials() || order.getPayosOrderCode() == null || !present(order.getPaymentLinkId()))
            return status;
        if (providerConfirmsFullPayment(order, fetchPayment(order.getPayosOrderCode()))) {
            confirmPayment(order, "PAYOS-" + order.getPayosOrderCode());
        } else if (OrderStatusRules.isPaymentHoldExpired(
                status, order.getCreatedAt(), order.getPaidAt(), order.getPaymentRef(), LocalDateTime.now())
                && orderCancellationService != null) {
            orderCancellationService.expireOverdueOrder(order.getOrderCode());
            return "CANCELLED";
        }
        return order.getStatus();
    }

    public static boolean isPayos(Order order) {
        return "PAYOS".equalsIgnoreCase(order.getPaymentMethod());
    }

    public static boolean isVerifiedPayos(Order order) {
        String reference = order.getPaymentRef();
        return order.getPaidAt() != null && order.getPayosOrderCode() != null && present(order.getPaymentLinkId())
                && present(reference) && !reference.startsWith("PAYOS-DEMO-")
                && !reference.startsWith("ADMIN_VERIFIED_") && !reference.startsWith("PENDING_");
    }

    private void confirmPayment(Order order, String reference) {
        order.setStatus("PAID");
        order.setPaidAt(LocalDateTime.now());
        order.setPaymentRef(reference);
        if (stockReservations != null && order.getId() != null) {
            stockReservations.extendExpiryOnPayment(order.getId());
        }
        int basePts = LoyaltyService.resolveOrderBasePoints(order);
        if (basePts > 0) {
            loyaltyService.awardOrderPoints(order.getUserEmail(), order.getTotal() != null ? order.getTotal() : 0L, order.getOrderCode(), basePts);
        }
    }

    static Instant resolvePaymentExpiresAt(Order order) {
        if (order != null && order.getCreatedAt() != null) {
            return order.getCreatedAt().atZone(ZoneId.systemDefault()).toInstant()
                    .plusSeconds(OrderStatusRules.PAYMENT_HOLD_SECONDS);
        }
        return Instant.now().plusSeconds(OrderStatusRules.PAYMENT_HOLD_SECONDS);
    }

    private PaymentLinkResponse existingLink(Order order, JsonNode data, String description, long expireAtEpoch) {
        String status = data.path("status").asText();
        if (providerConfirmsFullPayment(order, data)) confirmPayment(order, "PAYOS-" + order.getPayosOrderCode());
        else if (!"PENDING".equals(status) && !"PROCESSING".equals(status) && !"UNDERPAID".equals(status))
            throw new ConflictException("Liên kết payOS không còn khả dụng. Vui lòng kiểm tra trạng thái đơn.");
        return buildResponseFromProviderData(order, data, order.getPaymentLinkId(), status, description, expireAtEpoch);
    }

    private static PaymentLinkResponse buildResponseFromProviderData(
            Order order,
            JsonNode data,
            String linkId,
            String status,
            String description,
            long expireAtEpoch
    ) {
        long amount = order.getTotal() != null ? order.getTotal() : 0L;
        String bin = present(data.path("bin").asText("")) ? data.path("bin").asText("") : safeText(order.getPayosBin());
        String accountNumber = present(data.path("accountNumber").asText("")) ? data.path("accountNumber").asText("") : safeText(order.getPayosAccountNumber());
        String accountName = present(data.path("accountName").asText("")) ? data.path("accountName").asText("") : safeText(order.getPayosAccountName());
        String qrImage = buildVietQrImageUrl(bin, accountNumber, accountName, amount, description);
        return PaymentLinkResponse.builder()
                .orderCode(order.getOrderCode())
                .amount(amount)
                .paymentLinkId(linkId)
                .checkoutUrl(checkoutUrl(linkId))
                .qrCode(qrImage)
                .status(status)
                .bin(present(bin) ? bin : null)
                .accountNumber(present(accountNumber) ? accountNumber : null)
                .accountName(present(accountName) ? accountName : null)
                .bankName("970422".equals(bin) ? "MB Bank" : present(bin) ? "Napas 247" : null)
                .description(description)
                .expiredAt(expireAtEpoch)
                .build();
    }

    static String buildVietQrImageUrl(String bin, String accountNumber, String accountName, long amount, String description) {
        if (!present(bin) || !bin.matches("[0-9]{6}") || !present(accountNumber) || !accountNumber.matches("[A-Za-z0-9]{4,35}")) {
            return null;
        }
        String safeDesc = description != null ? description : "";
        String safeName = accountName != null ? accountName : "";
        return "https://img.vietqr.io/image/" + bin + "-" + accountNumber + "-compact2.png?amount=" + amount
                + "&addInfo=" + URLEncoder.encode(safeDesc, StandardCharsets.UTF_8)
                + "&accountName=" + URLEncoder.encode(safeName, StandardCharsets.UTF_8);
    }

    private Order lockOrder(String code) {
        return orderRepository.findByOrderCodeForUpdate(code)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy đơn hàng."));
    }

    private boolean matchesPayment(Order order, JsonNode data, String linkField) {
        return order.getPayosOrderCode() != null && order.getTotal() != null
                && validLinkId(order.getPaymentLinkId())
                && Objects.equals(order.getPaymentLinkId(), data.path(linkField).asText())
                && equalsNumber(data, "orderCode", order.getPayosOrderCode())
                && equalsNumber(data, "amount", order.getTotal());
    }

    private boolean providerConfirmsFullPayment(Order order, JsonNode data) {
        return data != null && matchesPayment(order, data, "id") && "PAID".equals(data.path("status").asText())
                && equalsNumber(data, "amountPaid", order.getTotal()) && equalsNumber(data, "amountRemaining", 0);
    }

    private JsonNode fetchPayment(long code) {
        return hasCredentials() ? callProvider(providerRequest(paymentRequestsUrl() + "/" + code).GET().build()) : null;
    }

    private String paymentRequestsUrl() {
        return appProperties.getPayos().getApiBaseUrl().replaceFirst("/+$", "") + "/v2/payment-requests";
    }

    private HttpRequest.Builder providerRequest(String url) {
        var config = appProperties.getPayos();
        return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(8))
                .header("x-client-id", config.getClientId()).header("x-api-key", config.getApiKey());
    }

    private JsonNode callProvider(HttpRequest request) {
        try {
            var result = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (result.statusCode() == 200) {
                var json = objectMapper.readTree(result.body());
                if ("00".equals(json.path("code").asText()) && json.path("data").isObject()) return json.path("data");
            }
            log.warn("payOS returned HTTP {} without payment data", result.statusCode());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        } catch (IOException error) {
            log.warn("payOS request failed: {}", error.getClass().getSimpleName());
        }
        return null;
    }

    private boolean hasValidSignature(PayOSWebhookRequest request) {
        String key = appProperties.getPayos().getChecksumKey();
        JsonNode data = request.getData();
        String signature = request.getSignature();
        if (!present(key) || signature == null || !signature.matches("[0-9a-fA-F]{64}")
                || data == null || !data.isObject()) return false;
        Map<String, String> fields = new TreeMap<>();
        var entries = data.fields();
        while (entries.hasNext()) {
            var entry = entries.next();
            JsonNode value = entry.getValue();
            if (!value.isValueNode()) return false;
            String text = value.isNull() ? "" : value.asText();
            fields.put(entry.getKey(), "null".equals(text) || "undefined".equals(text) ? "" : text);
        }
        String signed = fields.entrySet().stream().map(field -> field.getKey() + "=" + field.getValue())
                .collect(Collectors.joining("&"));
        return MessageDigest.isEqual(hmac(signed, key).getBytes(StandardCharsets.US_ASCII),
                signature.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII));
    }

    private boolean hasCredentials() {
        var config = appProperties.getPayos();
        return present(config.getClientId()) && present(config.getApiKey());
    }

    private static String safeText(String value) {
        return value != null ? value.trim() : "";
    }

    private static boolean present(String value) {
        return value != null && !value.isBlank();
    }

    private static boolean validLinkId(String value) {
        return value != null && value.matches("[A-Za-z0-9_-]{8,100}");
    }

    private static boolean equalsNumber(JsonNode data, String field, long amount) {
        var value = data.path(field);
        return value.isIntegralNumber() && value.canConvertToLong() && value.longValue() == amount;
    }

    private static String checkoutUrl(String linkId) {
        return "https://pay.payos.vn/web/" + linkId;
    }

    private static String hmac(String data, String key) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("Cannot verify payOS signature", failure);
        }
    }
}
