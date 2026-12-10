import type { OrderJourney } from "@/services/catalog.service";

export type PrintableOrderData = {
  id: string;
  date: string;
  statusText: string;
  paymentStatusText: string;
  lotCode: string;
  receiverName: string;
  receiverPhone: string;
  receiverAddress: string;
  deliverySlot?: string;
  driverName?: string;
  driverPhone?: string;
  voucherUsed?: string;
  discount?: number;
  shippingFee: number;
  total: number;
  pointsAwarded: number;
  items: Array<{
    name: string;
    origin: string;
    cert: string;
    qty: string;
    price: number;
    lotCodes?: string | null;
  }>;
};

function esc(value?: string | number | null): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function printOrderReceipt(order: PrintableOrderData, journey?: OrderJourney | null): boolean {
  if (typeof window === "undefined") return false;
  const win = window.open("", "_blank", "width=900,height=780");
  if (!win) return false;

  const subtotal = (order.items || []).reduce((acc, it) => acc + (it.price || 0), 0);
  const driverLabel = journey?.distributor?.driverName || order.driverName || "Chờ phân công tài xế";
  const driverPhone = journey?.distributor?.driverPhone || order.driverPhone || "";
  const warehouseLabel = journey?.warehouse?.warehouseName || "Kho lạnh trung tâm AgriTrace";
  const warehouseTemp =
    journey?.warehouse?.latestSensorTempC != null
      ? `${journey.warehouse.latestSensorTempC}°C`
      : journey?.warehouse?.targetTempC != null
      ? `${journey.warehouse.targetTempC}°C`
      : "2°C - 5°C";
  const truckTemp =
    journey?.distributor?.temperatureC != null ? `${journey.distributor.temperatureC}°C` : "2°C - 5°C";
  const farmLabel = journey?.farm?.farmName || order.items?.[0]?.origin || "Nông trại liên kết";

  const rowsHtml = (order.items || [])
    .map(
      (it, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <strong>${esc(it.name)}</strong>
          <div style="font-size:11px;color:#57534e;">${esc(it.origin)} · Chuẩn ${esc(it.cert)}${
        it.lotCodes ? ` · Lô: ${esc(it.lotCodes)}` : ""
      }</div>
        </td>
        <td>${esc(it.qty)}</td>
        <td style="text-align:right;">${(it.price || 0).toLocaleString("vi-VN")} đ</td>
      </tr>`
    )
    .join("");

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Biên bản & Hóa đơn #${esc(order.id)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #1c1917; margin: 28px; font-size: 13px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #166534; padding-bottom: 14px; margin-bottom: 18px; }
    .brand { font-size: 20px; font-weight: 800; color: #166534; }
    .meta { text-align: right; font-size: 12px; color: #44403c; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
    .box { border: 1px solid #d6d3d1; border-radius: 8px; padding: 12px; background: #fafaf9; }
    .box h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; color: #166534; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { border: 1px solid #e7e5e4; padding: 8px 10px; text-align: left; font-size: 12px; }
    th { background: #f5f5f4; font-weight: 700; }
    .totals { width: 320px; margin-left: auto; border: 1px solid #d6d3d1; border-radius: 8px; padding: 12px; }
    .totals .row { display: flex; justify-content: space-between; margin-bottom: 5px; }
    .totals .final { border-top: 1px solid #d6d3d1; padding-top: 8px; margin-top: 8px; font-size: 15px; font-weight: 800; color: #166534; }
    .footer { margin-top: 26px; font-size: 11px; color: #78716c; text-align: center; border-top: 1px dashed #d6d3d1; padding-top: 12px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">AGRITRACE VIETNAM</div>
      <div>Hóa đơn mua hàng &amp; Biên bản đối soát chuỗi lạnh VietGAP</div>
    </div>
    <div class="meta">
      <div><strong>Mã đơn:</strong> #${esc(order.id)}</div>
      <div><strong>Ngày đặt:</strong> ${esc(order.date)}</div>
      <div><strong>Trạng thái:</strong> ${esc(order.statusText)}</div>
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <h4>Thông tin người nhận</h4>
      <div><strong>${esc(order.receiverName)}</strong> · ${esc(order.receiverPhone)}</div>
      <div>${esc(order.receiverAddress)}</div>
      <div>Khung giao: ${esc(order.deliverySlot || "Theo lịch hẹn")}</div>
      <div>Thanh toán: ${esc(order.paymentStatusText)}</div>
    </div>
    <div class="box">
      <h4>Chuỗi cung ứng 4 bên</h4>
      <div><strong>Nhà vườn:</strong> ${esc(farmLabel)} (Lô #${esc(order.lotCode)})</div>
      <div><strong>Kho lạnh:</strong> ${esc(warehouseLabel)} (${esc(warehouseTemp)})</div>
      <div><strong>Vận chuyển:</strong> ${esc(driverLabel)}${driverPhone ? ` (${esc(driverPhone)})` : ""}${
    journey?.distributor?.vehicleNumber ? ` · Xe ${esc(journey.distributor.vehicleNumber)}` : ""
  }</div>
      <div><strong>Nhiệt độ xe lạnh:</strong> ${esc(truckTemp)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:40px;">STT</th>
        <th>Nông sản &amp; Mã lô truy xuất</th>
        <th style="width:90px;">Số lượng</th>
        <th style="width:120px;text-align:right;">Thành tiền</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="row"><span>Tạm tính nông sản</span><span>${subtotal.toLocaleString("vi-VN")} đ</span></div>
    <div class="row"><span>Phí vận chuyển lạnh</span><span>${(order.shippingFee || 0).toLocaleString("vi-VN")} đ</span></div>
    ${
      order.discount && order.discount > 0
        ? `<div class="row" style="color:#be123c;"><span>Ưu đãi (${esc(order.voucherUsed || "Voucher")})</span><span>-${order.discount.toLocaleString("vi-VN")} đ</span></div>`
        : ""
    }
    <div class="row final"><span>Tổng thanh toán</span><span>${(order.total || 0).toLocaleString("vi-VN")} đ</span></div>
    <div class="row" style="margin-top:6px;font-size:11px;color:#57534e;"><span>Điểm thưởng AgriClub</span><span>+${order.pointsAwarded} điểm</span></div>
  </div>

  <div class="footer">
    Biên bản được xuất từ hệ thống truy xuất nguồn gốc nông sản sạch AgriTrace AI · Chuẩn đối soát chuỗi lạnh 2°C - 5°C.
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
