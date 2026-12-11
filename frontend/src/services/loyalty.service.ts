import { api } from "@/lib/api";
import type { ApiVoucher } from "./catalog.service";

export type LoyaltyTransaction = {
  id: string;
  points: number;
  transactionType: "EARNED" | "REDEEMED" | "BONUS" | "REVOKED";
  description: string;
  createdAt: string;
};

export type LoyaltyProfile = {
  membershipId: string;
  userId: string;
  userEmail: string;
  fullName: string;
  phone: string;
  currentPoints: number;
  lifetimePoints: number;
  tier: "BRONZE" | "SILVER" | "GOLD" | "DIAMOND" | string;
  totalSpent: number;
  nextTier: string;
  nextTierThreshold: number;
  progressPercent: number;
  pointsMultiplier: number;
  recentTransactions: LoyaltyTransaction[];
};

export type LoyaltyRewardItem = {
  id: number;
  codePrefix: string;
  title: string;
  description: string;
  tag: string;
  pointsCost: number;
  discount: string;
  minOrder: string;
  minTier: string;
  validDays: number;
  rewardType: "DISCOUNT" | "FREESHIP" | string;
  active: boolean;
};

export type LoyaltyMemberAdmin = {
  id: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    phone?: string;
  };
  currentPoints: number;
  lifetimePoints: number;
  tier: string;
  totalSpent: number;
  updatedAt: string;
};

export const loyaltyService = {
  async getLoyaltyMe(email?: string): Promise<LoyaltyProfile | null> {
    try {
      const url = email ? `/loyalty/me?email=${encodeURIComponent(email)}` : `/loyalty/me`;
      const res = await api.get<{ success: boolean; data: LoyaltyProfile }>(url);
      return res.data?.data || null;
    } catch (err) {
      console.error("Failed to load loyalty profile:", err);
      return null;
    }
  },

  async getRewards(): Promise<LoyaltyRewardItem[]> {
    try {
      const res = await api.get<{ success: boolean; data: LoyaltyRewardItem[] }>("/loyalty/rewards");
      return res.data?.data || [];
    } catch (err) {
      console.error("Failed to fetch loyalty rewards:", err);
      return [];
    }
  },

  async redeemVoucher(
    pointsCost: number,
    voucherType: string,
    title: string,
    userEmail?: string,
    rewardId?: number
  ): Promise<ApiVoucher> {
    const res = await api.post<{ success: boolean; message: string; data: ApiVoucher }>(
      "/loyalty/redeem",
      {
        rewardId,
        pointsCost,
        voucherType,
        title,
        userEmail,
      }
    );
    return res.data.data;
  },

  async adminGetRewards(): Promise<LoyaltyRewardItem[]> {
    const res = await api.get<{ success: boolean; data: LoyaltyRewardItem[] }>("/loyalty/admin/rewards");
    return res.data?.data || [];
  },

  async adminCreateReward(payload: Omit<LoyaltyRewardItem, "id">): Promise<LoyaltyRewardItem> {
    const res = await api.post<{ success: boolean; data: LoyaltyRewardItem }>("/loyalty/admin/rewards", payload);
    return res.data.data;
  },

  async adminUpdateReward(id: number, payload: Omit<LoyaltyRewardItem, "id">): Promise<LoyaltyRewardItem> {
    const res = await api.put<{ success: boolean; data: LoyaltyRewardItem }>(`/loyalty/admin/rewards/${id}`, payload);
    return res.data.data;
  },

  async adminToggleReward(id: number): Promise<LoyaltyRewardItem> {
    const res = await api.patch<{ success: boolean; data: LoyaltyRewardItem }>(`/loyalty/admin/rewards/${id}/toggle`, {});
    return res.data.data;
  },

  async adminDeleteReward(id: number): Promise<boolean> {
    const res = await api.delete<{ success: boolean }>(`/loyalty/admin/rewards/${id}`);
    return res.data?.success || false;
  },

  async getAdminMembers(): Promise<LoyaltyMemberAdmin[]> {
    try {
      const res = await api.get<{ success: boolean; data: LoyaltyMemberAdmin[] }>("/loyalty/admin/members");
      return res.data?.data || [];
    } catch (err) {
      console.error("Failed to get admin members:", err);
      return [];
    }
  },

  async adminAddBonus(userId: string, points: number, reason: string): Promise<boolean> {
    const res = await api.post<{ success: boolean }>("/loyalty/admin/bonus", {
      userId,
      points,
      reason,
    });
    return res.data?.success || false;
  },

  async adminGetAllVouchers(): Promise<ApiVoucher[]> {
    try {
      const res = await api.get<ApiVoucher[]>("/vouchers/all");
      return res.data || [];
    } catch (err) {
      console.error("Failed to get all vouchers:", err);
      return [];
    }
  },

  async adminCreateVoucher(voucher: Partial<ApiVoucher>): Promise<ApiVoucher> {
    const res = await api.post<ApiVoucher>("/vouchers", voucher);
    return res.data;
  },

  async adminUpdateVoucher(id: number, voucher: Partial<ApiVoucher>): Promise<ApiVoucher> {
    const res = await api.put<ApiVoucher>(`/vouchers/${id}`, voucher);
    return res.data;
  },

  async adminToggleVoucher(id: number): Promise<ApiVoucher> {
    const res = await api.patch<ApiVoucher>(`/vouchers/${id}/toggle`, {});
    return res.data;
  },

  async adminDeleteVoucher(id: number): Promise<boolean> {
    const res = await api.delete<{ success: boolean }>(`/vouchers/${id}`);
    return res.data?.success || false;
  },

  async awardReviewReward(orderCode: string, email?: string): Promise<LoyaltyProfile | null> {
    try {
      const url = `/loyalty/review-reward?orderCode=${encodeURIComponent(orderCode)}${email ? `&email=${encodeURIComponent(email)}` : ""}`;
      const res = await api.post<{ success: boolean; data: LoyaltyProfile }>(url);
      return res.data?.data || null;
    } catch (err) {
      console.error("Failed to award review reward:", err);
      return null;
    }
  },
};
