package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.entity.LoyaltyMembership;
import com.example.myfullstackapp.entity.Voucher;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.VoucherRepository;
import com.example.myfullstackapp.service.LoyaltyService;
import com.example.myfullstackapp.service.VoucherRuleHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class VoucherRuleAndControllerTest {

    @Mock
    private VoucherRepository voucherRepository;

    @Mock
    private OrderRepository orderRepository;

    @Mock
    private LoyaltyService loyaltyService;

    private VoucherController controller;

    @BeforeEach
    void setUp() {
        controller = new VoucherController(voucherRepository, orderRepository, loyaltyService);
    }

    @Test
    void parsesMoneyStringsWithKSuffixAndTextLabels() {
        assertEquals(100_000L, VoucherRuleHelper.parseAmountVnd("Đơn từ 100k"));
        assertEquals(50_000L, VoucherRuleHelper.parseAmountVnd("GIẢM 50K"));
        assertEquals(150_000L, VoucherRuleHelper.parseAmountVnd("150000"));
        assertEquals(25_000L, VoucherRuleHelper.parseAmountVnd("25.000 đ"));
    }

    @Test
    void computesPercentageDiscountWithMaxDiscountCap() {
        Voucher agri30 = Voucher.builder()
                .code("AGRI30")
                .discount("GIẢM 30%")
                .minOrder("Đơn từ 100k")
                .maxDiscount(50_000L)
                .build();

        assertEquals(36_000L, VoucherRuleHelper.computeDiscountAmount(agri30, 120_000L, 120_000L));
        assertEquals(50_000L, VoucherRuleHelper.computeDiscountAmount(agri30, 500_000L, 500_000L));
    }

    @Test
    void detectsExpiredAndValidDatesAndCertMatch() {
        LocalDate ref = LocalDate.of(2026, 12, 13);
        assertTrue(VoucherRuleHelper.isExpired("11/12/2026", ref));
        assertFalse(VoucherRuleHelper.isExpired("HSD: 27/04/2027", ref));
        assertFalse(VoucherRuleHelper.isExpired("31/12/2026", ref));

        assertFalse(VoucherRuleHelper.matchesCert("VIETGAP", List.of("GlobalGAP")));
        assertTrue(VoucherRuleHelper.matchesCert("VIETGAP", List.of("GlobalGAP", "VietGAP")));
    }

    @Test
    void validateVoucherRejectsExpiredAndFirstOrderOnlyAndCertMismatch() {
        Voucher expired = Voucher.builder()
                .code("OLD10")
                .discount("10000")
                .minOrder("0")
                .exp("01/01/2024")
                .active(true)
                .build();
        when(voucherRepository.findByCodeIgnoreCase("OLD10")).thenReturn(Optional.of(expired));
        Map<String, Object> expRes = controller.validateVoucher("OLD10", 200_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(expRes);
        assertEquals(false, expRes.get("valid"));
        assertTrue(expRes.get("message").toString().contains("hết hạn"));

        Voucher firstOrder = Voucher.builder()
                .code("CHAOBANMOI")
                .discount("20000")
                .minOrder("120000")
                .firstOrderOnly(true)
                .exp("31/12/2028")
                .active(true)
                .build();
        when(voucherRepository.findByCodeIgnoreCase("CHAOBANMOI")).thenReturn(Optional.of(firstOrder));
        when(orderRepository.countByUserEmailIgnoreCaseAndStatusNot("u@test.com", "CANCELLED")).thenReturn(2L);
        Map<String, Object> foRes = controller.validateVoucher("CHAOBANMOI", 200_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(foRes);
        assertEquals(false, foRes.get("valid"));
        assertTrue(foRes.get("message").toString().contains("đơn hàng đầu tiên"));

        Voucher vietgap = Voucher.builder()
                .code("VIETGAP10")
                .discount("10%")
                .minOrder("120000")
                .maxDiscount(40_000L)
                .applicableCert("VIETGAP")
                .exp("31/12/2028")
                .active(true)
                .build();
        when(voucherRepository.findByCodeIgnoreCase("VIETGAP10")).thenReturn(Optional.of(vietgap));
        when(orderRepository.findUsedVoucherStringsByUser("u@test.com")).thenReturn(List.of("FREESHIP25 (Freeship)"));

        Map<String, Object> certFail = controller.validateVoucher("VIETGAP10", 200_000L, "u@test.com", "GlobalGAP", 200_000L, null).getBody();
        assertNotNull(certFail);
        assertEquals(false, certFail.get("valid"));
        assertTrue(certFail.get("message").toString().contains("VIETGAP"));

        Map<String, Object> certOk = controller.validateVoucher("VIETGAP10", 500_000L, "u@test.com", "VietGAP", 500_000L, null).getBody();
        assertNotNull(certOk);
        assertEquals(true, certOk.get("valid"));
        assertEquals(40_000L, certOk.get("discount"));
    }

    @Test
    void validateVoucherChecksTierAndShortfall() {
        Voucher vipGold = Voucher.builder()
                .code("VIPGOLD")
                .discount("GIẢM 50K")
                .minOrder("Đơn từ 300k")
                .minTier("GOLD")
                .exp("31/12/2028")
                .active(true)
                .build();
        when(voucherRepository.findByCodeIgnoreCase("VIPGOLD")).thenReturn(Optional.of(vipGold));
        LoyaltyMembership bronze = LoyaltyMembership.builder().tier("BRONZE").build();
        when(loyaltyService.getOrCreateMembership("u@test.com")).thenReturn(bronze);

        Map<String, Object> tierFail = controller.validateVoucher("VIPGOLD", 500_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(tierFail);
        assertEquals(false, tierFail.get("valid"));
        assertTrue(tierFail.get("message").toString().contains("GOLD"));

        LoyaltyMembership gold = LoyaltyMembership.builder().tier("GOLD").build();
        when(loyaltyService.getOrCreateMembership("u@test.com")).thenReturn(gold);
        when(orderRepository.findUsedVoucherStringsByUser("u@test.com")).thenReturn(List.of());

        Map<String, Object> shortfall = controller.validateVoucher("VIPGOLD", 100_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(shortfall);
        assertEquals(false, shortfall.get("valid"));
        assertTrue(shortfall.get("message").toString().contains("cần mua thêm"));

        Map<String, Object> ok = controller.validateVoucher("VIPGOLD", 350_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(ok);
        assertEquals(true, ok.get("valid"));
        assertEquals(50_000L, ok.get("discount"));
    }

    @Test
    void exactTokenUsedCheckDoesNotCollidePrefixAndFreesCancelledOrders() {
        Voucher freeship = Voucher.builder()
                .code("FREESHIP")
                .discount("25000")
                .minOrder("150000")
                .exp("31/12/2028")
                .active(true)
                .build();
        when(voucherRepository.findByCodeIgnoreCase("FREESHIP")).thenReturn(Optional.of(freeship));
        when(orderRepository.findUsedVoucherStringsByUser("u@test.com")).thenReturn(List.of("FREESHIP25 (Freeship)"));

        Map<String, Object> notBlockedByFreeship25 = controller.validateVoucher("FREESHIP", 200_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(notBlockedByFreeship25);
        assertEquals(true, notBlockedByFreeship25.get("valid"));

        when(orderRepository.findUsedVoucherStringsByUser("u@test.com")).thenReturn(List.of("FREESHIP (Freeship)"));
        Map<String, Object> blockedByExactMatch = controller.validateVoucher("FREESHIP", 200_000L, "u@test.com", null, null, null).getBody();
        assertNotNull(blockedByExactMatch);
        assertEquals(false, blockedByExactMatch.get("valid"));
    }

    @Test
    void activeAndWalletVouchersHideCodesAlreadyUsedByUserAccount() {
        Voucher agri30 = Voucher.builder().code("AGRI30").discount("30%").minOrder("100000").exp("31/12/2028").active(true).build();
        Voucher freeship = Voucher.builder().code("FREESHIP").discount("25000").minOrder("150000").exp("31/12/2028").active(true).build();
        Voucher personal = Voucher.builder().code("VIP-CLUB").discount("20000").minOrder("0").exp("31/12/2028").ownerEmail("u@test.com").active(true).build();

        when(voucherRepository.findByActiveTrueAndOwnerEmailIsNull()).thenReturn(List.of(agri30, freeship));
        when(voucherRepository.findByActiveTrueAndOwnerEmailIgnoreCase("u@test.com")).thenReturn(List.of(personal));
        when(orderRepository.findUsedVoucherStringsByUser("u@test.com")).thenReturn(List.of("AGRI30 + FREESHIP (Freeship)"));

        List<Voucher> visibleToUsedUser = controller.getActiveVouchers("u@test.com", null).getBody();
        assertNotNull(visibleToUsedUser);
        assertEquals(List.of("VIP-CLUB"), visibleToUsedUser.stream().map(Voucher::getCode).toList());

        when(loyaltyService.getWalletVouchers("u@test.com")).thenReturn(List.of(agri30, personal));
        List<Voucher> walletVisible = controller.getWalletVouchers("u@test.com", null).getBody();
        assertNotNull(walletVisible);
        assertEquals(List.of("VIP-CLUB"), walletVisible.stream().map(Voucher::getCode).toList());

        when(orderRepository.findUsedVoucherStringsByUser("fresh@test.com")).thenReturn(List.of());
        List<Voucher> visibleToFreshUser = controller.getActiveVouchers("fresh@test.com", null).getBody();
        assertNotNull(visibleToFreshUser);
        assertEquals(List.of("AGRI30", "FREESHIP"), visibleToFreshUser.stream().map(Voucher::getCode).toList());
    }
}
