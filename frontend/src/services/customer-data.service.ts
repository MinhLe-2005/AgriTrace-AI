import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import type { FavoriteProduct } from "@/stores/wishlist-store";
import type { SavedAddress } from "@/stores/address-book-store";

type ApiPayload<T> = ApiResponse<T> | T;

export const customerDataService = {
  async getWishlist(): Promise<FavoriteProduct[]> {
    const { data } = await api.get<ApiPayload<FavoriteProduct[]>>("/users/me/wishlist", {
      skipErrorToast: true,
    } as never);
    return unpack(data) || [];
  },

  async toggleWishlist(product: Omit<FavoriteProduct, "addedAt">): Promise<{
    favorite: boolean;
    items: FavoriteProduct[];
  }> {
    const { data } = await api.post<ApiPayload<{ favorite: boolean; items: FavoriteProduct[] }>>(
      "/users/me/wishlist/toggle",
      {
        productId: product.id,
        name: product.name,
        price: product.price,
        oldPrice: product.oldPrice,
        unit: product.unit,
        farm: product.farm,
        origin: product.origin,
        cert: product.cert,
        image: product.image,
        batchCode: product.batchCode,
        stockLeft: product.stockLeft,
      }
    );
    return unpack(data);
  },

  async removeWishlistItem(productId: string): Promise<FavoriteProduct[]> {
    const { data } = await api.delete<ApiPayload<FavoriteProduct[]>>(
      `/users/me/wishlist/${encodeURIComponent(productId)}`
    );
    return unpack(data) || [];
  },

  async getAddresses(): Promise<SavedAddress[]> {
    const { data } = await api.get<ApiPayload<SavedAddress[]>>("/users/me/addresses", {
      skipErrorToast: true,
    } as never);
    return unpack(data) || [];
  },

  async addAddress(entry: Omit<SavedAddress, "id">): Promise<SavedAddress[]> {
    const { data } = await api.post<ApiPayload<SavedAddress[]>>("/users/me/addresses", entry);
    return unpack(data) || [];
  },

  async setDefaultAddress(id: string): Promise<SavedAddress[]> {
    const { data } = await api.patch<ApiPayload<SavedAddress[]>>(
      `/users/me/addresses/${encodeURIComponent(id)}/default`
    );
    return unpack(data) || [];
  },

  async removeAddress(id: string): Promise<SavedAddress[]> {
    const { data } = await api.delete<ApiPayload<SavedAddress[]>>(
      `/users/me/addresses/${encodeURIComponent(id)}`
    );
    return unpack(data) || [];
  },
};
