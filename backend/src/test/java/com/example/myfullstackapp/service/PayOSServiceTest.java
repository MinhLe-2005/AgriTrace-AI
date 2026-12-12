package com.example.myfullstackapp.service;

import com.example.myfullstackapp.config.AppProperties;
import com.example.myfullstackapp.dto.payment.PayOSWebhookRequest;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.OrderRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PayOSServiceTest {
    private static final String CHECKSUM = "test-fixture-checksum";
    private static final String LINK = "test-payment-link";
    private final ObjectMapper mapper = new ObjectMapper();
    private final OrderRepository orders = mock(OrderRepository.class);
    private final LoyaltyService loyalty = mock(LoyaltyService.class);
    private final PayOSService service = new PayOSService(configuration(), orders, loyalty, mapper);

    @Test
    void unsignedOrModifiedWebhookCannotReadOrChangeOrders() throws Exception {
        var event = payment(40_000);
        ((com.fasterxml.jackson.databind.node.ObjectNode) event.getData()).put("amount", 50_000);
        assertThrows(IllegalArgumentException.class, () -> service.processWebhook(event));
        event.setSignature(null);
        assertThrows(IllegalArgumentException.class, () -> service.processWebhook(event));
        verifyNoInteractions(orders, loyalty);
    }

    @Test
    void exactSignedPaymentAwardsPointsOnceAcrossRetries() throws Exception {
        var order = pending();
        when(orders.findPayosPaymentForUpdate(170_000L, LINK)).thenReturn(Optional.of(order));
        var event = payment(50_000);

        assertTrue(service.processWebhook(event));
        assertTrue(service.processWebhook(event));

        assertEquals("PAID", order.getStatus());
        assertEquals("bank-reference", order.getPaymentRef());
        verify(loyalty).awardOrderPoints("fixture@example.invalid", 50_000L, "ORDER-17", 5);
        verifyNoMoreInteractions(loyalty);
    }

    @Test
    void partialPaymentAndCancelledOrderDoNotChangeStatus() throws Exception {
        var order = pending();
        when(orders.findPayosPaymentForUpdate(170_000L, LINK)).thenReturn(Optional.of(order));
        assertFalse(service.processWebhook(payment(20_000)));
        assertEquals("PENDING_PAYMENT", order.getStatus());
        order.setStatus("CANCELLED");
        assertFalse(service.processWebhook(payment(50_000)));
        assertEquals("CANCELLED", order.getStatus());
        verifyNoInteractions(loyalty);
    }

    @Test
    void createPaymentLinkRejectsExpiredOrderPastThirtyMinuteHold() {
        Order expired = Order.builder()
                .id(88L)
                .orderCode("AGRI-EXP88")
                .userEmail("khach@agri.vn")
                .total(120_000L)
                .status("PENDING_PAYMENT")
                .paymentMethod("PAYOS")
                .createdAt(LocalDateTime.now().minusMinutes(31))
                .build();
        when(orders.findByOrderCodeForUpdate("AGRI-EXP88")).thenReturn(Optional.of(expired));

        assertThrows(ConflictException.class,
                () -> service.createPaymentLink("AGRI-EXP88", null, null));
        verifyNoInteractions(loyalty);
    }

    @Test
    void buildsVietQrImageForAlphanumericVirtualAccounts() {
        String url = PayOSService.buildVietQrImageUrl("970422", "VQRQAOJHS5014", "LE QUANG MINH", 50_000L, "AGRI TEST1");
        assertNotNull(url);
        assertTrue(url.startsWith("https://img.vietqr.io/image/970422-VQRQAOJHS5014-compact2.png?amount=50000"));
        assertNull(PayOSService.buildVietQrImageUrl("970422", "BAD ACCOUNT!", "LE QUANG MINH", 50_000L, "AGRI TEST1"));
    }

    @Test
    void existingLinkFallsBackToPersistedPayosQrMetadata() throws Exception {
        var order = Order.builder()
                .id(25L)
                .orderCode("AGRI-REOPEN25")
                .userEmail("khach@agri.vn")
                .total(40_000L)
                .status("PENDING_PAYMENT")
                .paymentMethod("PAYOS")
                .payosOrderCode(250_000L)
                .paymentLinkId(LINK)
                .payosBin("970422")
                .payosAccountNumber("VQRQAOJHS7818")
                .payosAccountName("LE QUANG MINH")
                .createdAt(LocalDateTime.now().minusMinutes(2))
                .build();
        com.fasterxml.jackson.databind.JsonNode existingPayload = mapper.createObjectNode()
                .put("id", LINK)
                .put("orderCode", 250_000L)
                .put("amount", 40_000L)
                .put("status", "PENDING");
        var buildMethod = PayOSService.class.getDeclaredMethod(
                "buildResponseFromProviderData",
                Order.class, com.fasterxml.jackson.databind.JsonNode.class, String.class, String.class, String.class, long.class);
        buildMethod.setAccessible(true);
        var built = (com.example.myfullstackapp.dto.payment.PaymentLinkResponse) buildMethod.invoke(
                null, order, existingPayload, LINK, "PENDING", "AGRI AGRIREOPEN25",
                java.time.Instant.now().plusSeconds(1600).getEpochSecond());
        assertNotNull(built.getQrCode());
        assertTrue(built.getQrCode().contains("970422-VQRQAOJHS7818-compact2.png"));
        assertEquals("MB Bank", built.getBankName());
        assertEquals("VQRQAOJHS7818", built.getAccountNumber());
        assertEquals("LE QUANG MINH", built.getAccountName());
    }

    @Test
    void detectsLegacyOrdersNeedingQrMetadataRecoverySafely() {
        var legacyOrder = Order.builder()
                .id(30L)
                .orderCode("AGRI-3N8QN4LU")
                .total(40_000L)
                .status("PENDING_PAYMENT")
                .paymentMethod("PAYOS")
                .payosOrderCode(300_000L)
                .paymentLinkId(LINK)
                .build();
        var pendingWithoutBin = mapper.createObjectNode()
                .put("id", LINK)
                .put("orderCode", 300_000L)
                .put("amount", 40_000L)
                .put("amountPaid", 0L)
                .put("status", "PENDING");
        assertTrue(PayOSService.needsQrMetadataRecovery(legacyOrder, pendingWithoutBin));

        var partialPaid = mapper.createObjectNode()
                .put("id", LINK)
                .put("amountPaid", 10_000L)
                .put("status", "PENDING");
        assertFalse(PayOSService.needsQrMetadataRecovery(legacyOrder, partialPaid));

        legacyOrder.setPayosBin("970422");
        legacyOrder.setPayosAccountNumber("VQRQAOJHS7818");
        assertFalse(PayOSService.needsQrMetadataRecovery(legacyOrder, pendingWithoutBin));
    }

    private AppProperties configuration() {
        var properties = new AppProperties();
        properties.getPayos().setChecksumKey(CHECKSUM);
        return properties;
    }

    private Order pending() {
        return Order.builder().id(17L).orderCode("ORDER-17").userEmail("fixture@example.invalid")
                .total(50_000L).pointsAwarded(5).status("PENDING_PAYMENT").paymentMethod("PAYOS")
                .payosOrderCode(170_000L).paymentLinkId(LINK).build();
    }

    private PayOSWebhookRequest payment(long amount) throws Exception {
        var event = new PayOSWebhookRequest();
        event.setCode("00");
        event.setSuccess(true);
        event.setData(mapper.createObjectNode().put("reference", "bank-reference")
                .put("orderCode", 170_000L).put("currency", "VND").put("code", "00")
                .put("paymentLinkId", LINK).put("amount", amount).putNull("optional"));
        String signed = "amount=" + amount + "&code=00&currency=VND&optional=&orderCode=170000"
                + "&paymentLinkId=" + LINK + "&reference=bank-reference";
        var mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(CHECKSUM.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        event.setSignature(HexFormat.of().formatHex(mac.doFinal(signed.getBytes(StandardCharsets.UTF_8))));
        return event;
    }
}
