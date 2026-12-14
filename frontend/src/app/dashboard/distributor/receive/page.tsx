"use client";

import { Camera, CheckCircle2, PackageCheck, QrCode, ScanLine, Truck, Upload } from "lucide-react";
import jsQR from "jsqr";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { DistributorPageHeader, ShipmentStatusBadge, shipmentTemperature } from "@/components/distributor/distributor-ui";
import { DeliveryProofPicker } from "@/components/distributor/DeliveryProofPicker";
import { subscribeToDistributorChanges } from "@/features/distributor/realtime";
import type {
  DistributorShipment,
  DistributorShipmentItem,
  ReceiveShipmentItemsInput,
  ShipmentReceipt,
} from "@/features/distributor/types";
import { getApiErrorMessage } from "@/lib/api";
import { distributorService } from "@/services/distributor.service";
import { warehouseService } from "@/services/warehouse.service";
import { farmerService, ApiHarvestLot } from "@/services/farmer.service";
import type { WarehouseDestination } from "@/types/warehouse";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

function shipmentCodeFromQr(value: string) {
  const match = value.toUpperCase().match(/SHIP-[A-Z0-9-]+/);
  return match?.[0] ?? value.trim().toUpperCase();
}

// Trích xuất mã lô từ URL QR (/qr/<CODE>, ?batch=<CODE>) hoặc chuỗi mã lô trực tiếp
function extractLotCodeFromQr(value: string): string {
  const trimmed = value.trim();
  const qrPathMatch = trimmed.match(/\/qr\/([^/?#]+)/i);
  if (qrPathMatch?.[1]) {
    try {
      return decodeURIComponent(qrPathMatch[1]).trim().toUpperCase();
    } catch {
      return qrPathMatch[1].trim().toUpperCase();
    }
  }
  const batchParamMatch = trimmed.match(/[?&]batch=([^&#]+)/i);
  if (batchParamMatch?.[1]) {
    try {
      return decodeURIComponent(batchParamMatch[1]).trim().toUpperCase();
    } catch {
      return batchParamMatch[1].trim().toUpperCase();
    }
  }
  return trimmed.toUpperCase();
}

function recipientFromDestination(destination: string) {
  const parts = destination
    .split(/[·•|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const phone = parts.find((part) => /^\+?[0-9 ]{9,15}$/.test(part));
  const phoneIndex = phone ? parts.indexOf(phone) : -1;
  return {
    name: phoneIndex > 0 ? parts[0] : undefined,
    phone,
  };
}

function normalizedTransportStatus(value?: string | null) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .trim()
    .toUpperCase();
}

function isLotMoving(status?: string | null) {
  const normalized = normalizedTransportStatus(status);
  return normalized === "DANG VAN CHUYEN" || normalized === "IN_TRANSIT" || normalized === "IN TRANSIT";
}

function isLotDeliveredOrReceived(status?: string | null) {
  const normalized = normalizedTransportStatus(status);
  return normalized === "DELIVERED" || normalized === "RECEIVED" || normalized === "DA GIAO" || normalized === "DA GIAO KHO"
    || normalized.startsWith("DA NHAP");
}

export default function DistributorReceivePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuthStore();
  const [shipments, setShipments] = useState<DistributorShipment[]>([]);
  const [qrValue, setQrValue] = useState("");
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null);
  const [selectedShipmentCode, setSelectedShipmentCode] = useState(searchParams.get("shipment") ?? "");
  const [receiverName, setReceiverName] = useState(user?.name ?? "");
  const [receiverPhone, setReceiverPhone] = useState(user?.phone ?? "");
  const [note, setNote] = useState("");
  const [proofPhotoUrl, setProofPhotoUrl] = useState<string | undefined>(undefined);
  const [isReceiving, setIsReceiving] = useState(false);
  const [shipmentItems, setShipmentItems] = useState<DistributorShipmentItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [itemsLoadError, setItemsLoadError] = useState<string | null>(null);
  const [itemChecks, setItemChecks] = useState<
    Record<
      number,
      {
        scannedQrCode: string;
        receivedQuantity: string;
        damagedQuantity: string;
        itemStatus: "DELIVERED" | "PARTIAL" | "DAMAGED";
        issueNote: string;
        proofPhotoUrl?: string;
        checked: boolean;
      }
    >
  >({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [farmerBatches, setFarmerBatches] = useState<ApiHarvestLot[]>([]);
  const [selectedBatchCode, setSelectedBatchCode] = useState<string>("");
  const [isPickingUpBatch, setIsPickingUpBatch] = useState(false);
  const [warehouseDestinations, setWarehouseDestinations] = useState<WarehouseDestination[]>([]);
  const [pickupWarehouseId, setPickupWarehouseId] = useState<string>("");

  useEffect(() => {
    const requestedShipment = searchParams.get("shipment");
    if (requestedShipment) setSelectedShipmentCode(requestedShipment);
  }, [searchParams]);

  useEffect(() => {
    const refresh = () => {
      distributorService.getShipments().then(setShipments).catch(() => undefined);
      warehouseService
        .destinations()
        .then((list) => {
          setWarehouseDestinations(list);
          setPickupWarehouseId((prev) => prev || list[0]?.id || "");
        })
        .catch(() => undefined);
      farmerService
        .getBatches()
        .then((lots) => {
          if (lots) setFarmerBatches(lots);
        })
        .catch(() => undefined);
    };
    void refresh();

    const unsubscribeDistributor = subscribeToDistributorChanges(refresh);
    const intervalId = window.setInterval(refresh, 15_000);
    return () => {
      unsubscribeDistributor();
      window.clearInterval(intervalId);
    };
  }, []);

  const shipmentByLotCode = useMemo(() => {
    const map = new Map<string, DistributorShipment>();
    for (const shipment of shipments) {
      const lotKey = (shipment.lotCode || "").trim().toUpperCase();
      if (!lotKey || shipment.status === "CANCELLED") continue;
      if (!map.has(lotKey)) {
        map.set(lotKey, shipment);
      }
    }
    return map;
  }, [shipments]);

  const handleFarmerBatchPickup = async (lot: ApiHarvestLot) => {
    const existingShipment = shipmentByLotCode.get(lot.code.toUpperCase());
    if (existingShipment) {
      toast.info(`Lô ${lot.code} đã được phân vào chuyến ${existingShipment.shipmentCode}; không tạo chuyến trùng.`);
      return;
    }
    if (isLotMoving(lot.transportStatus) || isLotDeliveredOrReceived(lot.transportStatus)) {
      toast.info(`Lô ${lot.code} đang ở trạng thái “${lot.transportStatus}”, không thể nhận lên xe lần nữa.`);
      return;
    }
    setIsPickingUpBatch(true);
    try {
      const driverName = user?.name || "Tài xế Chuỗi Lạnh AgriTrace";
      const routedWh =
        (lot.targetWarehouseId
          ? warehouseDestinations.find((w) => w.id === lot.targetWarehouseId)
          : undefined) ??
        (lot.transportDestination
          ? warehouseDestinations.find(
              (w) => w.name.trim().toLowerCase() === lot.transportDestination!.trim().toLowerCase()
            )
          : undefined);
      const matchedWh =
        routedWh ??
        warehouseDestinations.find((w) => w.id === pickupWarehouseId) ??
        warehouseDestinations[0];
      const destination = matchedWh?.name || lot.transportDestination || "Kho phân phối";

      const updated = await farmerService.driverPickup(lot.code, { driverName, destination });
      setFarmerBatches((prev) => prev.map((b) => (b.code === updated.code ? updated : b)));

      const origin = lot.farmName || lot.farmCode || "Nông trại nguồn gốc";
        const rawQty = Number(String(lot.qty ?? "").replace(",", "."));
        const rawUnit = (lot.unit || "kg").trim().toLowerCase();
        let effectiveQty = rawQty;
        let unitLower = rawUnit;
        const packagedMatch = rawUnit.match(
          /^(?:[\p{L}]+\s+)?(\d+(?:[.,]\d+)?)\s*(kg|g|gam|t|ton|tonne|tấn)$/iu
        );
        if (packagedMatch) {
          effectiveQty = rawQty * Number(packagedMatch[1].replace(",", "."));
          unitLower = packagedMatch[2].toLowerCase();
        }
        const plannedQuantityKg =
          matchedWh && Number.isFinite(effectiveQty) && effectiveQty > 0
            ? unitLower === "g" || unitLower === "gam"
              ? Math.round((effectiveQty / 1000) * 1000) / 1000
              : unitLower === "tấn" || unitLower === "tan" || unitLower === "t" || unitLower === "ton" || unitLower === "tonne"
                ? Math.round(effectiveQty * 1000 * 1000) / 1000
                : unitLower === "kg"
                  ? Math.round(effectiveQty * 1000) / 1000
                  : undefined
            : undefined;
        const created = await distributorService.createShipment({
          shipmentCode: `SHIP-${lot.code.replace(/[^A-Za-z0-9-]/g, "").slice(-12)}-${String(Date.now()).slice(-4)}`,
          orderCodes: [],
          driverName,
          driverPhone: user?.phone || "",
          vehicleNumber: "XE-LANH-01",
          origin,
          destination,
          destinationWarehouseId: matchedWh?.id,
          plannedQuantityKg,
          productSummary: `${lot.qty} ${lot.unit || "kg"} ${lot.product}`,
          lotCode: lot.code,
          temperatureC: 4.5,
        });
        const inTransit = await distributorService.updateShipmentStatus(created.shipmentCode, {
          status: "IN_TRANSIT",
          location: origin,
          temperatureC: 4.5,
          note: `Tài xế ${driverName} đã quét QR nhận lô ${lot.code} tại vườn, đang giao tới ${destination}.`,
        });
        setShipments((prev) => [inTransit, ...prev.filter((s) => s.shipmentCode !== inTransit.shipmentCode)]);
      toast.success(`🚚 Đã nhận lô ${lot.code} và tạo chuyến ${inTransit.shipmentCode} (Đang vận chuyển)!`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Không thể tiếp nhận lô hàng"));
    } finally {
      setIsPickingUpBatch(false);
    }
  };

  const selectedShipment = useMemo(
    () => shipments.find((shipment) => shipment.shipmentCode === selectedShipmentCode) ?? null,
    [selectedShipmentCode, shipments]
  );
  // A legacy shipment (without ShipmentItem rows) must first be marked
  // DELIVERED. Item-based receipts may complete from IN_TRANSIT because the
  // backend records the delivery event immediately before the item receipt.
  const canConfirmReceipt = Boolean(
    selectedShipment &&
      (selectedShipment.status === "DELIVERED" ||
        (selectedShipment.status === "IN_TRANSIT" && shipmentItems.length > 0))
  );

  const selectedShipmentDestination = selectedShipment?.destination;
  const selectedShipmentKey = selectedShipment?.shipmentCode;

  useEffect(() => {
    if (!selectedShipmentKey || !selectedShipmentDestination) return;
    const recipient = recipientFromDestination(selectedShipmentDestination);
    setReceiverName(recipient.name ?? user?.name ?? "");
    setReceiverPhone(recipient.phone ?? user?.phone ?? "");
  }, [selectedShipmentKey, selectedShipmentDestination, user?.name, user?.phone]);

  useEffect(() => {
    if (!selectedShipmentKey) {
      setShipmentItems([]);
      setItemChecks({});
      setItemsLoadError(null);
      return;
    }
    let active = true;
    setLoadingItems(true);
    setItemsLoadError(null);
    distributorService
      .getShipmentItems(selectedShipmentKey)
      .then((items) => {
        if (!active) return;
        setShipmentItems(items);
        setItemsLoadError(null);
        const initial: typeof itemChecks = {};
        for (const item of items) {
          const defaultStatus: "DELIVERED" | "PARTIAL" | "DAMAGED" =
            item.itemStatus === "DAMAGED"
              ? "DAMAGED"
              : item.itemStatus === "PARTIAL"
                ? "PARTIAL"
                : "DELIVERED";
          initial[item.id] = {
            scannedQrCode: item.scannedQrCode ?? "",
            receivedQuantity: String(item.receivedQuantity > 0 ? item.receivedQuantity : item.plannedQuantity),
            damagedQuantity: String(item.damagedQuantity ?? 0),
            itemStatus: defaultStatus,
            issueNote: item.issueNote ?? "",
            proofPhotoUrl: item.proofPhotoUrl ?? undefined,
            checked: Boolean(item.receivedAt),
          };
        }
        setItemChecks(initial);
      })
      .catch((err: unknown) => {
        if (active) {
          setShipmentItems([]);
          setItemChecks({});
          setItemsLoadError(getApiErrorMessage(err, "Không thể tải danh sách dòng hàng của chuyến."));
        }
      })
      .finally(() => {
        if (active) setLoadingItems(false);
      });
    return () => {
      active = false;
    };
  }, [selectedShipmentKey]);

  const itemValidationErrors = useMemo(() => {
    const errors: Record<number, string> = {};
    for (const item of shipmentItems) {
      if (item.itemStatus === "CANCELLED") continue;
      const check = itemChecks[item.id];
      if (!check) {
        errors[item.id] = "Chưa kiểm tra dòng hàng";
        continue;
      }
      const scanned = check.scannedQrCode.trim();
      if (item.qrCode && !scanned) {
        errors[item.id] = "Chưa quét mã QR";
        continue;
      }
      if (item.qrCode && scanned.toUpperCase() !== item.qrCode.trim().toUpperCase()) {
        errors[item.id] = "Mã QR không khớp lô/dòng hàng";
        continue;
      }
      const rec = Number(check.receivedQuantity);
      const dmg = Number(check.damagedQuantity || 0);
      if (Number.isNaN(rec) || rec < 0 || Number.isNaN(dmg) || dmg < 0) {
        errors[item.id] = "Số lượng không hợp lệ";
        continue;
      }
      if (rec + dmg > item.plannedQuantity) {
        errors[item.id] = "Tổng nhận + hỏng vượt kế hoạch";
        continue;
      }
      if ((check.itemStatus === "PARTIAL" || check.itemStatus === "DAMAGED") && !check.issueNote.trim()) {
        errors[item.id] = "Thiếu lý do giao thiếu/hư hỏng";
        continue;
      }
      if (check.itemStatus === "DAMAGED" && !check.proofPhotoUrl && !proofPhotoUrl) {
        errors[item.id] = "Bắt buộc có ảnh bằng chứng hư hỏng";
        continue;
      }
      if (!check.checked) {
        errors[item.id] = "Chưa tick xác nhận đã kiểm đếm";
      }
    }
    return errors;
  }, [shipmentItems, itemChecks, proofPhotoUrl]);

  const hasChecklistBlockingErrors = shipmentItems.length > 0 && Object.keys(itemValidationErrors).length > 0;

  function applyQrValue(value: string) {
    const rawVal = value.trim();
    if (!rawVal) return;
    const upperRaw = rawVal.toUpperCase();
    const shipmentCode = shipmentCodeFromQr(rawVal);
    const extractedLotCode = extractLotCodeFromQr(rawVal);
    setQrValue(rawVal);
    const matchedItem = shipmentItems.find(
      (item) =>
        (item.qrCode &&
          (item.qrCode.trim().toUpperCase() === upperRaw ||
            item.qrCode.trim().toUpperCase() === extractedLotCode)) ||
        (item.lotCode && item.lotCode.trim().toUpperCase() === extractedLotCode) ||
        (item.orderCode && item.orderCode.trim().toUpperCase() === upperRaw)
    );
    if (matchedItem) {
      setItemChecks((prev) => ({
        ...prev,
        [matchedItem.id]: {
          ...(prev[matchedItem.id] ?? {
            scannedQrCode: rawVal,
            receivedQuantity: String(matchedItem.plannedQuantity),
            damagedQuantity: "0",
            itemStatus: "DELIVERED",
            issueNote: "",
            checked: true,
          }),
          scannedQrCode: rawVal,
          checked: true,
        },
      }));
      toast.success(`Đã quét QR cho dòng ${matchedItem.productName || matchedItem.lotCode || matchedItem.id}.`);
      return;
    }
    const found = shipments.find(
      (shipment) =>
        shipment.shipmentCode.toUpperCase() === shipmentCode.toUpperCase() ||
        shipment.orderCodes.some((code) => code.trim().toUpperCase() === upperRaw) ||
        (shipment.lotCode &&
          (shipment.lotCode.trim().toUpperCase() === upperRaw ||
            shipment.lotCode.trim().toUpperCase() === extractedLotCode))
    );
    if (found) {
      setSelectedShipmentCode(found.shipmentCode);
      toast.success(`Đã nhận diện chuyến ${found.shipmentCode}.`);
      return;
    }
    const foundBatch = farmerBatches.find(
      (b) => b.code.toUpperCase() === extractedLotCode || b.code.toUpperCase() === upperRaw
    );
    if (foundBatch) {
      setSelectedBatchCode(foundBatch.code);
      toast.success(`Đã nhận diện mã QR lô nông sản ${foundBatch.code} (${foundBatch.product}).`);
      document.getElementById(`farmer-lot-${foundBatch.code}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    toast.error(`Không tìm thấy chuyến, đơn hoặc lô ${rawVal}. Vui lòng kiểm tra mã QR.`);
  }

  function tryJsQrScaled(image: HTMLImageElement, maxSide: number, padding = 24): string | null {
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.max(1, Math.round(image.naturalWidth * scale));
    const h = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w + padding * 2;
    canvas.height = h + padding * 2;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, padding, padding, w, h);
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "attemptBoth" });
    return result?.data ?? null;
  }

  function decodeQrImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setQrPreviewUrl(reader.result);
    };
    reader.readAsDataURL(file);
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = async () => {
      try {
        let decoded =
          tryJsQrScaled(image, 1400, 24) ??
          tryJsQrScaled(image, 800, 32) ??
          tryJsQrScaled(image, 480, 24);

        if (!decoded && typeof window !== "undefined" && "BarcodeDetector" in window) {
          try {
            const Detector = (window as unknown as {
              BarcodeDetector: new (opts: { formats: string[] }) => {
                detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
              };
            }).BarcodeDetector;
            const detector = new Detector({ formats: ["qr_code"] });
            const found = await detector.detect(image);
            decoded = found.find((item) => item.rawValue)?.rawValue ?? null;
          } catch {
            // Fall through to error toast if native detector is unavailable
          }
        }

        if (!decoded) {
          toast.error("Không đọc được QR từ ảnh này. Hãy chọn ảnh rõ nét hơn hoặc nhập mã thủ công.");
        } else {
          applyQrValue(decoded);
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      toast.error("Không thể mở ảnh QR đã chọn.");
    };
    image.src = objectUrl;
  }

  async function receiveShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedShipment) {
      toast.error("Hãy quét QR hoặc chọn một chuyến cần tiếp nhận.");
      return;
    }
    if (!receiverName.trim()) {
      toast.error("Vui lòng nhập người tiếp nhận.");
      return;
    }
    if (!receiverPhone.trim()) {
      toast.error("Vui lòng nhập số điện thoại người tiếp nhận.");
      return;
    }
    if (!/^\+?[0-9 ]{9,15}$/.test(receiverPhone.trim())) {
      toast.error("Số điện thoại người tiếp nhận không hợp lệ.");
      return;
    }
    if (selectedShipment.status === "RECEIVED") {
      toast.info("Chuyến này đã được tiếp nhận. Đang mở lịch sử biên nhận.");
      router.push("/dashboard/distributor/history");
      return;
    }
    if (!canConfirmReceipt) {
      toast.error(
        selectedShipment.status === "PREPARING"
          ? "Chuyến chưa xuất phát. Hãy mở chi tiết chuyến và bấm “Xuất phát & Bật GPS” trước."
          : "Chuyến cần được xác nhận đã giao trước khi lập biên nhận."
      );
      return;
    }

    if (loadingItems) {
      toast.info("Đang tải danh sách dòng hàng, vui lòng chờ...");
      return;
    }
    if (itemsLoadError) {
      toast.error(itemsLoadError);
      return;
    }

    setIsReceiving(true);
    if (shipmentItems.length > 0) {
      if (hasChecklistBlockingErrors) {
        const firstErr = Object.values(itemValidationErrors)[0];
        toast.error(firstErr || "Vui lòng kiểm đếm đầy đủ và đúng QR cho từng dòng hàng.");
        setIsReceiving(false);
        return;
      }
      const payload: ReceiveShipmentItemsInput = {
        receiverName: receiverName.trim(),
        receiverPhone: receiverPhone.trim() || undefined,
        note: note.trim() || undefined,
        proofPhotoUrl,
        receivedAt: new Date().toISOString(),
        items: shipmentItems
          .filter((item) => item.itemStatus !== "CANCELLED")
          .map((item) => {
            const check = itemChecks[item.id];
            return {
              shipmentItemId: item.id,
              scannedQrCode: check?.scannedQrCode.trim() || undefined,
              receivedQuantity: Number(check?.receivedQuantity ?? item.plannedQuantity),
              damagedQuantity: Number(check?.damagedQuantity ?? 0),
              itemStatus: check?.itemStatus ?? "DELIVERED",
              issueNote: check?.issueNote.trim() || undefined,
              proofPhotoUrl: check?.proofPhotoUrl || undefined,
            };
          }),
      };
      try {
        const updated = await distributorService.receiveShipmentItems(selectedShipment.shipmentCode, payload);
        setShipments((current) => current.map((s) => (s.shipmentCode === updated.shipmentCode ? updated : s)));
        toast.success(`Đã xác nhận tiếp nhận theo từng dòng hàng cho chuyến ${updated.shipmentCode}.`);
        router.push("/dashboard/distributor/history");
      } catch (error) {
        toast.error(`Không thể lưu biên nhận theo dòng: ${getApiErrorMessage(error)}`);
      } finally {
        setIsReceiving(false);
      }
      return;
    }

    const receipt: ShipmentReceipt = {
      receiverName: receiverName.trim(),
      receiverPhone: receiverPhone.trim() || undefined,
      note: note.trim() || undefined,
      qrValue: qrValue || `AGRITRACE-${selectedShipment.shipmentCode}`,
      proofPhotoUrl,
      receivedAt: new Date().toISOString(),
    };

    try {
      const updated = await distributorService.receiveShipment(selectedShipment.shipmentCode, receipt);
      setShipments((current) => [updated, ...current.filter((item) => item.shipmentCode !== updated.shipmentCode)]);
      toast.success(`Đã xác nhận tiếp nhận ${updated.shipmentCode}.`);
      router.push("/dashboard/distributor/history");
    } catch (error) {
      toast.error(`Không thể lưu biên nhận: ${getApiErrorMessage(error)}`);
    } finally {
      setIsReceiving(false);
    }
  }

  return (
    <div className="space-y-6">
      <DistributorPageHeader title="Tiếp Nhận Hàng & QR Code" description="Quét QR chuyến hàng, đối chiếu thông tin lô và lập biên nhận tại điểm giao." icon={PackageCheck} />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        <section className="xl:col-span-2 bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
          <h2 className="font-bold text-sm text-gray-900 flex items-center gap-2"><QrCode size={18} className="text-amber-700" /> Quét / nhập mã QR</h2>
          <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">Tải ảnh QR của chuyến hàng hoặc nhập chuỗi mã để hệ thống chọn đúng phiếu tiếp nhận.</p>
          <div className="mt-5 rounded-2xl border-2 border-dashed border-amber-200 bg-amber-50/50 p-6 text-center">
            {qrPreviewUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrPreviewUrl}
                  alt="Ảnh QR đã chọn"
                  className="mx-auto h-32 w-32 rounded-xl border border-amber-200 bg-white object-contain p-1.5 shadow-xs"
                />
                <p className="text-xs font-bold text-emerald-800 mt-3">
                  {qrValue ? `Đã quét mã: ${qrValue}` : "Ảnh QR đã chọn"}
                </p>
              </>
            ) : (
              <>
                <div className="mx-auto w-12 h-12 rounded-2xl bg-white border border-amber-100 flex items-center justify-center text-amber-700"><ScanLine size={24} /></div>
                <p className="text-xs font-bold text-amber-950 mt-3">Quét QR từ ảnh</p>
                <p className="text-[11px] text-amber-800/70 mt-1">Hỗ trợ ảnh QR rõ nét của phiếu vận chuyển.</p>
              </>
            )}
            <button type="button" onClick={() => fileInputRef.current?.click()} className="mt-4 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"><Upload size={14} /> {qrPreviewUrl ? "Chọn ảnh QR khác" : "Chọn ảnh QR"}</button>
            <input ref={fileInputRef} onChange={decodeQrImage} type="file" accept="image/*" className="hidden" />
          </div>
          <div className="relative mt-4"><QrCode size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={qrValue} onChange={(event) => setQrValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyQrValue(qrValue); } }} placeholder="Nhập mã chuyến (SHIP-...), mã đơn (AGRI-...) hoặc mã lô" className="w-full h-10 pl-9 pr-3 rounded-xl border border-gray-200 bg-gray-50 text-xs outline-none focus:bg-white focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10" /></div>
          <button type="button" onClick={() => qrValue && applyQrValue(qrValue)} className="mt-2 text-xs font-bold text-amber-700 hover:underline">Xác nhận mã đã nhập</button>
          <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50 p-3 text-[11px] text-blue-900 flex items-start gap-2"><Camera size={15} className="shrink-0 mt-0.5" />Để dùng camera trực tiếp, hãy mở mã QR bằng thiết bị có camera hoặc tải ảnh QR vào khung này. Mã QR được xử lý ngay trên trình duyệt.</div>
        </section>

        <section className="xl:col-span-3 bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-gray-100"><h2 className="font-bold text-sm text-gray-900">Xác nhận tiếp nhận</h2><p className="text-xs text-gray-500 mt-1">Kiểm tra chuyến, điều kiện bảo quản và người nhận trước khi xác nhận.</p></div>
          <form onSubmit={receiveShipment} className="p-5 space-y-4">
            <label className="block space-y-1"><span className="text-[11px] font-bold text-gray-600">Chuyến hàng *</span><select value={selectedShipmentCode} onChange={(event) => setSelectedShipmentCode(event.target.value)} className="field"><option value="">Chọn chuyến hàng giao khách</option>{shipments.filter((shipment) => shipment.status !== "CANCELLED" && !shipment.destinationWarehouseId).map((shipment) => <option key={shipment.shipmentCode} value={shipment.shipmentCode}>{shipment.shipmentCode} — {shipment.destination}</option>)}</select></label>
            {selectedShipment ? <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-mono font-bold text-amber-900">{selectedShipment.shipmentCode}</p><p className="font-semibold text-gray-900 mt-1">{selectedShipment.productSummary}</p></div><ShipmentStatusBadge status={selectedShipment.status} /></div><div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-gray-600"><p>Điểm giao: <strong className="text-gray-800">{selectedShipment.destination}</strong></p><p>Tài xế: <strong className="text-gray-800">{selectedShipment.driverName}</strong></p><p>Lô: <strong className="font-mono text-gray-800">{selectedShipment.lotCode || "—"}</strong></p><p>Nhiệt độ hiện tại: <strong className="text-blue-700">{shipmentTemperature(selectedShipment)}</strong></p></div><Link href={`/dashboard/distributor/shipments/${encodeURIComponent(selectedShipment.shipmentCode)}`} className="inline-block mt-3 text-[11px] font-bold text-amber-700 hover:underline">Xem hành trình trước khi nhận →</Link></div> : <div className="rounded-xl border border-dashed border-gray-200 p-5 text-center text-xs text-gray-500">Chưa có chuyến nào được chọn.</div>}
            {selectedShipment && !canConfirmReceipt && selectedShipment.status !== "RECEIVED" && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-950">
                <p className="font-bold">Chưa thể lập biên nhận cho chuyến đang {selectedShipment.status === "PREPARING" ? "chuẩn bị" : "vận chuyển"}.</p>
                <p className="mt-1 text-amber-900">Cần theo đúng luồng: Chuẩn bị → Xuất phát → Đã giao → Tiếp nhận.</p>
                <Link href={`/dashboard/distributor/shipments/${encodeURIComponent(selectedShipment.shipmentCode)}`} className="mt-2 inline-block font-extrabold text-amber-800 underline">Mở chuyến để cập nhật trạng thái</Link>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Input label="Người tiếp nhận *" value={receiverName} onChange={setReceiverName} placeholder="Họ và tên người nhận" required /><Input label="Số điện thoại *" value={receiverPhone} onChange={setReceiverPhone} placeholder="09xx xxx xxx" required type="tel" /></div>
            <label className="block space-y-1"><span className="text-[11px] font-bold text-gray-600">Ghi chú biên nhận</span><textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="Ví dụ: Nhận đủ hàng, bao bì nguyên vẹn, nhiệt độ đạt yêu cầu." className="field h-auto py-2 resize-y" /></label>
            <DeliveryProofPicker
              value={proofPhotoUrl}
              onChange={setProofPhotoUrl}
              accent="emerald"
              label="Ảnh bàn giao thực tế (tùy chọn · tự nén nhỏ)"
              disabled={isReceiving || !selectedShipment}
            />
            {selectedShipment && loadingItems && (
              <p className="text-xs text-gray-500">Đang tải danh sách dòng hàng của chuyến...</p>
            )}
            {selectedShipment && itemsLoadError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {itemsLoadError} Không thể xác nhận tiếp nhận khi chưa tải được danh sách dòng hàng.
              </div>
            )}
            {selectedShipment && shipmentItems.length > 0 && (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-gray-900">
                    Checklist kiểm đếm từng dòng hàng ({shipmentItems.length} dòng)
                  </h3>
                  <span className="text-[11px] font-semibold text-amber-800">
                    Bắt buộc kiểm đủ từng dòng trước khi chốt chuyến
                  </span>
                </div>
                {shipmentItems.map((item) => {
                  const check = itemChecks[item.id] ?? {
                    scannedQrCode: "",
                    receivedQuantity: String(item.plannedQuantity),
                    damagedQuantity: "0",
                    itemStatus: "DELIVERED" as const,
                    issueNote: "",
                    checked: false,
                  };
                  const err = itemValidationErrors[item.id];
                  const qrMatch =
                    !item.qrCode ||
                    (check.scannedQrCode.trim() &&
                      check.scannedQrCode.trim().toUpperCase() === item.qrCode.trim().toUpperCase());
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border bg-white p-3.5 text-xs space-y-2.5 ${
                        err ? "border-rose-200" : "border-emerald-200"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-gray-900">
                            {item.productName || item.productId || `Dòng #${item.orderItemId}`}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Đơn: <strong className="font-mono text-gray-800">{item.orderCode || "—"}</strong> · Lô:{" "}
                            <strong className="font-mono text-gray-800">{item.lotCode || "—"}</strong> · Kế hoạch:{" "}
                            <strong>
                              {item.plannedQuantity} {item.unit}
                            </strong>
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            !check.scannedQrCode.trim() && item.qrCode
                              ? "bg-amber-100 text-amber-800"
                              : qrMatch
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {!check.scannedQrCode.trim() && item.qrCode
                            ? "Chưa quét QR"
                            : qrMatch
                              ? "Khớp QR"
                              : "Sai QR"}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <label className="block space-y-1 sm:col-span-2">
                          <span className="text-[10px] font-bold text-gray-600">
                            Mã QR quét {item.qrCode ? `(kỳ vọng: ${item.qrCode})` : ""}
                          </span>
                          <input
                            type="text"
                            value={check.scannedQrCode}
                            onChange={(e) =>
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: { ...check, scannedQrCode: e.target.value },
                              }))
                            }
                            placeholder="Nhập hoặc quét mã QR của dòng này"
                            className="field"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-gray-600">Thực nhận ({item.unit})</span>
                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            max={item.plannedQuantity}
                            value={check.receivedQuantity}
                            onChange={(e) => {
                              const nextRec = e.target.value;
                              const dmgNum = Number(check.damagedQuantity || 0);
                              const recNum = Number(nextRec || 0);
                              const autoStatus: "DELIVERED" | "PARTIAL" | "DAMAGED" =
                                dmgNum > 0 ? "DAMAGED" : recNum < item.plannedQuantity ? "PARTIAL" : "DELIVERED";
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...check,
                                  receivedQuantity: nextRec,
                                  itemStatus: autoStatus,
                                },
                              }));
                            }}
                            className="field"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-gray-600">Hư hỏng ({item.unit})</span>
                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            max={item.plannedQuantity}
                            value={check.damagedQuantity}
                            onChange={(e) => {
                              const nextDmg = e.target.value;
                              const dmgNum = Number(nextDmg || 0);
                              const recNum = Number(check.receivedQuantity || 0);
                              const autoStatus: "DELIVERED" | "PARTIAL" | "DAMAGED" =
                                dmgNum > 0 ? "DAMAGED" : recNum < item.plannedQuantity ? "PARTIAL" : "DELIVERED";
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...check,
                                  damagedQuantity: nextDmg,
                                  itemStatus: autoStatus,
                                },
                              }));
                            }}
                            className="field"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[10px] font-bold text-gray-600">Trạng thái dòng</span>
                          <select
                            value={check.itemStatus}
                            onChange={(e) =>
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...check,
                                  itemStatus: e.target.value as "DELIVERED" | "PARTIAL" | "DAMAGED",
                                },
                              }))
                            }
                            className="field"
                          >
                            <option value="DELIVERED">Đủ hàng (DELIVERED)</option>
                            <option value="PARTIAL">Giao thiếu (PARTIAL)</option>
                            <option value="DAMAGED">Hư hỏng (DAMAGED)</option>
                          </select>
                        </label>
                        <label className="block space-y-1 sm:col-span-2">
                          <span className="text-[10px] font-bold text-gray-600">
                            Lý do {check.itemStatus !== "DELIVERED" ? "*" : "(tùy chọn)"}
                          </span>
                          <input
                            type="text"
                            value={check.issueNote}
                            onChange={(e) =>
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: { ...check, issueNote: e.target.value },
                              }))
                            }
                            placeholder="Nhập lý do nếu giao thiếu hoặc hư hỏng"
                            className="field"
                          />
                        </label>
                      </div>

                      {check.itemStatus === "DAMAGED" && (
                        <DeliveryProofPicker
                          value={check.proofPhotoUrl}
                          onChange={(url) =>
                            setItemChecks((prev) => ({
                              ...prev,
                              [item.id]: { ...check, proofPhotoUrl: url },
                            }))
                          }
                          accent="amber"
                          label="Ảnh bằng chứng hư hỏng *"
                          disabled={isReceiving}
                        />
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-gray-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={check.checked}
                            onChange={(e) =>
                              setItemChecks((prev) => ({
                                ...prev,
                                [item.id]: { ...check, checked: e.target.checked },
                              }))
                            }
                            className="rounded border-gray-300"
                          />
                          Đã kiểm đếm dòng hàng này
                        </label>
                        {err && <span className="text-[11px] font-semibold text-rose-600">{err}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <button
              disabled={isReceiving || !selectedShipment || !canConfirmReceipt || loadingItems || Boolean(itemsLoadError) || hasChecklistBlockingErrors}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <CheckCircle2 size={15} />
              {isReceiving ? "Đang xác nhận..." : canConfirmReceipt ? "Xác nhận tiếp nhận hàng" : "Cần cập nhật hành trình trước"}
            </button>
          </form>
        </section>
      </div>

      {/* KHỐI TIẾP NHẬN LÔ NÔNG SẢN TẠI VƯỜN DÀNH CHO TÀI XẾ (DRIVER PICKUP) */}
      <section className="bg-white rounded-2xl border border-amber-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Truck size={18} className="text-amber-700" />
            <h2 className="font-bold text-sm text-gray-900">
              Tiếp Nhận Lô Thu Hoạch Tại Vườn Bằng Quét Mã QR (Lô Đã Duyệt Xuất Kho)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {warehouseDestinations.length > 0 && (
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                <span>Kho đích nhận hàng:</span>
                <select
                  value={pickupWarehouseId}
                  onChange={(e) => setPickupWarehouseId(e.target.value)}
                  className="h-8 rounded-xl border border-amber-300 bg-amber-50/40 px-2.5 text-xs font-medium text-gray-800"
                >
                  {warehouseDestinations.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code ? `[${w.code}] ` : ""}
                      {w.name} — {w.location}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className="text-xs text-gray-500">
              Tài xế đến vườn quét mã QR ➔ Tự động gán kho đích &amp; kích hoạt &quot;Đang vận chuyển&quot;
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {farmerBatches
            .filter((b) => b.status === "Đã duyệt xuất kho")
            .map((lot) => {
              const isMoving = isLotMoving(lot.transportStatus);
              const isAtDest = isLotDeliveredOrReceived(lot.transportStatus);
              const isHighlighted = selectedBatchCode.toUpperCase() === lot.code.toUpperCase();
              const linkedShipment = shipmentByLotCode.get(lot.code.toUpperCase());
              const alreadyAllocated = Boolean(linkedShipment) || isMoving || isAtDest;

              return (
                <div
                  id={`farmer-lot-${lot.code}`}
                  key={lot.code}
                  className={`p-4 rounded-xl border transition-all ${
                    isHighlighted ? "ring-2 ring-amber-500 border-amber-500 shadow-sm " : ""
                  }${
                    isMoving
                      ? "bg-blue-50/70 border-blue-200"
                      : isAtDest
                      ? "bg-emerald-50/50 border-emerald-200"
                      : "bg-white border-gray-200 hover:border-amber-400"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-xs text-amber-900 bg-amber-100 px-2 py-0.5 rounded">
                      #{lot.code}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isMoving
                          ? "bg-blue-100 text-blue-800"
                          : isAtDest
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {lot.transportStatus || "Chưa vận chuyển"}
                    </span>
                  </div>
                  <h4 className="font-bold text-gray-900 text-xs mt-2">{lot.product}</h4>
                  <div className="text-[11px] text-gray-500 mt-1 space-y-0.5">
                    <div>Sản lượng: <strong>{lot.qty} {lot.unit || "kg"}</strong></div>
                    <div>
                      Điểm đến: <strong>{lot.transportDestination || "Kho phân phối"}</strong>
                      {lot.targetWarehouseId && (
                        <span className="ml-1.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Đích danh
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2">
                    {isMoving ? (
                      <div className="w-full flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-blue-700 flex items-center gap-1">
                          <Truck size={12} className="animate-pulse" /> Đang vận chuyển
                        </span>
                        {linkedShipment && (
                          <Link
                            href={`/dashboard/distributor/shipments/${encodeURIComponent(linkedShipment.shipmentCode)}`}
                            className="text-[11px] font-bold text-amber-700 hover:underline"
                          >
                            {linkedShipment.shipmentCode} →
                          </Link>
                        )}
                      </div>
                    ) : isAtDest ? (
                      <div className="w-full flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 size={12} /> {lot.transportStatus || "Đã giao kho đích"}
                        </span>
                        {linkedShipment && (
                          <Link
                            href={`/dashboard/distributor/shipments/${encodeURIComponent(linkedShipment.shipmentCode)}`}
                            className="text-[11px] font-bold text-emerald-700 hover:underline"
                          >
                            {linkedShipment.shipmentCode} →
                          </Link>
                        )}
                      </div>
                    ) : linkedShipment ? (
                      <div className="w-full flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-amber-800">Đã phân vào chuyến</span>
                        <Link
                          href={`/dashboard/distributor/shipments/${encodeURIComponent(linkedShipment.shipmentCode)}`}
                          className="text-[11px] font-bold text-amber-700 hover:underline"
                        >
                          {linkedShipment.shipmentCode} →
                        </Link>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isPickingUpBatch || alreadyAllocated}
                        onClick={() => handleFarmerBatchPickup(lot)}
                        className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <QrCode size={13} />
                        Quét QR Nhận Hàng Lên Xe
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </section>
      <style jsx>{`.field { width: 100%; height: 2.5rem; border: 1px solid #e5e7eb; border-radius: .75rem; padding: 0 .75rem; font-size: .75rem; outline: none; background: #fff; } .field:focus { border-color: #d97706; box-shadow: 0 0 0 4px rgba(217, 119, 6, .1); }`}</style>
    </div>
  );
}

function Input({ label, value, onChange, placeholder, required, type = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; required?: boolean; type?: "text" | "tel" }) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-bold text-gray-600">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
        className="w-full h-10 rounded-xl border border-gray-200 bg-white px-3 text-xs text-gray-900 outline-none focus:border-amber-600 focus:ring-4 focus:ring-amber-600/10"
      />
    </label>
  );
}
