import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "./auth-store";
import { customerDataService } from "@/services/customer-data.service";

export type SavedAddress = {
  id: string;
  label: string;
  receiverName: string;
  receiverPhone: string;
  address: string;
  isDefault: boolean;
};

type AddressBookStore = {
  activeOwnerId: string;
  addressesByOwner: Record<string, SavedAddress[]>;
  addresses: SavedAddress[];

  syncUser: (ownerId?: string | null) => void;
  addAddress: (entry: Omit<SavedAddress, "id">) => SavedAddress;
  removeAddress: (id: string) => void;
  setDefaultAddress: (id: string) => void;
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

export const useAddressBookStore = create<AddressBookStore>()(
  persist(
    (set, get) => ({
      activeOwnerId: "guest",
      addressesByOwner: {},
      addresses: [],

      syncUser: (explicitOwnerId) => {
        const ownerId = explicitOwnerId || resolveCurrentOwnerId();
        const currentOwner = get().activeOwnerId;
        const map = get().addressesByOwner;
        if (ownerId !== currentOwner || get().addresses !== (map[ownerId] || [])) {
          set({
            activeOwnerId: ownerId,
            addresses: map[ownerId] || [],
          });
        }
        if (ownerId !== "guest" && hasAuthSession()) {
          void customerDataService
            .getAddresses()
            .then((remoteList) => {
              if (!Array.isArray(remoteList)) return;
              const currentLocal = get().addressesByOwner[ownerId] || [];
              if (remoteList.length === 0 && currentLocal.length > 0) {
                Promise.all(
                  currentLocal.map((entry) =>
                    customerDataService
                      .addAddress({
                        label: entry.label,
                        receiverName: entry.receiverName,
                        receiverPhone: entry.receiverPhone,
                        address: entry.address,
                        isDefault: entry.isDefault,
                      })
                      .catch(() => null)
                  )
                ).then(() => {
                  void customerDataService
                    .getAddresses()
                    .then((synced) => {
                      set((state) => ({
                        activeOwnerId: ownerId,
                        addresses: synced,
                        addressesByOwner: { ...state.addressesByOwner, [ownerId]: synced },
                      }));
                    })
                    .catch(() => {});
                });
                return;
              }
              set((state) => ({
                activeOwnerId: ownerId,
                addresses: remoteList,
                addressesByOwner: {
                  ...state.addressesByOwner,
                  [ownerId]: remoteList,
                },
              }));
            })
            .catch(() => {});
        }
      },

      addAddress: (entry) => {
        const owner = resolveCurrentOwnerId();
        const current = get().addressesByOwner[owner] || [];
        const created: SavedAddress = {
          ...entry,
          id: `addr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          isDefault: current.length === 0 ? true : entry.isDefault,
        };
        const updated = (created.isDefault
          ? current.map((a) => ({ ...a, isDefault: false }))
          : current
        ).concat(created);

        set((state) => ({
          activeOwnerId: owner,
          addresses: updated,
          addressesByOwner: {
            ...state.addressesByOwner,
            [owner]: updated,
          },
        }));

        if (owner !== "guest" && hasAuthSession()) {
          void customerDataService
            .addAddress(entry)
            .then((remoteList) => {
              set((state) => ({
                activeOwnerId: owner,
                addresses: remoteList,
                addressesByOwner: {
                  ...state.addressesByOwner,
                  [owner]: remoteList,
                },
              }));
            })
            .catch(() => {});
        }
        return created;
      },

      removeAddress: (id) => {
        const owner = resolveCurrentOwnerId();
        set((state) => {
          const current = state.addressesByOwner[owner] || [];
          let remaining = current.filter((a) => a.id !== id);
          if (remaining.length > 0 && !remaining.some((a) => a.isDefault)) {
            remaining = remaining.map((a, idx) => (idx === 0 ? { ...a, isDefault: true } : a));
          }
          return {
            activeOwnerId: owner,
            addresses: remaining,
            addressesByOwner: {
              ...state.addressesByOwner,
              [owner]: remaining,
            },
          };
        });
        if (owner !== "guest" && hasAuthSession() && !id.startsWith("addr-")) {
          void customerDataService
            .removeAddress(id)
            .then((remoteList) => {
              set((state) => ({
                activeOwnerId: owner,
                addresses: remoteList,
                addressesByOwner: {
                  ...state.addressesByOwner,
                  [owner]: remoteList,
                },
              }));
            })
            .catch(() => {});
        }
      },

      setDefaultAddress: (id) => {
        const owner = resolveCurrentOwnerId();
        set((state) => {
          const current = state.addressesByOwner[owner] || [];
          const nextList = current.map((a) => ({ ...a, isDefault: a.id === id }));
          return {
            activeOwnerId: owner,
            addresses: nextList,
            addressesByOwner: {
              ...state.addressesByOwner,
              [owner]: nextList,
            },
          };
        });
        if (owner !== "guest" && hasAuthSession() && !id.startsWith("addr-")) {
          void customerDataService
            .setDefaultAddress(id)
            .then((remoteList) => {
              set((state) => ({
                activeOwnerId: owner,
                addresses: remoteList,
                addressesByOwner: {
                  ...state.addressesByOwner,
                  [owner]: remoteList,
                },
              }));
            })
            .catch(() => {});
        }
      },
    }),
    {
      name: "agritrace-address-book-storage",
      partialize: (state) => ({
        addressesByOwner: state.addressesByOwner,
      }),
    }
  )
);
