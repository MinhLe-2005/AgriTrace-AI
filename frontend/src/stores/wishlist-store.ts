import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "./auth-store";
import { customerDataService } from "@/services/customer-data.service";

export type FavoriteProduct = {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  unit: string;
  farm: string;
  origin?: string;
  cert?: string;
  image: string;
  batchCode?: string;
  stockLeft?: number;
  addedAt: string;
};

type WishlistStore = {
  activeOwnerId: string;
  favoritesByOwner: Record<string, FavoriteProduct[]>;
  items: FavoriteProduct[];

  syncUser: (ownerId?: string | null) => void;
  toggleFavorite: (product: Omit<FavoriteProduct, "addedAt">) => boolean;
  removeFavorite: (id: string) => void;
  isFavorite: (id: string) => boolean;
};

function resolveCurrentOwnerId(): string {
  if (typeof window === "undefined") return "guest";
  try {
    const user = useAuthStore.getState().user;
    if (user?.id) return `user:${user.id}`;
    if (user?.email) return `email:${user.email}`;
  } catch {
    // ignore
  }
  return "guest";
}

function hasAuthSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(useAuthStore.getState().accessToken);
  } catch {
    return false;
  }
}

export const useWishlistStore = create<WishlistStore>()(
  persist(
    (set, get) => ({
      activeOwnerId: "guest",
      favoritesByOwner: {},
      items: [],

      syncUser: (explicitOwnerId) => {
        const ownerId = explicitOwnerId || resolveCurrentOwnerId();
        const currentOwner = get().activeOwnerId;
        const currentMap = get().favoritesByOwner;
        if (ownerId !== currentOwner || get().items !== (currentMap[ownerId] || [])) {
          set({
            activeOwnerId: ownerId,
            items: currentMap[ownerId] || [],
          });
        }
        if (ownerId !== "guest" && hasAuthSession()) {
          void customerDataService
            .getWishlist()
            .then((remoteItems) => {
              if (!Array.isArray(remoteItems)) return;
              const currentLocal = get().favoritesByOwner[ownerId] || [];
              if (remoteItems.length === 0 && currentLocal.length > 0) {
                // One-time backfill if browser already had local favorites before DB sync
                Promise.all(currentLocal.map((item) => customerDataService.toggleWishlist(item).catch(() => null))).then(
                  () => {
                    void customerDataService
                      .getWishlist()
                      .then((synced) => {
                        set((state) => ({
                          activeOwnerId: ownerId,
                          items: synced,
                          favoritesByOwner: { ...state.favoritesByOwner, [ownerId]: synced },
                        }));
                      })
                      .catch(() => {});
                  }
                );
                return;
              }
              set((state) => ({
                activeOwnerId: ownerId,
                items: remoteItems,
                favoritesByOwner: {
                  ...state.favoritesByOwner,
                  [ownerId]: remoteItems,
                },
              }));
            })
            .catch(() => {});
        }
      },

      toggleFavorite: (product) => {
        const owner = resolveCurrentOwnerId();
        const current = get().favoritesByOwner[owner] || [];
        const exists = current.some((p) => p.id === product.id);
        const nextItems = exists
          ? current.filter((p) => p.id !== product.id)
          : [{ ...product, addedAt: new Date().toISOString() }, ...current];

        set((state) => ({
          activeOwnerId: owner,
          items: nextItems,
          favoritesByOwner: {
            ...state.favoritesByOwner,
            [owner]: nextItems,
          },
        }));

        if (owner !== "guest" && hasAuthSession()) {
          void customerDataService
            .toggleWishlist(product)
            .then((res) => {
              if (!Array.isArray(res?.items)) return;
              set((state) => ({
                activeOwnerId: owner,
                items: res.items,
                favoritesByOwner: {
                  ...state.favoritesByOwner,
                  [owner]: res.items,
                },
              }));
            })
            .catch(() => {});
        }
        return !exists;
      },

      removeFavorite: (id) => {
        const owner = resolveCurrentOwnerId();
        set((state) => {
          const current = state.favoritesByOwner[owner] || [];
          const nextItems = current.filter((p) => p.id !== id);
          return {
            activeOwnerId: owner,
            items: nextItems,
            favoritesByOwner: {
              ...state.favoritesByOwner,
              [owner]: nextItems,
            },
          };
        });
        if (owner !== "guest" && hasAuthSession()) {
          void customerDataService
            .removeWishlistItem(id)
            .then((remoteItems) => {
              set((state) => ({
                activeOwnerId: owner,
                items: remoteItems,
                favoritesByOwner: {
                  ...state.favoritesByOwner,
                  [owner]: remoteItems,
                },
              }));
            })
            .catch(() => {});
        }
      },

      isFavorite: (id) => {
        const owner = resolveCurrentOwnerId();
        const list = get().favoritesByOwner[owner] || get().items || [];
        return list.some((p) => p.id === id);
      },
    }),
    {
      name: "agritrace-wishlist-storage",
      partialize: (state) => ({
        favoritesByOwner: state.favoritesByOwner,
      }),
    }
  )
);
