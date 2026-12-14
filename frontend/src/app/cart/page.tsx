"use client";

import { ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, CreditCard, MapPin, Minus, Phone, Plus, ShieldCheck, ShoppingBag, Sparkles, Trash2, Truck, User } from "lucide-react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useState, useEffect, useRef, Suspense } from "react";
import {
  computePaymentRemainingSeconds,
  formatPaymentHoldClock,
  PAYMENT_HOLD_SECONDS,
} from "@/lib/payment-hold";
import { catalogService, type ApiVoucher } from "@/services/catalog.service";
import { ShopeeVoucherPicker } from "@/components/cart/shopee-voucher-picker";
import { evaluateVoucher, type EvaluatedVoucher, type VoucherCategory } from "@/lib/voucher-rules";
import { StockOverflowModal, type StockOverflowPrompt } from "@/components/cart/stock-overflow-modal";
import { loyaltyService } from "@/services/loyalty.service";
import { calculateAgriClubPoints } from "@/lib/loyalty-points";
import { paymentService, type PaymentLinkResponse } from "@/services/payment.service";
import { useAuthStore } from "@/stores/auth-store";
import { useCartStore } from "@/stores/cart-store";
import { useAddressBookStore } from "@/stores/address-book-store";
import { useNotificationStore } from "@/stores/notification-store";
import { toast } from "@/stores/toast-store";
import { cn } from "@/utils/cn";

type VoucherOption = {
  code: string;
  title: string;
  discount: number;
  type: "freeship" | "discount";
  minOrder: number;
};

function CartContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuthStore();
  const { items, updateQty, removeItem, clearCart, getSubtotal } = useCartStore();
  const { addresses, syncUser: syncAddressBook, addAddress } = useAddressBookStore();
  const { addNotification } = useNotificationStore();
  const [hasMounted, setHasMounted] = useState(false);
  const [stockById, setStockById] = useState<Record<string, number>>({});
  const [stockOverflowPrompt, setStockOverflowPrompt] = useState<StockOverflowPrompt | null>(null);

  useEffect(() => {
    setHasMounted(true);
    catalogService
      .getProducts()
      .then((list) => {
        const map: Record<string, number> = {};
        for (const p of list || []) {
          map[p.id] = p.stockLeft ?? 0;
        }
        setStockById(map);
      })
      .catch(() => {});
  }, []);

  // Sync isolated cart & address book whenever logged in user changes or logs out
  useEffect(() => {
    const owner = user?.id ? `user:${user.id}` : user?.email ? `email:${user.email}` : "guest";
    useCartStore.getState().syncUser(owner);
    syncAddressBook(owner);
  }, [user?.id, user?.email, syncAddressBook]);

  const stepParam = searchParams.get("step");
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(() => {
    if (stepParam === "2") return 2;
    if (stepParam === "3") return 3;
    return 1;
  });

  useEffect(() => {
    if (stepParam === "2") setCurrentStep(2);
    else if (stepParam === "3") setCurrentStep(3);
  }, [stepParam]);

  // Shipping & Receiver info (Step 2)
  const [receiverName, setReceiverName] = useState(user?.name || "");
  const [receiverPhone, setReceiverPhone] = useState(user?.phone || "");
  const [receiverAddress, setReceiverAddress] = useState(user?.address || "");
  const hasAutoFilledAddressRef = useRef(false);

  useEffect(() => {
    hasAutoFilledAddressRef.current = false;
  }, [user?.id, user?.email]);

  useEffect(() => {
    const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];
    if (defaultAddr && !hasAutoFilledAddressRef.current) {
      hasAutoFilledAddressRef.current = true;
      setReceiverName((prev) => (!prev || prev === (user?.name || "") ? defaultAddr.receiverName : prev));
      setReceiverPhone((prev) => (!prev || prev === (user?.phone || "") ? defaultAddr.receiverPhone : prev));
      setReceiverAddress((prev) => (!prev || prev === (user?.address || "") ? defaultAddr.address : prev));
      return;
    }
    if (user) {
      setReceiverName((prev) => prev || user.name || "");
      setReceiverPhone((prev) => prev || user.phone || "");
      setReceiverAddress((prev) => prev || user.address || "");
    }
  }, [addresses, user]);
  const [deliverySlot, setDeliverySlot] = useState("all_day");
  const [deliveryNote, setDeliveryNote] = useState("Gọi điện trước khi giao 15 phút.");

  const deliverySlotMap: Record<string, string> = {
    all_day: "Bất kỳ lúc nào (Thuận tiện giao sớm)",
    office_hours: "Chỉ nhận giờ hành chính (08:00 - 17:00)",
    after_hours: "Nhận ngoài giờ hành chính (Sau 17:30)",
  };

  // Payment method (Step 3) - Default payOS as recommended
  const [paymentMethod, setPaymentMethod] = useState<"payos" | "cod">("payos");
  const [payosData, setPayosData] = useState<PaymentLinkResponse | null>(null);
  const [showPayosModal, setShowPayosModal] = useState(false);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(1800); // 30 minutes = 1800s
  const subtotal = getSubtotal();
  const [usedVoucherCodes, setUsedVoucherCodes] = useState<string[]>([]);
  const [apiVouchers, setApiVouchers] = useState<ApiVoucher[]>([]);
  const [userTier, setUserTier] = useState<string>("BRONZE");
  const [firstOrderEligible, setFirstOrderEligible] = useState<boolean>(true);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [isValidatingVoucher, setIsValidatingVoucher] = useState(false);
  const [pointsMultiplier, setPointsMultiplier] = useState<number>(1.0);

  useEffect(() => {
    const email = user?.email || undefined;
    Promise.all([
      catalogService.getVoucherEligibility(email).catch(() => null),
      catalogService.getWalletVouchers(email).catch(() => []),
      catalogService.getVouchers(email).catch(() => []),
      loyaltyService.getLoyaltyMe(email).catch(() => null),
    ]).then(([elig, wallet, activeVouchers, loyalty]) => {
      if (elig) {
        setUsedVoucherCodes(elig.usedCodes || []);
        setUserTier(elig.userTier || "BRONZE");
        setFirstOrderEligible(Boolean(elig.firstOrderEligible));
      } else if (email) {
        catalogService.getUsedVouchers(email).then(setUsedVoucherCodes).catch(() => {});
      }
      if (loyalty?.pointsMultiplier) {
        setPointsMultiplier(loyalty.pointsMultiplier);
      }
      if (loyalty?.tier && !elig?.userTier) {
        setUserTier(loyalty.tier);
      }
      const liveMerged = [...(wallet || []), ...(activeVouchers || [])];
      const map = new Map<string, ApiVoucher>();
      liveMerged.forEach((av) => {
        if (av && av.code) {
          map.set(av.code.toUpperCase(), av);
        }
      });
      setApiVouchers(Array.from(map.values()));
    });
  }, [user?.email]);

  useEffect(() => {
    if (!showPayosModal) return;
    const syncRemaining = () => {
      setHoldSecondsLeft((prev) =>
        payosData?.expiredAt
          ? computePaymentRemainingSeconds(null, payosData.expiredAt)
          : prev > 0
          ? prev - 1
          : 0
      );
    };
    if (payosData?.expiredAt) {
      setHoldSecondsLeft(computePaymentRemainingSeconds(null, payosData.expiredAt));
    }
    const timer = setInterval(syncRemaining, 1000);
    return () => clearInterval(timer);
  }, [showPayosModal, payosData?.expiredAt]);

  function formatCountdown(sec: number) {
    return formatPaymentHoldClock(sec);
  }

  // Voucher - Hỗ trợ áp dụng đồng thời tối đa 1 voucher giảm giá và 1 voucher freeship
  const [selectedDiscountVoucher, setSelectedDiscountVoucher] = useState<VoucherOption | null>(null);
  const [selectedFreeshipVoucher, setSelectedFreeshipVoucher] = useState<VoucherOption | null>(null);
  const selectedVoucher = selectedDiscountVoucher || selectedFreeshipVoucher;

  // Re-evaluate already selected vouchers ONLY while customer is still editing Step 1
  useEffect(() => {
    if (showPayosModal || currentStep !== 1) return;
    const itemsSnap = items.map((it) => ({ cert: it.cert, subtotal: it.price * it.qty }));
    const ctx = {
      subtotal,
      shippingFee: items.length > 0 ? 25000 : 0,
      items: itemsSnap,
      userTier,
      firstOrderEligible,
      usedCodes: usedVoucherCodes,
    };

    if (selectedDiscountVoucher) {
      const found = apiVouchers.find((v) => v.code.toUpperCase() === selectedDiscountVoucher.code.toUpperCase());
      if (found) {
        const ev = evaluateVoucher(found, ctx);
        if (!ev.eligible) {
          setSelectedDiscountVoucher(null);
          toast.info(`Đã tự động gỡ mã ${ev.code}: ${ev.reasonText}`);
        } else if (ev.estimatedDiscount !== selectedDiscountVoucher.discount) {
          setSelectedDiscountVoucher((prev) => (prev ? { ...prev, discount: ev.estimatedDiscount } : null));
        }
      }
    }
    if (selectedFreeshipVoucher) {
      const found = apiVouchers.find((v) => v.code.toUpperCase() === selectedFreeshipVoucher.code.toUpperCase());
      if (found) {
        const ev = evaluateVoucher(found, ctx);
        if (!ev.eligible) {
          setSelectedFreeshipVoucher(null);
          toast.info(`Đã tự động gỡ mã ${ev.code}: ${ev.reasonText}`);
        }
      }
    }
  }, [items, subtotal, currentStep, showPayosModal, apiVouchers, userTier, firstOrderEligible, usedVoucherCodes, selectedDiscountVoucher, selectedFreeshipVoucher]);

  // Completed order info
  const [completedOrderId, setCompletedOrderId] = useState("AGRI-8849");
  const expiredCartOrderHandledRef = useRef<string | null>(null);

  // Auto-cancel unpaid QR order when 30-minute timer reaches 00:00
  useEffect(() => {
    if (!showPayosModal || !completedOrderId || paymentMethod !== "payos" || holdSecondsLeft > 0) return;
    if (expiredCartOrderHandledRef.current === completedOrderId) return;
    expiredCartOrderHandledRef.current = completedOrderId;

    (async () => {
      try {
        const res = await paymentService.checkPaymentStatus(completedOrderId);
        if (res?.status === "PAID") {
          setShowPayosModal(false);
          clearCart();
          router.push(`/dashboard/customer?tab=orders&order=${completedOrderId}`);
          return;
        }
        await catalogService.cancelOrder(
          completedOrderId,
          "Tự động hủy đơn do quá hạn thanh toán QR 30 phút",
          receiverPhone
        );
      } catch {
        // Backend scheduler also cancels overdue orders
      } finally {
        const targetEmail = user?.email || "customer@gmail.com";
        const voucherCodesText = [selectedDiscountVoucher?.code, selectedFreeshipVoucher?.code]
          .filter(Boolean)
          .join(" + ");
        if (voucherCodesText) {
          catalogService.unmarkVoucherUsedLocal(targetEmail, voucherCodesText);
        }
        catalogService.getUsedVouchers(targetEmail).then(setUsedVoucherCodes).catch(() => {});
      }
    })();
  }, [showPayosModal, completedOrderId, paymentMethod, holdSecondsLeft, receiverPhone, user?.email, selectedDiscountVoucher?.code, selectedFreeshipVoucher?.code, clearCart, router]);

  // Real-time automatic payment confirmation polling (Auto detect when money arrives)
  useEffect(() => {
    if (!showPayosModal || !completedOrderId || paymentMethod !== "payos" || holdSecondsLeft <= 0) return;
    const interval = setInterval(async () => {
      try {
        const res = await paymentService.checkPaymentStatus(completedOrderId);
        if (res && res.status === "PAID") {
          clearInterval(interval);
          addNotification({
            id: `notif-paid-${completedOrderId}`,
            title: `✅ Thanh toán VietQR thành công đơn #${completedOrderId}`,
            message: `Hệ thống đã nhận chuyển khoản cho đơn #${completedOrderId}. Đơn hàng đã chuyển sang Chờ đóng gói kho lạnh!`,
            type: "order",
            link: `/dashboard/customer?tab=orders&order=${completedOrderId}`,
          });
          addNotification({
            id: `notif-points-${completedOrderId}`,
            title: `🎁 Tích điểm thành công: +${pointsEarned} điểm AgriClub!`,
            message: `Chúc mừng! Bạn vừa được cộng +${pointsEarned} điểm thưởng từ đơn #${completedOrderId} vào Ví Hội Viên AgriClub!`,
            type: "voucher",
            link: `/dashboard/customer?tab=points`,
          });
          toast.success(`Ting ting! Đã nhận chuyển khoản VietQR & cộng +${pointsEarned} điểm AgriClub!`);
          setShowPayosModal(false);
          clearCart();
          router.push(`/dashboard/customer?tab=orders&order=${completedOrderId}`);
        }
      } catch {
        // ignore polling errors
      }
    }, 2000);

    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPayosModal, completedOrderId, clearCart, router, addNotification]);

  const baseShippingFee = items.length > 0 ? 25000 : 0;
  const isFreeship = !!selectedFreeshipVoucher;
  const voucherDiscount = (selectedDiscountVoucher ? selectedDiscountVoucher.discount : 0) + (isFreeship ? baseShippingFee : 0);
  const shippingFee = isFreeship ? 0 : baseShippingFee;
  const total = Math.max(0, subtotal + (isFreeship ? 0 : baseShippingFee) - (selectedDiscountVoucher ? selectedDiscountVoucher.discount : 0));
  const pointsEarned = calculateAgriClubPoints(subtotal, pointsMultiplier);

  async function applyVoucherCode(rawCode: string, eligibleSubForVoucher?: number) {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;

    if (usedVoucherCodes.includes(clean)) {
      const msg = `Mỗi tài khoản chỉ được sử dụng mã [${clean}] 1 lần duy nhất. Bạn đã dùng mã này ở đơn trước.`;
      setVoucherError(msg);
      toast.error(msg);
      return;
    }

    setIsValidatingVoucher(true);
    setVoucherError(null);
    const certList = Array.from(new Set(items.map((it) => it.cert).filter(Boolean))).join(",");

    try {
      const res = await catalogService.validateVoucher({
        code: clean,
        subtotal,
        email: user?.email || "customer@gmail.com",
        certs: certList || undefined,
        eligibleSubtotal: eligibleSubForVoucher && eligibleSubForVoucher > 0 ? eligibleSubForVoucher : subtotal,
      });

      if (!res.valid) {
        setVoucherError(res.message);
        toast.error(res.message);
        return;
      }

      if (res.type === "freeship") {
        setSelectedFreeshipVoucher({
          code: res.code,
          title: `Miễn Phí Vận Chuyển ${res.code}`,
          discount: res.discount || 25000,
          type: "freeship",
          minOrder: res.minOrder || 0,
        });
      } else {
        setSelectedDiscountVoucher({
          code: res.code,
          title: `Mã Giảm Giá ${res.code}`,
          discount: res.discount || 0,
          type: "discount",
          minOrder: res.minOrder || 0,
        });
      }
      setVoucherError(null);
      toast.success(res.message);
    } catch {
      const msg = "Không thể xác thực mã giảm giá. Vui lòng thử lại!";
      setVoucherError(msg);
      toast.error(msg);
    } finally {
      setIsValidatingVoucher(false);
    }
  }

  async function handleSelectPickerVoucher(ev: EvaluatedVoucher) {
    if (ev.category === "freeship" && selectedFreeshipVoucher?.code === ev.code) {
      setSelectedFreeshipVoucher(null);
      setVoucherError(null);
      toast.info(`Đã bỏ áp dụng mã ${ev.code}`);
      return;
    }
    if (ev.category === "discount" && selectedDiscountVoucher?.code === ev.code) {
      setSelectedDiscountVoucher(null);
      setVoucherError(null);
      toast.info(`Đã bỏ áp dụng mã ${ev.code}`);
      return;
    }
    await applyVoucherCode(ev.code, ev.eligibleSubtotal);
  }

  function handleRemoveVoucherCategory(category: VoucherCategory) {
    if (category === "freeship") {
      setSelectedFreeshipVoucher(null);
      toast.info("Đã bỏ mã miễn phí vận chuyển.");
    } else {
      setSelectedDiscountVoucher(null);
      toast.info("Đã bỏ mã giảm giá.");
    }
    setVoucherError(null);
  }

  function handleProceedToStep2() {
    if (items.length === 0) {
      toast.error("Giỏ hàng của bạn đang trống! Vui lòng chọn nông sản trước.");
      return;
    }
    if (!user) {
      if (typeof window !== "undefined") {
        sessionStorage.setItem("agri_post_login_redirect", "/cart");
      }
      toast.info("Vui lòng đăng nhập tài khoản để tiến hành đặt hàng, áp dụng Voucher và tích điểm AgriClub!");
      router.push("/login");
      return;
    }
    setCurrentStep(2);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleProceedToStep3() {
    if (!receiverName.trim() || !receiverPhone.trim() || !receiverAddress.trim()) {
      toast.error("Vui lòng điền đầy đủ họ tên, số điện thoại và địa chỉ nhận hàng.");
      return;
    }
    setCurrentStep(3);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleFinalSubmitOrder() {
    // Kiểm tra tồn kho thực tế trước khi tạo đơn hàng
    try {
      const freshList = await catalogService.getProducts();
      const freshMap: Record<string, number> = {};
      for (const p of freshList || []) {
        freshMap[p.id] = p.stockLeft ?? 0;
      }
      setStockById(freshMap);
      const overflowItem = items.find((it) => freshMap[it.id] !== undefined && it.qty > freshMap[it.id]);
      if (overflowItem) {
        const available = Math.max(0, freshMap[overflowItem.id] ?? 0);
        setStockOverflowPrompt({
          productName: overflowItem.name,
          unit: overflowItem.unit || "kg",
          requestedQty: overflowItem.qty,
          availableQty: available,
          onBuyRemaining: () => {
            if (available > 0) {
              updateQty(overflowItem.id, available - overflowItem.qty);
            } else {
              removeItem(overflowItem.id);
            }
            setStockOverflowPrompt(null);
            setCurrentStep(1);
          },
          onCancelSwitch: () => {
            removeItem(overflowItem.id);
            setStockOverflowPrompt(null);
            router.push("/products");
          },
        });
        return;
      }
    } catch {
      // Nếu không tải được danh sách tồn kho mới, backend vẫn kiểm tra lần cuối khi tạo đơn
    }

    try {
      const appliedVouchers = [
        selectedDiscountVoucher ? `${selectedDiscountVoucher.code} (-${selectedDiscountVoucher.discount.toLocaleString("vi-VN")}đ)` : null,
        selectedFreeshipVoucher ? `${selectedFreeshipVoucher.code} (Freeship)` : null,
      ].filter(Boolean).join(" + ");

      const orderPayload = {
        userEmail: user?.email || "customer@gmail.com",
        receiverName,
        receiverPhone,
        receiverAddress,
        deliverySlot: deliverySlotMap[deliverySlot] || "Bất kỳ lúc nào",
        deliveryNote,
        paymentMethod: paymentMethod.toUpperCase(),
        voucherUsed: appliedVouchers || undefined,
        subtotal,
        shippingFee,
        discount: voucherDiscount,
        total,
        pointsAwarded: pointsEarned,
        lotCode: items.length && items.every(item => item.batchCode === items[0].batchCode) ? items[0].batchCode || undefined : undefined,
        items: items.map((it) => ({
          productId: it.id,
          name: it.name,
          origin: it.farm,
          cert: it.cert,
          qty: `${it.qty} ${it.unit}`,
          price: it.price * it.qty,
          image: it.image,
        })),
      };

      const res = await catalogService.createOrder(orderPayload);
      const code = res.orderCode;
      setCompletedOrderId(code);

      if (appliedVouchers) {
        catalogService.markVoucherUsedLocal(user?.email || "customer@gmail.com", appliedVouchers);
        const newUsed = [...usedVoucherCodes];
        if (selectedDiscountVoucher) newUsed.push(selectedDiscountVoucher.code.toUpperCase());
        if (selectedFreeshipVoucher) newUsed.push(selectedFreeshipVoucher.code.toUpperCase());
        setUsedVoucherCodes(Array.from(new Set(newUsed)));
      }

      try {
        sessionStorage.setItem(`agri-order-phone:${code}`, receiverPhone);
      } catch {
        /* ignore */
      }

      if (paymentMethod === "payos") {
        setHoldSecondsLeft(PAYMENT_HOLD_SECONDS);
        addNotification({
          id: `notif-pending-${code}`,
          title: `⏳ Đơn #${code} đang chờ thanh toán (Giữ hàng 30 phút)`,
          message: `Kho lạnh đang giữ tạm ${items.length} món nông sản trong 30 phút cho đơn #${code}. Vui lòng quét VietQR (${total.toLocaleString("vi-VN")}đ) để xuất kho!`,
          type: "order",
          link: `/dashboard/customer?tab=orders&order=${code}`,
        });
        try {
          const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
          const payLink = await paymentService.createPayOSPaymentLink(
            code,
            `${origin}/checkout/success?orderCode=${code}`,
            `${origin}/checkout/cancel?orderCode=${code}`
          );
          setPayosData(payLink);
          setShowPayosModal(true);
          return;
        } catch {
          toast.error("Chưa lấy được liên kết payOS. Đơn vẫn chờ thanh toán.");
          clearCart();
          router.push(`/dashboard/customer?tab=orders&order=${code}`);
          return;
        }
      }

      addNotification({
        id: `notif-cod-${code}`,
        title: `📦 Đặt đơn COD #${code} thành công`,
        message: `Đơn hàng #${code} (${total.toLocaleString("vi-VN")}đ) đã chuyển xuống kho lạnh đóng gói. Thanh toán tiền mặt khi nhận hàng.`,
        type: "order",
        link: `/dashboard/customer?tab=orders&order=${code}`,
      });
      clearCart();
      toast.success(`Đặt hàng thành công! Đang chuyển đến chi tiết đơn #${code}...`);
      router.push(`/dashboard/customer?tab=orders&order=${code}`);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Không thể tạo đơn hàng. Vui lòng kiểm tra lại.";
      toast.error(errMsg);
    }
  }

  if (!hasMounted) {
    return (
      <div className="bg-[#FBF9F5] text-[#16261E] min-h-screen py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 p-12 text-center text-xs text-gray-400">
          Đang tải giỏ hàng...
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FBF9F5] text-[#16261E] min-h-screen py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-xs text-stone-500">
          <Link href="/" className="hover:text-[#166534] transition-colors">
            Trang chủ
          </Link>
          <span>/</span>
          <Link href="/products" className="hover:text-[#166534] transition-colors">
            Nông sản sạch
          </Link>
          <span>/</span>
          <span className="font-semibold text-[#16261E]">Đặt hàng & Thanh toán</span>
        </div>

        {/* ── 3-Step Checkout Stepper Header ── */}
        {currentStep !== 4 && (
          <div className="bento-card p-4 sm:p-6">
            <div className="flex items-center justify-between max-w-3xl mx-auto relative">
              {/* Stepper Connect Bar */}
              <div className="absolute left-8 right-8 top-1/2 -translate-y-1/2 h-1 bg-[#E4DFD5] z-0">
                <div
                  className="h-full bg-[#166534] transition-all duration-500"
                  style={{
                    width: currentStep === 1 ? "0%" : currentStep === 2 ? "50%" : "100%",
                  }}
                />
              </div>

              {/* Step 1 Pill */}
              <button
                onClick={() => setCurrentStep(1)}
                className="relative z-10 flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
              >
                <div
                  className={cn(
                    "w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center font-mono font-bold text-xs sm:text-sm transition-all shadow-xs",
                    currentStep === 1
                      ? "bg-[#16261E] text-amber-300 ring-4 ring-[#F3EFE6]"
                      : currentStep > 1
                      ? "bg-[#166534] text-white"
                      : "bg-[#F3EFE6] text-stone-400 border border-[#E4DFD5]"
                  )}
                >
                  {currentStep > 1 ? <Check size={16} /> : "01"}
                </div>
                <span
                  className={cn(
                    "text-xs font-bold transition-colors whitespace-nowrap",
                    currentStep === 1 ? "text-[#16261E]" : "text-stone-500"
                  )}
                >
                  1. Giỏ Hàng
                </span>
              </button>

              {/* Step 2 Pill */}
              <button
                onClick={() => {
                  if (items.length > 0) setCurrentStep(2);
                }}
                disabled={items.length === 0}
                className="relative z-10 flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
              >
                <div
                  className={cn(
                    "w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center font-mono font-bold text-xs sm:text-sm transition-all shadow-xs",
                    currentStep === 2
                      ? "bg-[#16261E] text-amber-300 ring-4 ring-[#F3EFE6]"
                      : currentStep > 2
                      ? "bg-[#166534] text-white"
                      : "bg-[#F3EFE6] text-stone-400 border border-[#E4DFD5]"
                  )}
                >
                  {currentStep > 2 ? <Check size={16} /> : "02"}
                </div>
                <span
                  className={cn(
                    "text-xs font-bold transition-colors whitespace-nowrap",
                    currentStep === 2 ? "text-[#16261E]" : "text-stone-500"
                  )}
                >
                  2. Giao Hàng & Xe Lạnh
                </span>
              </button>

              {/* Step 3 Pill */}
              <button
                onClick={() => {
                  if (items.length > 0 && receiverAddress) setCurrentStep(3);
                }}
                disabled={items.length === 0}
                className="relative z-10 flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
              >
                <div
                  className={cn(
                    "w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center font-bold text-xs sm:text-sm transition-all shadow-xs",
                    currentStep === 3
                      ? "bg-emerald-700 text-white ring-4 ring-emerald-100"
                      : "bg-gray-100 text-gray-400 border border-gray-200"
                  )}
                >
                  3
                </div>
                <span
                  className={cn(
                    "text-xs font-bold transition-colors whitespace-nowrap",
                    currentStep === 3 ? "text-emerald-800" : "text-gray-500"
                  )}
                >
                  3. Thanh Toán & Đặt Hàng
                </span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* BƯỚC 1: XEM & CHỈNH SỬA GIỎ HÀNG                          */}
        {/* ========================================================= */}
        {currentStep === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 animate-fade-in-up">
            {/* Left Column: Cart items list */}
            <div className="lg:col-span-2 space-y-4">
              <div className="bg-white p-6 rounded-3xl border border-gray-200/90 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <ShoppingBag size={18} className="text-emerald-700" />
                    <span>Nông sản đã chọn ({items.length} món)</span>
                  </h2>
                  <Link
                    href="/products"
                    className="text-xs font-semibold text-emerald-800 hover:underline flex items-center gap-1"
                  >
                    <span>+ Mua thêm nông sản</span>
                  </Link>
                </div>

                {items.length === 0 ? (
                  <div className="py-12 text-center space-y-3">
                    <div className="w-16 h-16 rounded-3xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto">
                      <ShoppingBag size={28} />
                    </div>
                    <p className="text-sm font-semibold text-gray-700">Giỏ hàng của bạn đang trống</p>
                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                      Hãy chọn thêm các loại rau củ quả tươi ngon chính vụ từ nông trại nhé!
                    </p>
                    <Link
                      href="/products"
                      className="inline-block px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors shadow-xs"
                    >
                      Khám phá nông sản sạch →
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {items.map((it) => (
                      <div key={it.id} className="py-4 first:pt-1 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5 flex-1 min-w-0">
                          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-gray-100 border border-gray-100 shrink-0">
                            <img src={it.image} alt={it.name} className="w-full h-full object-cover" />
                          </div>

                          <div className="min-w-0 space-y-1">
                            <h3 className="font-bold text-sm text-gray-900 truncate">{it.name}</h3>
                            <div className="flex items-center gap-2 text-xs text-gray-500">
                              <span>{it.farm}</span>
                              {it.cert && (
                                <>
                                  <span>·</span>
                                  <span className="text-emerald-700 font-semibold">{it.cert}</span>
                                </>
                              )}
                              <span>·</span>
                              <span>{it.unit}</span>
                            </div>
                            <div className="text-xs font-bold text-emerald-800">
                              {it.price.toLocaleString("vi-VN")} đ / {it.unit}
                            </div>
                          </div>
                        </div>

                        {/* Quantity Controls & Delete */}
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center border border-gray-200 rounded-xl bg-gray-50 p-0.5">
                            <button
                              onClick={() => updateQty(it.id, -1)}
                              className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:text-emerald-700 transition-colors"
                            >
                              <Minus size={13} />
                            </button>
                            <span className="w-9 text-center text-xs font-bold text-gray-900">
                              {it.qty}
                            </span>
                            <button
                              onClick={() => {
                                const liveStock = stockById[it.id];
                                if (liveStock !== undefined && it.qty + 1 > liveStock) {
                                  const available = Math.max(0, liveStock);
                                  setStockOverflowPrompt({
                                    productName: it.name,
                                    unit: it.unit || "kg",
                                    requestedQty: it.qty + 1,
                                    availableQty: available,
                                    onBuyRemaining: () => {
                                      if (available > 0) {
                                        updateQty(it.id, available - it.qty);
                                      } else {
                                        removeItem(it.id);
                                      }
                                      setStockOverflowPrompt(null);
                                    },
                                    onCancelSwitch: () => {
                                      removeItem(it.id);
                                      setStockOverflowPrompt(null);
                                      router.push("/products");
                                    },
                                  });
                                  return;
                                }
                                updateQty(it.id, 1);
                              }}
                              className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:text-emerald-700 transition-colors"
                            >
                              <Plus size={13} />
                            </button>
                          </div>

                          <button
                            onClick={() => removeItem(it.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            title="Xóa món"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Cold Chain Guarantee Note */}
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/80 flex items-start gap-3 text-xs text-emerald-900">
                <Truck size={18} className="text-emerald-700 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>Cam kết vận chuyển xe lạnh 4°C - 8°C:</strong> Nông sản được đóng gói tại nông trại và vận chuyển trong thùng xe kiểm soát nhiệt độ nghiêm ngặt, giữ trọn độ tươi giòn như vừa thu hái.
                </div>
              </div>
            </div>

            {/* Right Column: Order Summary & Voucher */}
            <div className="space-y-4">
              <div className="bg-white p-6 rounded-3xl border border-gray-200/90 shadow-xs space-y-5">
                <h2 className="text-base font-bold text-gray-900 pb-3 border-b border-gray-100">
                  Tóm Tắt Đơn Hàng
                </h2>

                {/* Calculation lines (Step 1 shows money only; vouchers are picked at checkout) */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-gray-600">
                    <span>Tạm tính tiền hàng ({items.length} món):</span>
                    <span className="font-semibold text-gray-900">{subtotal.toLocaleString("vi-VN")} đ</span>
                  </div>

                  <div className="flex items-center justify-between text-gray-600">
                    <span>Phí giao xe lạnh (ước tính):</span>
                    <span className="font-semibold text-gray-900">
                      {items.length === 0 ? "0 đ" : "25.000 đ"}
                    </span>
                  </div>

                  <div className="pt-3 border-t border-gray-200 flex items-baseline justify-between text-base">
                    <span className="font-bold text-gray-900">Tổng tạm tính:</span>
                    <span className="text-xl font-black text-emerald-800">
                      {(items.length === 0 ? 0 : subtotal + baseShippingFee).toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Chọn riêng Mã Freeship và Voucher giảm giá ngay ở bước Đặt hàng tiếp theo.
                  </p>
                </div>

                {/* Points Earned Info */}
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <Sparkles size={15} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span>
                      Tích lũy <strong>+{pointsEarned} điểm thưởng</strong> hội viên khi hoàn tất.
                    </span>
                    <span className="block text-[11px] text-amber-800/85 mt-0.5 leading-snug">
                      {pointsMultiplier > 1
                        ? `Đã áp dụng hệ số hạng thành viên (×${pointsMultiplier}) theo giá trị sản phẩm.`
                        : "Điểm được cộng tự động vào Ví AgriClub sau khi hoàn tất thanh toán."}
                    </span>
                  </div>
                </div>

                {/* Next Step Button */}
                <button
                  onClick={handleProceedToStep2}
                  disabled={items.length === 0}
                  className="w-full py-3.5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold transition-all shadow-md flex items-center justify-center gap-2"
                >
                  <span>Tiến Hành Đặt Hàng (Sang Bước 2)</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* BƯỚC 2: THÔNG TIN NHẬN HÀNG & KHUNG GIỜ DỰ KIẾN           */}
        {/* ========================================================= */}
        {currentStep === 2 && (
          <div className="max-w-3xl mx-auto space-y-6 animate-fade-in-up">
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-gray-200/90 shadow-xs space-y-6">
              <div className="border-b border-gray-100 pb-4">
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <MapPin size={20} className="text-emerald-700" />
                  <span>Bước 2: Đặt Hàng, Áp Voucher &amp; Địa Chỉ Giao Hàng</span>
                </h2>
                <p className="text-xs text-gray-500 mt-1">
                  Kiểm tra lại các món đã chọn, áp dụng riêng Mã Freeship &amp; Voucher giảm giá rồi xác nhận địa chỉ giao xe lạnh.
                </p>
              </div>

              {/* Cart Items Summary + Shopee Separate Voucher Pickers + Totals (mirrors QuickBuyModal for multi-item orders) */}
              <div className="space-y-4">
                <div className="rounded-2xl border border-gray-200/80 bg-gray-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-gray-900 flex items-center gap-1.5">
                      <ShoppingBag size={14} className="text-emerald-700" />
                      Nông sản đặt mua ({items.length} món)
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(1)}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Sửa giỏ hàng →
                    </button>
                  </div>
                  <div className="divide-y divide-gray-200/70 max-h-52 overflow-y-auto pr-1">
                    {items.map((item) => (
                      <div key={item.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={item.image || "/images/products/cai-kale.jpg"}
                            alt={item.name}
                            className="w-11 h-11 rounded-xl object-cover border border-gray-200 bg-white shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-gray-900 truncate">{item.name}</p>
                            <p className="text-[11px] text-gray-500 truncate">
                              {item.qty} × {item.price.toLocaleString("vi-VN")} đ / {item.unit || "Phần"}
                              {item.cert ? ` · ${item.cert}` : ""}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-emerald-800 shrink-0">
                          {(item.price * item.qty).toLocaleString("vi-VN")} đ
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <ShopeeVoucherPicker
                  vouchers={apiVouchers}
                  subtotal={subtotal}
                  shippingFee={baseShippingFee}
                  items={items.map((it) => ({ cert: it.cert, subtotal: it.price * it.qty }))}
                  userTier={userTier}
                  firstOrderEligible={firstOrderEligible}
                  usedCodes={usedVoucherCodes}
                  selectedDiscountCode={selectedDiscountVoucher?.code ?? null}
                  selectedFreeshipCode={selectedFreeshipVoucher?.code ?? null}
                  onSelectVoucher={handleSelectPickerVoucher}
                  onRemoveCategory={handleRemoveVoucherCategory}
                  onApplyCustomCode={applyVoucherCode}
                  isApplyingCode={isValidatingVoucher}
                  customError={voucherError}
                />

                <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-2 text-xs">
                  <div className="flex justify-between text-gray-600">
                    <span>Tiền hàng ({items.length} món):</span>
                    <span className="font-semibold text-gray-900">{subtotal.toLocaleString("vi-VN")} đ</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Phí giao hàng xe lạnh 24H:</span>
                    <span>
                      {isFreeship ? (
                        <strong className="text-emerald-700">
                          <span className="line-through text-gray-400 font-normal mr-1.5">25.000 đ</span>
                          Miễn phí ({selectedFreeshipVoucher?.code})
                        </strong>
                      ) : (
                        <span className="font-semibold text-gray-900">25.000 đ</span>
                      )}
                    </span>
                  </div>
                  {selectedDiscountVoucher && (
                    <div className="flex justify-between text-orange-700 font-bold">
                      <span>Voucher giảm giá ({selectedDiscountVoucher.code}):</span>
                      <span>-{selectedDiscountVoucher.discount.toLocaleString("vi-VN")} đ</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gray-200 flex justify-between items-baseline text-sm font-extrabold text-gray-900">
                    <span>Tổng tạm tính:</span>
                    <span className="text-base text-emerald-800 font-black">
                      {total.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                </div>
              </div>

              {/* Delivery Details Form */}
              <div className="space-y-4">
                {addresses.length > 0 && (
                  <div className="space-y-2 p-3.5 rounded-2xl bg-[#FBF9F5] border border-[#E4DFD5]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#16261E]">Chọn nhanh từ Sổ địa chỉ đã lưu:</span>
                      <Link href="/dashboard/customer?tab=profile" className="text-[11px] font-semibold text-emerald-700 hover:underline">
                        Quản lý sổ địa chỉ →
                      </Link>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {addresses.map((addr) => {
                        const isMatched =
                          receiverAddress.trim() === addr.address.trim() &&
                          receiverPhone.trim() === addr.receiverPhone.trim();
                        return (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => {
                              setReceiverName(addr.receiverName);
                              setReceiverPhone(addr.receiverPhone);
                              setReceiverAddress(addr.address);
                              toast.info(`Đã chọn địa chỉ: ${addr.label}`);
                            }}
                            className={cn(
                              "px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer",
                              isMatched
                                ? "bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold"
                                : "bg-white border-stone-200 hover:border-emerald-400 text-stone-700"
                            )}
                          >
                            <div className="font-bold flex items-center gap-1.5">
                              <span>{addr.label}</span>
                              {addr.isDefault && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-700 text-white">Mặc định</span>
                              )}
                            </div>
                            <div className="text-[11px] text-stone-500 truncate max-w-[240px]">
                              {addr.receiverName} · {addr.address}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700">Họ và tên người nhận *</label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-gray-400">
                        <User size={16} />
                      </div>
                      <input
                        type="text"
                        value={receiverName}
                        onChange={(e) => setReceiverName(e.target.value)}
                        placeholder="Họ tên người nhận"
                        className="w-full h-10 pl-10 pr-3 text-sm rounded-xl border border-gray-200 bg-gray-50/50 text-gray-900 outline-none focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700">Số điện thoại liên hệ *</label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-gray-400">
                        <Phone size={16} />
                      </div>
                      <input
                        type="tel"
                        value={receiverPhone}
                        onChange={(e) => setReceiverPhone(e.target.value)}
                        placeholder="0912 345 678"
                        className="w-full h-10 pl-10 pr-3 text-sm rounded-xl border border-gray-200 bg-gray-50/50 text-gray-900 outline-none focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-gray-700">Địa chỉ giao hàng chi tiết *</label>
                    <button
                      type="button"
                      onClick={() => {
                        if (!receiverName.trim() || !receiverPhone.trim() || !receiverAddress.trim()) {
                          toast.error("Vui lòng nhập đủ tên, SĐT và địa chỉ trước khi lưu.");
                          return;
                        }
                        addAddress({
                          label: addresses.length === 0 ? "Nhà riêng" : `Địa chỉ ${addresses.length + 1}`,
                          receiverName: receiverName.trim(),
                          receiverPhone: receiverPhone.trim(),
                          address: receiverAddress.trim(),
                          isDefault: addresses.length === 0,
                        });
                        toast.success("Đã lưu địa chỉ vào Sổ địa chỉ tài khoản.");
                      }}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      + Lưu vào Sổ địa chỉ
                    </button>
                  </div>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-gray-400">
                      <MapPin size={16} />
                    </div>
                    <input
                      type="text"
                      value={receiverAddress}
                      onChange={(e) => setReceiverAddress(e.target.value)}
                      placeholder="Số nhà, ngõ/đường, Phường/Xã, Quận/Huyện..."
                      className="w-full h-10 pl-10 pr-3 text-sm rounded-xl border border-gray-200 bg-gray-50/50 text-gray-900 outline-none focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10"
                    />
                  </div>
                </div>

                {/* Shipping Method Card */}
                <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                      <Truck size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm text-gray-900">
                          Giao Hàng Xe Lạnh Chuyên Dụng (Cold-Chain)
                        </h4>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-700 text-white">
                          0°C - 5°C
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 mt-0.5">
                        Thời gian dự kiến: <strong>Giao trong 24 giờ</strong> (Bác tài sẽ gọi điện trước 15 - 30 phút).
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <span className="text-xs font-bold text-emerald-800">
                      {isFreeship || items.length === 0 ? "Miễn phí" : "25.000 đ"}
                    </span>
                  </div>
                </div>

                {/* Convenient Delivery Preference */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-gray-700">
                      Khung giờ thuận tiện nhận hàng (Ưu tiên theo lịch sinh hoạt của bạn):
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    {[
                      {
                        key: "all_day",
                        title: "Bất kỳ lúc nào",
                        time: "08:00 - 18:00",
                        note: "Thuận tiện giao sớm nhất",
                      },
                      {
                        key: "office_hours",
                        title: "Giờ hành chính",
                        time: "08:00 - 17:00",
                        note: "Phù hợp nhận tại cơ quan / văn phòng",
                      },
                      {
                        key: "after_hours",
                        title: "Ngoài giờ hành chính",
                        time: "Sau 17:30",
                        note: "Phù hợp nhận tại nhà riêng",
                      },
                    ].map((slot) => {
                      const isSelected = deliverySlot === slot.key;
                      return (
                        <div
                          key={slot.key}
                          onClick={() => setDeliverySlot(slot.key)}
                          className={cn(
                            "p-3 rounded-2xl border cursor-pointer transition-all space-y-1",
                            isSelected
                              ? "bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold shadow-xs ring-1 ring-emerald-500/20"
                              : "bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-xs">{slot.title}</span>
                            {isSelected && <Check size={14} className="text-emerald-700" />}
                          </div>
                          <p className="text-xs sm:text-sm font-black text-emerald-800">{slot.time}</p>
                          <p className="text-[11px] text-gray-500 font-normal">{slot.note}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Notes & Quick Tags */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-gray-700">
                      Ghi chú thêm cho tài xế (Tùy chọn)
                    </label>
                    <span className="text-[11px] text-gray-400">Bấm gợi ý bên dưới để thêm nhanh</span>
                  </div>

                  <input
                    type="text"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    placeholder="Ví dụ: Gọi điện trước 15 phút, gửi bảo vệ tòa nhà..."
                    className="w-full h-10 px-3 text-sm rounded-xl border border-gray-200 bg-gray-50/50 text-gray-900 outline-none focus:bg-white focus:border-emerald-600"
                  />

                  {/* Quick Note Tags */}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {[
                      "Gọi trước 15 phút",
                      "Gửi bảo vệ / lễ tân",
                      "Để trước cửa nhà",
                      "Không bấm chuông cửa",
                    ].map((tag) => (
                      <button
                        type="button"
                        key={tag}
                        onClick={() => {
                          if (!deliveryNote.includes(tag)) {
                            setDeliveryNote((prev) => (prev ? `${prev}, ${tag}` : tag));
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 border border-gray-200 text-[11px] font-medium text-gray-600 transition-colors"
                      >
                        + {tag}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
                <button
                  onClick={() => setCurrentStep(1)}
                  className="px-5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <ArrowLeft size={14} />
                  <span>Quay lại Giỏ hàng</span>
                </button>

                <button
                  onClick={handleProceedToStep3}
                  className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors shadow-xs flex items-center gap-1.5"
                >
                  <span>Tiếp tục thanh toán (Bước 3)</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* BƯỚC 3: PHƯƠNG THỨC THANH TOÁN & XÁC NHẬN ĐƠN HÀNG       */}
        {/* ========================================================= */}
        {currentStep === 3 && (
          <div className="max-w-3xl mx-auto space-y-6 animate-fade-in-up">
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-gray-200/90 shadow-xs space-y-6">
              <div className="border-b border-gray-100 pb-4">
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <CreditCard size={20} className="text-emerald-700" />
                  <span>Bước 3: Chọn Phương Thức Thanh Toán & Xác Nhận</span>
                </h2>
                <p className="text-xs text-gray-500 mt-1">
                  Kiểm tra lại thông tin đơn hàng và chọn cổng thanh toán tiện lợi nhất cho bạn.
                </p>
              </div>

              {/* Receiver & Schedule Review Banner */}
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <p className="font-bold text-gray-900">
                    Giao đến: {receiverName} ({receiverPhone})
                  </p>
                  <p className="text-gray-600">{receiverAddress}</p>
                  <p className="text-emerald-700 font-medium">
                    Thời gian giao: {deliverySlotMap[deliverySlot] || "Dự kiến chiều nay (14:00 - 16:30)"}
                  </p>
                </div>
                <button
                  onClick={() => setCurrentStep(2)}
                  className="text-xs font-semibold text-emerald-800 hover:underline self-start sm:self-auto shrink-0"
                >
                  Chỉnh sửa →
                </button>
              </div>

              {/* Payment Methods Options */}
              <div className="space-y-3">
                <span className="text-xs font-semibold text-gray-700 block">
                  Chọn cổng thanh toán:
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {
                      key: "payos",
                      title: "Chuyển Khoản Quét Mã VietQR 24/7",
                      desc: "Mã QR ngân hàng tạo tự động, quét nhanh bằng mọi ứng dụng Ngân hàng",
                      badge: "Khuyên dùng • Tự động",
                    },
                    {
                      key: "cod",
                      title: "Thanh Toán Khi Nhận Hàng (COD)",
                      desc: "Kiểm tra độ tươi ngon của nông sản rồi mới trả tiền",
                      badge: "An tâm 100%",
                    },
                  ].map((pm) => {
                    const isSelected = paymentMethod === pm.key;
                    return (
                      <div
                        key={pm.key}
                        onClick={() => setPaymentMethod(pm.key as "payos" | "cod")}
                        className={cn(
                          "p-4 rounded-2xl border cursor-pointer transition-all space-y-1 relative",
                          isSelected
                            ? "bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold shadow-xs"
                            : "bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-emerald-800">
                            {pm.badge}
                          </span>
                          {isSelected && <CheckCircle2 size={16} className="text-emerald-700" />}
                        </div>
                        <h4 className="font-bold text-sm text-gray-900 mt-1">{pm.title}</h4>
                        <p className="text-[11px] text-gray-500 font-normal leading-relaxed">
                          {pm.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Shopee-style Separate Freeship + Discount Voucher Pickers at Checkout */}
              <div className="pt-1">
                <ShopeeVoucherPicker
                  vouchers={apiVouchers}
                  subtotal={subtotal}
                  shippingFee={baseShippingFee}
                  items={items.map((it) => ({ cert: it.cert, subtotal: it.price * it.qty }))}
                  userTier={userTier}
                  firstOrderEligible={firstOrderEligible}
                  usedCodes={usedVoucherCodes}
                  selectedDiscountCode={selectedDiscountVoucher?.code ?? null}
                  selectedFreeshipCode={selectedFreeshipVoucher?.code ?? null}
                  onSelectVoucher={handleSelectPickerVoucher}
                  onRemoveCategory={handleRemoveVoucherCategory}
                  onApplyCustomCode={applyVoucherCode}
                  isApplyingCode={isValidatingVoucher}
                  customError={voucherError}
                />
              </div>

              {/* Order Final Summary */}
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-2 text-xs">
                <div className="flex justify-between text-gray-600">
                  <span>Tổng tiền nông sản ({items.length} món):</span>
                  <span className="font-semibold text-gray-900">{subtotal.toLocaleString("vi-VN")} đ</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Phí vận chuyển xe lạnh:</span>
                  <span className="font-semibold text-gray-900">
                    {isFreeship ? (
                      <>
                        <span className="line-through text-gray-400 font-normal mr-1.5">25.000 đ</span>
                        <span className="text-emerald-700 font-bold">Miễn phí</span>
                      </>
                    ) : (
                      "25.000 đ"
                    )}
                  </span>
                </div>
                {selectedFreeshipVoucher && (
                  <div className="flex justify-between text-teal-700">
                    <span>Mã Freeship ({selectedFreeshipVoucher.code}):</span>
                    <span className="font-bold">-{baseShippingFee.toLocaleString("vi-VN")} đ</span>
                  </div>
                )}
                {selectedDiscountVoucher && (
                  <div className="flex justify-between text-orange-700">
                    <span>Voucher giảm giá ({selectedDiscountVoucher.code}):</span>
                    <span className="font-bold">-{selectedDiscountVoucher.discount.toLocaleString("vi-VN")} đ</span>
                  </div>
                )}
                <div className="pt-2 border-t border-gray-200 flex justify-between items-baseline text-base">
                  <span className="font-bold text-gray-900">Tổng thanh toán:</span>
                  <span className="text-xl font-black text-emerald-800">
                    {total.toLocaleString("vi-VN")} đ
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
                <button
                  onClick={() => setCurrentStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <ArrowLeft size={14} />
                  <span>Quay lại Bước Giao hàng</span>
                </button>

                <button
                  onClick={handleFinalSubmitOrder}
                  className="px-8 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold transition-all shadow-md flex items-center gap-2"
                >
                  <ShieldCheck size={16} />
                  <span>Xác Nhận & Đặt Hàng ({total.toLocaleString("vi-VN")} đ)</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* BƯỚC 4: MÀN HÌNH ĐẶT HÀNG THÀNH CÔNG                      */}
        {/* ========================================================= */}
        {currentStep === 4 && (
          <div className="max-w-2xl mx-auto py-8 animate-scale-up">
            <div className="bg-white p-8 sm:p-10 rounded-3xl border border-gray-200/90 shadow-xl text-center space-y-6">
              <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 size={44} strokeWidth={2.2} />
              </div>

              <div className="space-y-2">
                <span className="text-xs uppercase font-bold tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                  Đặt Hàng Thành Công
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
                  Cảm Ơn Quý Khách Đã Đặt Hàng!
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto leading-relaxed">
                  Đơn hàng của bạn đã được tiếp nhận và chuyển đến nông trại để thu hái, đóng gói và xuất kho xe lạnh.
                </p>
              </div>

              {/* Order Info Card */}
              <div className="p-5 rounded-2xl bg-gray-50 border border-gray-100 text-xs space-y-2.5 max-w-md mx-auto text-left">
                <div className="flex justify-between">
                  <span className="text-gray-500">Mã đơn hàng:</span>
                  <span className="font-mono font-bold text-gray-900">#{completedOrderId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Người nhận:</span>
                  <span className="font-semibold text-gray-900">{receiverName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Giao đến:</span>
                  <span className="font-medium text-gray-700">{receiverAddress}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Vận chuyển:</span>
                  <span className="text-emerald-700 font-semibold">Xe lạnh chuyên dụng AgriCold</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Thời gian nhận:</span>
                  <span className="text-emerald-700 font-medium">{deliverySlotMap[deliverySlot] || "Dự kiến chiều nay"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Phương thức:</span>
                  <span className="font-semibold text-gray-900">
                    {paymentMethod === "payos" ? "Chuyển khoản VietQR 24/7" : paymentMethod.toUpperCase()}
                  </span>
                </div>
                <div className="pt-2 border-t border-gray-200 flex justify-between text-sm">
                  <span className="font-bold text-gray-900">Tổng thanh toán:</span>
                  <span className="text-base font-extrabold text-emerald-800">
                    {total.toLocaleString("vi-VN")} đ
                  </span>
                </div>
              </div>

              {/* Action buttons */}
              <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link
                  href={`/dashboard/customer?tab=orders&order=${completedOrderId || ""}`}
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors shadow-xs"
                >
                  Xem đơn hàng trong tài khoản →
                </Link>

                <Link
                  href="/products"
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition-colors"
                >
                  Tiếp tục mua sắm nông sản
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* payOS Modal */}
        {showPayosModal && payosData && (
          <div
            onClick={() => {
              setShowPayosModal(false);
              clearCart();
              toast.info(`Đơn #${payosData.orderCode} đã được lưu tại mục Chờ thanh toán (Giữ hàng 30 phút).`);
              router.push(`/dashboard/customer?tab=orders&order=${payosData.orderCode}`);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200 cursor-pointer"
          >
            <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-emerald-100 space-y-4 cursor-default">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                    QR
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-sm">Quét Mã Chuyển Khoản VietQR 24/7</h3>
                    <p className="text-[11px] text-gray-500">Đơn hàng #{payosData.orderCode}</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowPayosModal(false);
                    clearCart();
                    toast.info(`Đơn #${payosData.orderCode} đã được lưu tại mục Chờ thanh toán (Giữ hàng 30 phút).`);
                    router.push(`/dashboard/customer?tab=orders&order=${payosData.orderCode}`);
                  }}
                  className="w-7 h-7 rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200 flex items-center justify-center text-xs font-bold"
                >
                  ✕
                </button>
              </div>

              {/* 30-Minute Hold Banner */}
              <div
                className={cn(
                  "p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs",
                  holdSecondsLeft <= 0
                    ? "bg-rose-50 border-rose-300 text-rose-950"
                    : "bg-amber-50 border-amber-300"
                )}
              >
                <div className="flex items-center gap-2">
                  <Clock size={16} className={holdSecondsLeft <= 0 ? "text-rose-600 shrink-0" : "text-amber-600 shrink-0"} />
                  <div>
                    <span className={holdSecondsLeft <= 0 ? "font-bold text-rose-950 block" : "font-bold text-amber-950 block"}>
                      {holdSecondsLeft <= 0 ? "Đã hết hạn 30 phút — Đơn đã tự hủy" : "Thời hạn chuyển khoản QR (30 phút)"}
                    </span>
                    <span className={holdSecondsLeft <= 0 ? "text-[11px] text-rose-700" : "text-[11px] text-amber-800"}>
                      {holdSecondsLeft <= 0
                        ? "Hàng giữ & mã ưu đãi (nếu còn hạn) đã được mở khóa lại"
                        : "Quá 30 phút chưa thanh toán, đơn sẽ tự hủy và hoàn voucher"}
                    </span>
                  </div>
                </div>
                <span
                  className={cn(
                    "px-2.5 py-1 rounded-xl font-mono font-black text-xs",
                    holdSecondsLeft <= 0 ? "bg-rose-800 text-white" : "bg-amber-900 text-amber-100"
                  )}
                >
                  {formatCountdown(holdSecondsLeft)}
                </span>
              </div>

              <div className="bg-emerald-50/50 rounded-2xl p-4 flex flex-col items-center justify-center space-y-3 border border-emerald-100">
                <span className="text-[11px] font-semibold text-emerald-800">
                  Mở App Ngân Hàng quét mã Napas 247:
                </span>
                <div className="bg-white p-3 rounded-2xl shadow-sm border border-emerald-200/60 relative overflow-hidden">
                  {payosData.qrCode ? (
                    <img
                      src={payosData.qrCode}
                      alt="payOS QR Code"
                      className={cn("w-52 h-52 object-contain rounded-xl", holdSecondsLeft <= 0 && "opacity-25 blur-[2px]")}
                    />
                  ) : (
                    <div className="w-52 h-52 flex items-center justify-center text-xs text-gray-400">
                      Đang tải mã QR...
                    </div>
                  )}
                  {holdSecondsLeft <= 0 && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/75 p-3 text-center">
                      <span className="px-3 py-1 rounded-full bg-rose-700 text-white text-[11px] font-bold shadow">
                        Mã QR đã hết hạn 30 phút
                      </span>
                    </div>
                  )}
                </div>
                <div className="text-center space-y-1">
                  <span className="text-xs text-gray-500">Số tiền cần thanh toán:</span>
                  <div className="text-xl font-black text-emerald-700">
                    {payosData.amount.toLocaleString("vi-VN")}đ
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs bg-gray-50 rounded-2xl p-3 border border-gray-100 text-gray-600">
                <div className="flex justify-between">
                  <span className="text-gray-400">Ngân hàng:</span>
                  <span className="font-semibold text-gray-900">{payosData.bankName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Số tài khoản:</span>
                  <span className="font-mono font-bold text-gray-900">{payosData.accountNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Chủ tài khoản:</span>
                  <span className="font-semibold text-gray-900">{payosData.accountName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Nội dung chuyển khoản:</span>
                  <span className="font-mono font-bold text-emerald-800">{payosData.description}</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {holdSecondsLeft <= 0 ? (
                  <button
                    onClick={() => {
                      setShowPayosModal(false);
                      router.push(`/dashboard/customer?tab=orders&order=${payosData.orderCode}`);
                    }}
                    className="w-full py-3 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Xem đơn hàng & Đặt lại đơn mới
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] text-center text-emerald-800 font-medium">
                      Hệ thống tự động xác nhận ngay sau khi nhận được chuyển khoản.
                    </p>
                    <div className="flex gap-2">
                      {payosData.checkoutUrl && (
                        <a
                          href={payosData.checkoutUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex-1 py-2 text-center rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold"
                        >
                          Mở trang thanh toán ↗
                        </a>
                      )}
                      <button
                        onClick={() => {
                          setShowPayosModal(false);
                          clearCart();
                          router.push(`/dashboard/customer?tab=orders&order=${payosData.orderCode}`);
                        }}
                        className="flex-1 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold"
                      >
                        Thanh toán sau (còn {formatCountdown(holdSecondsLeft)})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <StockOverflowModal
        prompt={stockOverflowPrompt}
        onClose={() => setStockOverflowPrompt(null)}
      />
    </div>
  );
}

export default function CartPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-xs text-gray-400">
          Đang tải giỏ hàng...
        </div>
      }
    >
      <CartContent />
    </Suspense>
  );
}
