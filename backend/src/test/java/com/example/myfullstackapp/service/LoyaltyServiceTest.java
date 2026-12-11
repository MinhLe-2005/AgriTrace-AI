package com.example.myfullstackapp.service;

import com.example.myfullstackapp.entity.LoyaltyMembership;
import com.example.myfullstackapp.entity.LoyaltyReward;
import com.example.myfullstackapp.entity.LoyaltyTransaction;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.entity.Voucher;
import com.example.myfullstackapp.repository.LoyaltyMembershipRepository;
import com.example.myfullstackapp.repository.LoyaltyRewardRepository;
import com.example.myfullstackapp.repository.LoyaltyTransactionRepository;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.repository.UserVoucherRepository;
import com.example.myfullstackapp.repository.VoucherRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class LoyaltyServiceTest {
    private static final String EMAIL = "khach@agri.vn";

    private final LoyaltyMembershipRepository memberships = mock(LoyaltyMembershipRepository.class);
    private final LoyaltyTransactionRepository transactions = mock(LoyaltyTransactionRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final VoucherRepository vouchers = mock(VoucherRepository.class);
    private final UserVoucherRepository userVouchers = mock(UserVoucherRepository.class);
    private final LoyaltyRewardRepository rewards = mock(LoyaltyRewardRepository.class);
    private final LoyaltyService service =
            new LoyaltyService(memberships, transactions, users, vouchers, userVouchers, rewards);

    private final User user = User.builder().id(UUID.randomUUID()).email(EMAIL).build();

    private LoyaltyMembership membership(int points, long spent) {
        LoyaltyMembership m = LoyaltyMembership.builder()
                .user(user).currentPoints(points).lifetimePoints(points).totalSpent(BigDecimal.valueOf(spent)).build();
        when(memberships.findByUserEmailIgnoreCase(EMAIL)).thenReturn(Optional.of(m));
        when(memberships.findByUserId(user.getId())).thenReturn(Optional.of(m));
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        return m;
    }

    private static LoyaltyTransaction tx(String type, int points, String desc) {
        return LoyaltyTransaction.builder().transactionType(type).points(points).description(desc).build();
    }

    // ───── revokeOrderPoints ─────

    @Test
    void revokesExactlyTheOrdersEarnedPoints() {
        LoyaltyMembership m = membership(300, 1_000_000);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("EARNED", 120, "Tích điểm từ đơn hàng #AGRI-AAAA1111 (Hạng BRONZE x1.0)"),
                tx("EARNED", 50, "Tích điểm từ đơn hàng #AGRI-BBBB2222 (Hạng BRONZE x1.0)")));

        service.revokeOrderPoints(EMAIL, "AGRI-AAAA1111", 400_000);

        assertEquals(180, m.getCurrentPoints());
        assertEquals(BigDecimal.valueOf(600_000), m.getTotalSpent());
        ArgumentCaptor<LoyaltyTransaction> saved = ArgumentCaptor.forClass(LoyaltyTransaction.class);
        verify(transactions).save(saved.capture());
        assertEquals("REVOKED", saved.getValue().getTransactionType());
        assertEquals(-120, saved.getValue().getPoints());
    }

    @Test
    void revokesFullAmountEvenIfPointsWereAlreadySpent() {
        LoyaltyMembership m = membership(0, 500_000);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("EARNED", 500, "Tích điểm từ đơn hàng #AGRI-AAAA1111 (Hạng BRONZE x1.0)")));

        service.revokeOrderPoints(EMAIL, "AGRI-AAAA1111", 500_000);

        assertEquals(-500, m.getCurrentPoints(), "điểm đã tiêu phải thành nợ điểm, không được giữ lại");
    }

    @Test
    void isIdempotent() {
        membership(300, 1_000_000);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("REVOKED", -120, "Thu hồi điểm do hủy đơn hàng #AGRI-AAAA1111 "),
                tx("EARNED", 120, "Tích điểm từ đơn hàng #AGRI-AAAA1111 (Hạng BRONZE x1.0)")));

        service.revokeOrderPoints(EMAIL, "AGRI-AAAA1111", 400_000);

        verify(transactions, never()).save(any());
        verify(memberships, never()).save(any());
    }

    @Test
    void doesNotMatchOrderCodeThatIsAPrefixOfAnother() {
        LoyaltyMembership m = membership(300, 1_000_000);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("EARNED", 80, "Tích điểm từ đơn hàng #AGRI-12345 (Hạng BRONZE x1.0)")));

        service.revokeOrderPoints(EMAIL, "AGRI-1234", 100_000);

        assertEquals(300, m.getCurrentPoints());
    }

    // ───── adminAddBonusPoints ─────

    @Test
    void rejectsZeroBonus() {
        assertThrows(IllegalArgumentException.class, () -> service.adminAddBonusPoints(user.getId(), 0, "x"));
    }

    @Test
    void rejectsDeductionBelowZero() {
        membership(100, 0);
        assertThrows(IllegalArgumentException.class, () -> service.adminAddBonusPoints(user.getId(), -500, "x"));
        verify(memberships, never()).save(any());
    }

    @Test
    void appliesValidDeduction() {
        LoyaltyMembership m = membership(100, 0);
        service.adminAddBonusPoints(user.getId(), -40, "điều chỉnh");
        assertEquals(60, m.getCurrentPoints());
        assertEquals(100, m.getLifetimePoints());
    }

    // ───── awardReviewPoints ─────

    @Test
    void awardReviewPointsAdds20PointsAndSavesBonusTransaction() {
        LoyaltyMembership m = membership(100, 0);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of());

        boolean awarded = service.awardReviewPoints(EMAIL, "#AGRI-999", 20);

        assertTrue(awarded);
        assertEquals(120, m.getCurrentPoints());
        assertEquals(120, m.getLifetimePoints());
        ArgumentCaptor<LoyaltyTransaction> saved = ArgumentCaptor.forClass(LoyaltyTransaction.class);
        verify(transactions).save(saved.capture());
        assertEquals("BONUS", saved.getValue().getTransactionType());
        assertEquals(20, saved.getValue().getPoints());
        assertTrue(saved.getValue().getDescription().contains("#AGRI-999"));
    }

    @Test
    void awardReviewPointsIsIdempotentForSameOrder() {
        LoyaltyMembership m = membership(120, 0);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("BONUS", 20, "Thưởng +20 điểm đồng kiểm tươi ngon & đánh giá đơn #AGRI-1 (Lần đầu)")));

        boolean awarded = service.awardReviewPoints(EMAIL, "AGRI-1", 20);

        assertFalse(awarded);
        assertEquals(120, m.getCurrentPoints());
        verify(transactions, never()).save(any());
        verify(memberships, never()).save(any());
    }

    @Test
    void awardReviewPointsDoesNotCollideWithOrderCodePrefix() {
        LoyaltyMembership m = membership(120, 0);
        when(transactions.findByUserEmailIgnoreCaseOrderByCreatedAtDesc(EMAIL)).thenReturn(List.of(
                tx("BONUS", 20, "Thưởng +20 điểm đồng kiểm tươi ngon & đánh giá đơn #AGRI-10 (Lần đầu)")));

        boolean awarded = service.awardReviewPoints(EMAIL, "AGRI-1", 20);

        assertTrue(awarded, "Đánh giá #AGRI-10 không được chặn cộng điểm của đơn #AGRI-1");
        assertEquals(140, m.getCurrentPoints());
        verify(transactions).save(any());
    }

    @Test
    void computesBasePointsFromProductAmountWithoutShippingFee() {
        assertEquals(6, LoyaltyService.computeBasePointsFromOrder(85_000L, 25_000L));
        assertEquals(6, LoyaltyService.computeBasePointsFromOrder(60_000L, 0L));
        assertEquals(2, LoyaltyService.computeBasePointsFromOrder(50_000L, 25_000L));
        assertEquals(0, LoyaltyService.computeBasePointsFromOrder(25_000L, 25_000L));
    }

    @Test
    void redeemRewardRejectsInsufficientTier() {
        membership(600, 0); // BRONZE
        LoyaltyReward goldReward = LoyaltyReward.builder()
                .id(10L)
                .codePrefix("VIPGOLD-")
                .title("Voucher 50K VIP")
                .pointsCost(500)
                .discount("50000")
                .minOrder("200000")
                .minTier("GOLD")
                .validDays(30)
                .rewardType("DISCOUNT")
                .active(true)
                .build();
        when(rewards.findById(10L)).thenReturn(Optional.of(goldReward));

        assertThrows(IllegalArgumentException.class, () -> service.redeemReward(EMAIL, 10L, null));
        verify(vouchers, never()).save(any());
    }

    @Test
    void redeemRewardSucceedsWhenTierAndPointsMeetRequirements() {
        LoyaltyMembership m = membership(600, 3_500_000);
        m.setTier("GOLD");
        LoyaltyReward goldReward = LoyaltyReward.builder()
                .id(10L)
                .codePrefix("VIPGOLD-")
                .title("Voucher 50K VIP")
                .pointsCost(500)
                .discount("50000")
                .minOrder("200000")
                .minTier("GOLD")
                .validDays(30)
                .rewardType("DISCOUNT")
                .active(true)
                .build();
        when(rewards.findById(10L)).thenReturn(Optional.of(goldReward));
        when(vouchers.save(any())).thenAnswer(inv -> inv.getArgument(0));

        Voucher created = service.redeemReward(EMAIL, 10L, null);

        assertEquals(100, m.getCurrentPoints());
        assertTrue(created.getCode().startsWith("VIPGOLD-"));
        assertEquals("GOLD", created.getMinTier());
        assertEquals(EMAIL, created.getOwnerEmail());
    }
}
