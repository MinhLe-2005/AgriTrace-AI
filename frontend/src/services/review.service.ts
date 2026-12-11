import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";

export type ApiReview = {
  id: number;
  orderCode: string;
  productName: string;
  userEmail: string;
  userName: string;
  rating: number;
  comment?: string;
  likesCount?: number;
  reply?: string;
  replyAuthor?: string;
  repliedAt?: string;
  createdAt: string;
};

type ApiPayload<T> = ApiResponse<T> | T;

function payload<T>(value: ApiPayload<T>): T {
  return unpack(value);
}

export const reviewService = {
  async getProductReviews(productName: string): Promise<ApiReview[]> {
    const { data } = await api.get<ApiPayload<ApiReview[]>>(`/reviews/product/${encodeURIComponent(productName)}`);
    return payload(data);
  },

  async getAllReviews(): Promise<ApiReview[]> {
    const { data } = await api.get<ApiPayload<ApiReview[]>>("/reviews/all");
    return payload(data);
  },

  async getOrderReviews(orderCode: string): Promise<ApiReview[]> {
    const { data } = await api.get<ApiPayload<ApiReview[]>>(`/reviews/order/${encodeURIComponent(orderCode)}`);
    return payload(data);
  },

  async getMyReviews(email?: string): Promise<ApiReview[]> {
    const { data } = await api.get<ApiPayload<ApiReview[]>>("/reviews/my", {
      params: email ? { email } : undefined,
    });
    return payload(data);
  },

  async createReview(input: {
    orderCode: string;
    productName: string;
    rating: number;
    comment?: string;
  }): Promise<ApiReview> {
    const result = await this.createReviewWithResult(input);
    return result.review;
  },

  async createReviewWithResult(input: {
    orderCode: string;
    productName: string;
    rating: number;
    comment?: string;
  }): Promise<{ review: ApiReview; message: string; pointsAwardedNow: boolean }> {
    const { data } = await api.post<ApiPayload<ApiReview>>("/reviews", input);
    const review = payload(data);
    const message =
      data && typeof data === "object" && "message" in data && typeof data.message === "string"
        ? data.message
        : "";
    const pointsAwardedNow = /\+20\s*điểm/i.test(message);
    return { review, message, pointsAwardedNow };
  },

  async getLikedReviewIds(email?: string): Promise<number[]> {
    const { data } = await api.get<ApiPayload<number[]>>("/reviews/liked-ids", {
      params: email ? { email } : undefined,
      skipErrorToast: true,
    } as never);
    return payload(data) || [];
  },

  async likeReview(id: number, email?: string): Promise<ApiReview> {
    const { data } = await api.post<ApiPayload<ApiReview>>(`/reviews/${id}/like`, null, {
      params: email ? { email } : undefined,
    });
    return payload(data);
  },

  async unlikeReview(id: number, email?: string): Promise<ApiReview> {
    const { data } = await api.post<ApiPayload<ApiReview>>(`/reviews/${id}/unlike`, null, {
      params: email ? { email } : undefined,
    });
    return payload(data);
  },

  async replyReview(id: number, reply: string, replyAuthor?: string): Promise<ApiReview> {
    const { data } = await api.post<ApiPayload<ApiReview>>(`/reviews/${id}/reply`, { reply, replyAuthor });
    return payload(data);
  },

  async deleteReview(id: number): Promise<void> {
    await api.delete(`/reviews/${id}`);
  },
};
