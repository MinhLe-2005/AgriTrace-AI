export type CampaignType = "harvest" | "seasonal" | "flash_sale" | "holiday" | "farmer_aid";

export interface CampaignItem {
  id: string;
  title: string;
  slug: string;
  type: CampaignType;
  typeLabel: string;
  typeColor: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  discountPercent: number; // e.g. 15 for 15%
  discountAmount?: number; // e.g. 15000
  targetType: "all" | "category" | "product";
  targetCategoryCodes?: string[];
  targetProductIds?: string[];
  targetProductNames?: string[];
  voucherCode?: string;
  bannerIcon?: string;
  badgeText?: string;
  description: string;
  fullContent?: string;
  active: boolean;
  createdAt: string;
}

export interface ProductCampaignDiscount {
  hasDiscount: boolean;
  discountPercent: number;
  discountedPrice: number;
  campaignTitle: string;
  campaignSlug: string;
  endDate: string;
  voucherCode?: string;
}

export function getCurrentISODate(): string {
  return new Date().toISOString().split("T")[0];
}

export function getCampaignStatusFromItem(camp: Pick<CampaignItem, "active" | "startDate" | "endDate">): "active" | "upcoming" | "expired" {
  if (!camp.active) return "expired";
  const today = getCurrentISODate();
  if (today < camp.startDate) return "upcoming";
  if (today > camp.endDate) return "expired";
  return "active";
}

export function filterActiveCampaigns(campaigns: CampaignItem[]): CampaignItem[] {
  const today = getCurrentISODate();
  return campaigns.filter((c) => c && c.active && today >= c.startDate && today <= c.endDate);
}

/**
 * Computes the highest active seasonal/campaign discount applicable to a product,
 * matching the storefront pricing logic across Homepage, /products, and AI endpoints.
 */
export function computeProductCampaignDiscount(
  campaigns: CampaignItem[],
  productId?: string,
  categoryCode?: string,
  productName?: string,
  originalPrice = 0
): ProductCampaignDiscount | null {
  const activeCampaigns = filterActiveCampaigns(campaigns);
  if (activeCampaigns.length === 0) return null;

  const cleanCat = (categoryCode || "").toLowerCase().replace(/[_-]/g, "");
  const cleanName = (productName || "").toLowerCase();

  let bestMatch: CampaignItem | null = null;
  for (const camp of activeCampaigns) {
    let matched = false;
    if (camp.targetType === "product") {
      if (productId && camp.targetProductIds?.some((id) => id.toLowerCase() === productId.toLowerCase())) {
        matched = true;
      }
      if (!matched && cleanName && camp.targetProductNames) {
        matched = camp.targetProductNames.some((keyword) => cleanName.includes(keyword.toLowerCase()));
      }
    } else if (camp.targetType === "category") {
      if (cleanCat && camp.targetCategoryCodes) {
        matched = camp.targetCategoryCodes.some((code) => {
          const c = code.toLowerCase().replace(/[_-]/g, "");
          return c === cleanCat || cleanCat.includes(c) || c.includes(cleanCat);
        });
      }
    } else if (camp.targetType === "all") {
      matched = true;
    }

    if (matched && (!bestMatch || camp.discountPercent > bestMatch.discountPercent)) {
      bestMatch = camp;
    }
  }

  if (!bestMatch) return null;

  const percent = bestMatch.discountPercent;
  const discountedPrice = Math.round((originalPrice * (100 - percent)) / 100);

  return {
    hasDiscount: true,
    discountPercent: percent,
    discountedPrice,
    campaignTitle: bestMatch.title,
    campaignSlug: bestMatch.slug,
    endDate: bestMatch.endDate,
    voucherCode: bestMatch.voucherCode,
  };
}

export function resolveStorefrontProductPrice(
  campaigns: CampaignItem[],
  product: { id?: string; categoryCode?: string; name?: string; price?: number; oldPrice?: number | null }
): { currentPrice: number; basePrice: number; discountPercent: number; discountInfo: ProductCampaignDiscount | null } {
  const rawPrice = Number(product.price ?? 0);
  const rawOld = Number(product.oldPrice ?? 0);
  const basePrice = rawOld > 0 ? rawOld : rawPrice;
  const discountInfo = computeProductCampaignDiscount(campaigns, product.id, product.categoryCode, product.name, basePrice);

  if (discountInfo && discountInfo.hasDiscount) {
    return {
      currentPrice: discountInfo.discountedPrice,
      basePrice,
      discountPercent: discountInfo.discountPercent,
      discountInfo,
    };
  }

  // Matches /products storefront rule: when no active campaign applies, full basePrice is shown.
  return {
    currentPrice: basePrice,
    basePrice,
    discountPercent: 0,
    discountInfo: null,
  };
}
