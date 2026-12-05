"use client";

import { CheckCircle2, Package, Home, ShieldCheck, Sparkles, Clock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { catalogService, type ApiOrder } from "@/services/catalog.service";
import { paymentService } from "@/services/payment.service";

function SuccessContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderCode = searchParams.get("orderCode") || searchParams.get("code") || "";
  const [order, setOrder] = useState<ApiOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [countdown, setCountdown] = useState(5);

  const targetUrl =
    orderCode && orderCode !== "AGRI-SUCCESS"
      ? `/dashboard/customer?tab=orders&order=${encodeURIComponent(orderCode)}`
      : `/dashboard/customer?tab=orders`;

  useEffect(() => {
    if (!orderCode) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const phone = sessionStorage.getItem(`agri-order-phone:${orderCode}`) ?? undefined;
    Promise.allSettled([paymentService.checkPaymentStatus(orderCode), catalogService.getOrderByCode(orderCode, phone)])
      .then(([payment, detail]) => {
        if (cancelled) return;
        setVerified(payment.status === "fulfilled" && payment.value.status === "PAID");
        if (detail.status === "fulfilled") setOrder(detail.value);
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [orderCode]);

  // Auto redirect countdown to order details
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          router.push(targetUrl);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [router, targetUrl]);

  return (
    <div className="min-h-screen bg-[#FBF9F5] text-[#16261E] flex items-center justify-center p-4 py-12">
      <div className="max-w-lg w-full bento-card p-6 sm:p-8 text-center space-y-6">
        <div className="w-20 h-20 bg-[#16261E] text-amber-300 rounded-3xl mx-auto flex items-center justify-center shadow-inner animate-bounce">
          {verified ? <CheckCircle2 size={44} /> : <Clock size={44} />}
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-[#166534] font-mono text-[11px] font-bold border border-emerald-200">
            <Sparkles size={13} /> {verified ? "VIETQR ĐÃ XÁC NHẬN" : "THANH TOÁN VIETQR"}
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#16261E] tracking-tight">
            {verified ? "Đã thanh toán" : "Chờ xác nhận thanh toán"}
          </h1>
          <p className="text-sm text-stone-600">
            {verified ? "payOS đã xác nhận tiền chuyển khoản." : "Trạng thái sẽ cập nhật sau khi payOS xác nhận giao dịch."}
          </p>
        </div>

        <div className="bg-gray-50/80 rounded-2xl p-4 text-left border border-gray-100 space-y-2.5 text-xs text-gray-600">
          <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
            <span className="text-gray-500">Mã đơn hàng:</span>
            <span className="font-mono font-bold text-gray-900 text-sm">{orderCode}</span>
          </div>
          <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
            <span className="text-gray-500">Phương thức thanh toán:</span>
            <span className="font-semibold text-emerald-700">Chuyển khoản VietQR 24/7</span>
          </div>
          <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
            <span className="text-gray-500">Trạng thái:</span>
            <span className="px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-800">
              {loading ? "Đang kiểm tra" : verified ? "Đã thanh toán" : "Chưa xác nhận"}
            </span>
          </div>
          {order && (
            <div className="flex justify-between items-center py-1">
              <span className="text-gray-500">Tổng thanh toán:</span>
              <span className="font-bold text-base text-emerald-700">
                {order.total.toLocaleString("vi-VN")}đ
              </span>
            </div>
          )}
        </div>

        <div className="p-3 bg-emerald-50/50 rounded-2xl border border-emerald-100 text-emerald-800 text-xs flex items-center gap-2">
          <ShieldCheck size={20} className="shrink-0 text-emerald-600" />
          <span>{verified ? "Bạn có thể theo dõi tiến độ chuẩn bị hàng trong chi tiết đơn." : "Xem chi tiết đơn để theo dõi tình trạng chuyển khoản."}</span>
        </div>

        {/* Auto Redirect Countdown Notice */}
        <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200/90 text-xs text-amber-950 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-amber-600 shrink-0 animate-spin" />
            <span>Tự động chuyển đến <strong>Chi tiết đơn hàng</strong> sau <strong className="text-emerald-800 text-sm font-mono font-black">{countdown}s</strong>...</span>
          </div>
          <Link
            href={targetUrl}
            className="text-xs font-bold text-emerald-800 underline hover:text-emerald-950 shrink-0 ml-2"
          >
            Chuyển ngay →
          </Link>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href={targetUrl}
            className="flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-800 hover:to-teal-800 text-white shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Package size={16} /> Xem Chi Tiết Đơn Hàng ({orderCode})
          </Link>
          <Link
            href="/"
            className="py-3 px-4 rounded-xl font-bold text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Home size={16} /> Về Trang Chủ
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-gray-500">Đang xử lý kết quả thanh toán...</div>}>
      <SuccessContent />
    </Suspense>
  );
}
