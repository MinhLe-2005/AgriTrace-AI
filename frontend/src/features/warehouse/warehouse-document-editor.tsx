"use client";
import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Camera, CheckCircle2, Plus, Search, Trash2, X } from "lucide-react";
import { warehouseService as service } from "@/services/warehouse.service";
import { getApiErrorMessage, resolveBackendUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { LotQrReader, readLotCode } from "@/components/ui/lot-qr-reader";
import {
  documentLineError,
  eligibleIssueBalances,
  matchesFefoLines,
  warehouseToday,
} from "./warehouse-document-rules";
import type {
  Warehouse,
  StorageLocation,
  Balance,
  DocumentType,
  DocumentLine,
  Allocation,
  LotSummary,
  WarehouseDocument,
} from "@/types/warehouse";

type DraftLine = Omit<DocumentLine, "quantityKg"> & {
  quantityKg: number | null;
};
const emptyLine = (): DraftLine => ({
  lotId: "",
  locationId: "",
  quantityKg: null,
  damagedKg: 0,
  defectReason: "",
});

interface Props {
  warehouseId: string;
  type: DocumentType;
  warehouses: Warehouse[];
  locations: StorageLocation[];
  balances: Balance[];
  busy: boolean;
  initialLine?: { lotId: string; locationId: string } | null;
  initialTargetWarehouseId?: string;
  initialLotSearch?: string;
  editingDocument?: WarehouseDocument | null;
  run: (action: () => Promise<unknown>, message?: string) => Promise<boolean>;
  close: () => void;
  onOrderOutbound?: () => void;
  onCompleted?: (doc: WarehouseDocument) => void;
}
const names: Record<DocumentType, string> = {
  INBOUND: "nhập kho",
  OUTBOUND: "xuất kho",
  COUNT: "kiểm kê",
  ADJUSTMENT: "điều chỉnh",
  TRANSFER: "chuyển kho",
  RETURN_IN: "hoàn nhập KCS",
  DISPOSAL: "xuất hủy hàng hỏng",
};

function expiryLabel(value: string) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function searchable(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLocaleLowerCase("vi-VN")
    .trim();
}

export function WarehouseDocumentEditor({
  warehouseId,
  type,
  warehouses,
  locations,
  balances,
  busy,
  initialLine,
  initialTargetWarehouseId,
  initialLotSearch = "",
  editingDocument,
  run,
  close,
  onOrderOutbound,
  onCompleted,
}: Props) {
  const client = useQueryClient();
  const [persistedDraftId, setPersistedDraftId] = useState<string | null>(
    editingDocument?.id ?? null
  );
  const [lines, setLines] = useState<DraftLine[]>(() =>
    editingDocument?.lines.length
      ? editingDocument.lines.map((l) => ({
          lotId: l.lotId,
          locationId: l.locationId,
          targetLocationId: l.targetLocationId ?? undefined,
          quantityKg: l.quantityKg,
          damagedKg: l.damagedKg ?? 0,
          defectReason: l.defectReason ?? "",
          defectEvidenceUrl: l.defectEvidenceUrl ?? null,
        }))
      : initialLine
        ? [{ lotId: initialLine.lotId, locationId: initialLine.locationId, quantityKg: null }]
        : [emptyLine()]
  );
  const [scanned, setScanned] = useState<LotSummary[]>([]);
  const [readingLot, setReadingLot] = useState(false);
  const [target, setTarget] = useState(
    editingDocument?.targetWarehouseId ?? initialTargetWarehouseId ?? ""
  );
  const [shipmentCode, setShipmentCode] = useState(
    editingDocument?.shipmentCode ?? ""
  );
  const [lotSearch, setLotSearch] = useState(initialLotSearch);
  const [showLotTools, setShowLotTools] = useState(
    !(type === "INBOUND" && !!initialLine?.lotId)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [fefoSuggestion, setFefoSuggestion] = useState<Allocation[] | null>(
    null
  );
  const [checkingFefo, setCheckingFefo] = useState(false);
  const [manualLotCodes, setManualLotCodes] = useState<Record<number, string>>({});
  const confirmOnSubmitRef = useRef(true);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);

  const lotQuery = useQuery({
    queryKey: ["warehouse", warehouseId, "lots"],
    queryFn: () => service.lots(warehouseId),
    enabled: type === "INBOUND",
    retry: false,
  });

  const destinationsQuery = useQuery({
    queryKey: ["warehouse", "destinations"],
    queryFn: service.destinations,
    enabled: type === "TRANSFER",
    retry: false,
  });

  const transferTargets = (() => {
    const byId = new Map<
      string,
      { id: string; code?: string | null; name: string; province?: string | null }
    >();
    const self = warehouses.find((w) => w.id === warehouseId && w.active);
    if (self) {
      byId.set(self.id, {
        id: self.id,
        code: self.code,
        name: self.name,
        province: self.province,
      });
    }
    for (const w of warehouses) {
      if (w.active && !byId.has(w.id)) {
        byId.set(w.id, {
          id: w.id,
          code: w.code,
          name: w.name,
          province: w.province,
        });
      }
    }
    for (const d of destinationsQuery.data ?? []) {
      if (!byId.has(d.id)) {
        byId.set(d.id, {
          id: d.id,
          code: d.code,
          name: d.name,
          province: d.province,
        });
      }
    }
    return [...byId.values()];
  })();

  const issue = type === "OUTBOUND" || type === "TRANSFER";
  const issueStock = warehouses.find(
    (warehouse) => warehouse.id === warehouseId
  )?.active
    ? eligibleIssueBalances(warehouseId, balances, locations, warehouseToday())
    : [];
  const sourceBalances = issue ? issueStock : balances;
  const inboundLots = [
    ...new Map(
      [...scanned, ...(lotQuery.data ?? [])].map((l) => [l.id, l])
    ).values(),
  ];
  const lots: Pick<LotSummary, "id" | "productId" | "productName" | "lotCode" | "expiryDate">[] =
    type === "INBOUND"
      ? inboundLots
      : [
          ...new Map(
            sourceBalances.map((b) => [
              b.lotId,
              {
                id: b.lotId,
                productId: b.productId,
                productName: b.productName,
                lotCode: b.lotCode,
                expiryDate: b.expiryDate,
              },
            ])
          ).values(),
        ];
  const matchingLotIds = new Set(
    lots
      .filter((lot) =>
        searchable(`${lot.productName ?? ""} ${lot.productId} ${lot.lotCode}`).includes(
          searchable(lotSearch)
        )
      )
      .map((lot) => lot.id)
  );
  const count = type === "COUNT" || type === "ADJUSTMENT";
  const currentWarehouse = warehouses.find(
    (warehouse) => warehouse.id === warehouseId
  );
  const totalKg =
    lines.reduce(
      (sum, line) =>
        sum +
        (line.quantityKg !== null && Number.isFinite(line.quantityKg)
          ? Math.round(line.quantityKg * 1000)
          : 0),
      0
    ) / 1000;

  function update(index: number, patch: Partial<DraftLine>) {
    setLines((previous) =>
      previous.map((l, i) => (i === index ? { ...l, ...patch } : l))
    );
    setFormError(null);
    setFefoSuggestion(null);
  }

  function removeLine(index: number) {
    setLines((previous) => previous.filter((_, i) => i !== index));
    setFormError(null);
    setFefoSuggestion(null);
  }

  function chooseLot(index: number, lotId: string) {
    const positions = issueStock.filter((balance) => balance.lotId === lotId);
    update(index, {
      lotId,
      quantityKg: null,
      ...(issue
        ? { locationId: positions.length === 1 ? positions[0].locationId : "" }
        : {}),
    });
  }

  async function lookupLot(raw: string, targetLineIndex?: number) {
    const code = readLotCode(raw);
    if (!code) {
      setFormError("Nhập mã lô hoặc quét tem có mã lô hợp lệ.");
      return;
    }
    const existing = inboundLots.find(
      (item) => item.lotCode.trim().toLowerCase() === code.trim().toLowerCase()
    );
    if (existing) {
      if (targetLineIndex != null) {
        chooseLot(targetLineIndex, existing.id);
      } else {
        setLines((previous) => {
          const blank = previous.findIndex((line) => !line.lotId);
          if (blank < 0 && previous.some((line) => line.lotId === existing.id))
            return previous;
          if (blank < 0) return [...previous, { ...emptyLine(), lotId: existing.id }];
          return previous.map((line, i) =>
            i === blank ? { ...line, lotId: existing.id, quantityKg: null } : line
          );
        });
      }
      setLotSearch("");
      return;
    }
    setReadingLot(true);
    setFormError(null);
    try {
      const lot = await service.lotByCode(warehouseId, code);
      setScanned((previous) => [
        lot,
        ...previous.filter((item) => item.id !== lot.id),
      ]);
      setLotSearch("");
      setLines((previous) => {
        if (targetLineIndex != null) {
          return previous.map((line, i) =>
            i === targetLineIndex ? { ...line, lotId: lot.id, quantityKg: null } : line
          );
        }
        const blank = previous.findIndex((line) => !line.lotId);
        if (blank < 0 && previous.some((line) => line.lotId === lot.id))
          return previous;
        if (blank < 0) return [...previous, { ...emptyLine(), lotId: lot.id }];
        return previous.map((line, i) =>
          i === blank ? { ...line, lotId: lot.id, quantityKg: null } : line
        );
      });
    } catch (error) {
      setFormError(getApiErrorMessage(error));
    } finally {
      setReadingLot(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const note = String(data.get("note") ?? "").trim();
    setFormError(null);
    setFefoSuggestion(null);

    if (
      !lines.every(
        (line): line is DocumentLine =>
          line.quantityKg !== null && Number.isFinite(line.quantityKg)
      )
    ) {
      setFormError(
        "Nhập số lượng thực tế cho từng dòng. Nếu không còn hàng, nhập rõ số 0."
      );
      return;
    }

    const validationError = documentLineError(
      type,
      lines,
      warehouseId,
      target,
      type === "DISPOSAL" ? balances : issueStock
    );
    if (validationError) {
      setFormError(validationError);
      return;
    }

    if ((type === "RETURN_IN" || type === "DISPOSAL") && !note) {
      setFormError(
        type === "RETURN_IN"
          ? "Vui lòng ghi rõ lý do hoàn nhập (vd: mã đơn, giao thất bại, khách trả hàng)."
          : "Vui lòng ghi rõ lý do/biên bản xuất hủy (hết hạn, hỏng lạnh, dập nát...)."
      );
      return;
    }

    if (type === "INBOUND") {
      for (const [idx, line] of lines.entries()) {
        const dmg = line.damagedKg ?? 0;
        if (dmg > 0 && !(line.defectReason ?? "").trim() && !note) {
          setFormError(
            `Dòng ${idx + 1}: có ${dmg.toLocaleString("vi-VN")} kg hàng lỗi/hỏng — vui lòng nhập lý do để gửi thông báo cho Nông trại.`
          );
          return;
        }
      }
      const accountedByLot = new Map<string, number>();
      for (const line of lines) {
        const lotId = line.lotId.trim();
        const lineGrams =
          Math.round(line.quantityKg * 1000) +
          Math.round((line.damagedKg ?? 0) * 1000);
        accountedByLot.set(lotId, (accountedByLot.get(lotId) ?? 0) + lineGrams);
      }
      for (const lot of inboundLots) {
        if (lot.remainingReceivableKg == null) continue;
        if (
          (accountedByLot.get(lot.id) ?? 0) >
          Math.round(lot.remainingReceivableKg * 1000)
        ) {
          setFormError(
            `Lô ${lot.lotCode} chỉ còn ${lot.remainingReceivableKg.toLocaleString("vi-VN")} kg (gồm thực nhận + hàng hỏng) có thể ghi nhận.`
          );
          return;
        }
      }
    }

    if (type === "OUTBOUND") {
      if (!note) {
        setFormError(
          "Nhập lý do xuất trực tiếp. Nếu xuất cho đơn hàng, hãy sử dụng lượt giữ hàng của đơn."
        );
        return;
      }
      setCheckingFefo(true);
      try {
        const demands = new Map<string, number>();
        for (const line of lines) {
          const match = issueStock.find(
            (balance) => balance.lotId === line.lotId
          );
          if (!match) {
            setFormError("Dữ liệu tồn kho đã thay đổi, vui lòng chọn lại lô.");
            return;
          }
          demands.set(
            match.productId,
            (demands.get(match.productId) ?? 0) +
              Math.round(line.quantityKg * 1000)
          );
        }
        const suggested: Allocation[] = [];
        for (const [product, grams] of demands) {
          suggested.push(
            ...(await service.fefo(warehouseId, product, grams / 1000))
          );
        }
        if (!matchesFefoLines(lines, suggested)) {
          if (
            suggested.some(
              (allocation) =>
                !issueStock.some(
                  (balance) => balance.id === allocation.balanceId
                )
            )
          ) {
            await client.invalidateQueries({
              queryKey: ["warehouse", warehouseId, "stock"],
            });
          }
          setFefoSuggestion(suggested);
          setFormError(
            "Có lô hạn dùng gần hơn cần ưu tiên xuất trước. Áp dụng gợi ý bên dưới rồi kiểm tra lại trước khi lưu."
          );
          return;
        }
      } catch (error) {
        setFormError(getApiErrorMessage(error));
        return;
      } finally {
        setCheckingFefo(false);
      }
    }

    const inboundIds = new Set(lines.map((line) => line.lotId.trim()));
    if (type === "INBOUND" && shipmentCode.trim() && inboundIds.size !== 1) {
      setFormError("Phiếu nhập theo chuyến phải chứa đúng một lô thu hoạch.");
      return;
    }
    const inboundShipmentCode = type === "INBOUND" && inboundIds.size === 1
      ? shipmentCode.trim() || inboundLots.find((lot) => inboundIds.has(lot.id))?.shipmentCode
      : undefined;
    const isSameWarehouseTransfer = type === "TRANSFER" && target === warehouseId;
    const shouldConfirmNow = confirmOnSubmitRef.current;
    let completedDoc: WarehouseDocument | null = null;
    const payload = {
      note,
      targetWarehouseId: type === "TRANSFER" ? target : null,
      reservationId:
        type === "OUTBOUND" ? editingDocument?.reservationId ?? undefined : undefined,
      inTransit: type === "TRANSFER" && !isSameWarehouseTransfer,
      shipmentCode:
        type === "TRANSFER" && !isSameWarehouseTransfer
          ? shipmentCode.trim() || undefined
          : type === "RETURN_IN"
            ? shipmentCode.trim() || undefined
            : inboundShipmentCode,
      lines: lines.map((l) => ({
        ...l,
        lotId: l.lotId.trim(),
        targetLocationId:
          type === "TRANSFER" && isSameWarehouseTransfer
            ? l.targetLocationId || undefined
            : undefined,
        damagedKg: type === "INBOUND" ? (l.damagedKg ?? 0) : 0,
        defectReason:
          type === "INBOUND" && (l.damagedKg ?? 0) > 0
            ? (l.defectReason ?? "").trim() || note || null
            : null,
        defectEvidenceUrl:
          type === "INBOUND" && (l.damagedKg ?? 0) > 0
            ? l.defectEvidenceUrl || null
            : null,
      })),
    };
    const activeDraftId = editingDocument?.id ?? persistedDraftId;
    if (
      await run(
        async () => {
          const savedDraft = activeDraftId
            ? await service.updateDocument(warehouseId, activeDraftId, payload)
            : await service.createDocument(warehouseId, type, payload);
          if (!activeDraftId) {
            setPersistedDraftId(savedDraft.id);
          }
          if (shouldConfirmNow) {
            completedDoc = await service.confirm(warehouseId, savedDraft.id);
            return completedDoc;
          }
          completedDoc = savedDraft;
          return savedDraft;
        },
        shouldConfirmNow
          ? `Đã ${activeDraftId ? "cập nhật" : "lập"} và xác nhận phiếu ${names[type]} — tồn kho đã cập nhật ngay!`
          : activeDraftId
            ? "Đã cập nhật phiếu nháp."
            : "Đã lưu phiếu nháp. Bạn có thể xem lại và xác nhận sau tại tab Phiếu kho."
      )
    ) {
      close();
      if (completedDoc) {
        onCompleted?.(completedDoc);
      }
    }
  }

  return (
    <Modal
      size="wide"
      title={
        (editingDocument ? "Sửa phiếu nháp " : "Lập phiếu ") + names[type]
      }
      onClose={() => {
        if (!busy && !checkingFefo) close();
      }}
    >
      <form
        className="max-h-[78vh] space-y-3.5 overflow-y-auto overscroll-contain pr-1"
        onSubmit={submit}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#576B60]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[#16261E]">
              {currentWarehouse?.name ?? "Đang tải kho"}
            </span>
            <span>·</span>
            <span className="rounded-full bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-semibold capitalize text-[#166534]">
              {names[type]}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {type === "INBOUND" && !showLotTools && (
              <button
                type="button"
                onClick={() => setShowLotTools(true)}
                className="font-semibold text-[#166534] hover:underline"
              >
                + Tìm / quét QR thêm lô
              </button>
            )}
            <span>
              {count ? "Đơn vị: kg · Nhập số lượng thực tế (gồm 0)" : "Đơn vị: kg"}
            </span>
          </div>
        </div>

        {type === "RETURN_IN" && (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            Hàng hoàn nhập sẽ tự động chuyển sang <strong>Giữ kiểm định (KCS)</strong> cho đến khi mở khóa.
          </p>
        )}

        {type === "DISPOSAL" && (
          <p className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950">
            Cho phép chọn lô hết hạn hoặc đang cách ly; không xuất phần đang giữ cho đơn hàng.
          </p>
        )}

        {(type === "DISPOSAL" || type === "ADJUSTMENT") && (
          <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-700" />
            <span>
              <strong>Nguyên tắc 2 người duyệt:</strong> nên <strong>Lưu nháp</strong> để Quản lý kho hoặc nhân sự khác xác nhận.
            </span>
          </p>
        )}

        {type === "OUTBOUND" && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs text-sky-950">
            <span>Hệ thống tự ưu tiên lô gần hạn sử dụng nhất khi xuất kho.</span>
            {onOrderOutbound && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 whitespace-nowrap px-2.5 text-xs"
                disabled={busy || checkingFefo}
                onClick={onOrderOutbound}
              >
                Xuất theo đơn
              </Button>
            )}
          </div>
        )}

        {issue && lots.length === 0 && (
          <p
            role="status"
            className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800"
          >
            Chưa có lô đủ điều kiện xuất (còn hạn, khả dụng, không cách ly).
          </p>
        )}

        {lotQuery.error && (
          <p
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {getApiErrorMessage(lotQuery.error)}
          </p>
        )}

        {(type === "TRANSFER" || type === "RETURN_IN") && (
          <div className="grid gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs sm:grid-cols-2">
            {type === "TRANSFER" && (
              <label
                className={
                  "block space-y-1 text-xs" +
                  (target === warehouseId ? " sm:col-span-2" : "")
                }
              >
                <span className="font-semibold text-[#16261E]">
                  Kho nhận <span className="text-rose-600">*</span>
                </span>
                <Select
                  value={target}
                  required
                  disabled={busy || checkingFefo}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setLines((previous) =>
                      previous.map((l) => ({ ...l, targetLocationId: undefined }))
                    );
                    setFormError(null);
                  }}
                >
                  <option value="">Chọn kho nhận / cùng kho để đổi kệ</option>
                  {transferTargets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.id === warehouseId
                        ? `${w.code ? `[${w.code}] ` : ""}${w.name} (Đổi kệ nội bộ)`
                        : `${w.code ? `[${w.code}] ` : ""}${w.name}${w.province ? ` · ${w.province}` : ""}`}
                    </option>
                  ))}
                </Select>
              </label>
            )}

            {((type === "TRANSFER" && target !== warehouseId) ||
              type === "RETURN_IN") && (
              <label
                className={
                  "block space-y-1 text-xs" +
                  (type !== "TRANSFER" ? " sm:col-span-2" : "")
                }
              >
                <span className="font-semibold text-[#16261E]">
                  {type === "TRANSFER"
                    ? "Mã chuyến (tùy chọn)"
                    : "Mã chuyến hoàn trả (tùy chọn)"}
                </span>
                <Input
                  value={shipmentCode}
                  maxLength={64}
                  disabled={busy || checkingFefo}
                  placeholder="Nhập mã chuyến…"
                  onChange={(event) => setShipmentCode(event.target.value)}
                />
              </label>
            )}

            {type === "TRANSFER" && target && target !== warehouseId && (
              <p className="rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs text-sky-950 sm:col-span-2">
                Chuyển liên kho: thủ kho chi nhánh nhận sẽ chọn kệ khi tiếp nhận hàng.
              </p>
            )}
          </div>
        )}

        {showLotTools && (
          <div className="space-y-2 rounded-2xl border border-[#E4DFD5] bg-white p-3 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#576B60]"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Tìm nhanh lô theo tên nông sản hoặc mã lô"
                  type="search"
                  className="h-9 bg-[#FBF9F5] pl-8 text-xs"
                  placeholder="Tìm nhanh lô theo tên nông sản hoặc mã lô…"
                  value={lotSearch}
                  disabled={busy || checkingFefo}
                  onChange={(event) => setLotSearch(event.target.value)}
                />
              </div>
              {type === "INBOUND" && (
                <LotQrReader onCode={lookupLot} disabled={busy || readingLot} />
              )}
            </div>

            {lotSearch.trim() && matchingLotIds.size === 0 && (
              <p role="status" className="text-xs text-[#576B60]">
                Không tìm thấy lô phù hợp trong danh sách.
              </p>
            )}

            {type === "INBOUND" && lotSearch.trim() && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 px-2.5 text-xs"
                disabled={busy || readingLot}
                onClick={() => lookupLot(lotSearch)}
              >
                Tra mã &ldquo;{lotSearch.trim()}&rdquo; &amp; điền vào phiếu
              </Button>
            )}
            {type === "INBOUND" && readingLot && (
              <p role="status" className="text-xs text-[#166534]">
                Đang tra mã lô…
              </p>
            )}
          </div>
        )}

        {lines.map((line, index) => {
          const selectedLot = lots.find((lot) => lot.id === line.lotId);
          const selectedBalance = sourceBalances.find(
            (balance) =>
              balance.lotId === line.lotId &&
              balance.locationId === line.locationId
          );
          const lineLocations = locations.filter((location) =>
            issue
              ? issueStock.some(
                  (balance) =>
                    balance.lotId === line.lotId &&
                    balance.locationId === location.id
                )
              : location.active || count
          );
          const sourceLot =
            type === "INBOUND"
              ? inboundLots.find((lot) => lot.id === line.lotId)
              : undefined;
          const earlierFefoBalance =
            issue && selectedLot
              ? issueStock
                  .filter(
                    (b) =>
                      b.productId === selectedLot.productId &&
                      b.lotId !== selectedLot.id &&
                      b.availableKg > 0 &&
                      b.expiryDate < selectedLot.expiryDate
                  )
                  .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0]
              : undefined;
          const selectedLocation = locations.find(
            (location) => location.id === line.locationId
          );
          const locationStock = balances
            .filter((balance) => balance.locationId === line.locationId)
            .reduce((sum, balance) => sum + balance.quantityKg, 0);
          const locationPlanned = lines
            .filter((item) => item.locationId === line.locationId)
            .reduce((sum, item) => sum + (item.quantityKg ?? 0), 0);
          const capacityKg = (selectedLocation?.capacityTons ?? 0) * 1000;
          const delta = count
            ? (line.quantityKg ?? 0) - (selectedBalance?.quantityKg ?? 0)
            : issue || type === "DISPOSAL"
              ? -(line.quantityKg ?? 0)
              : (line.quantityKg ?? 0);
          const expectedStock = (selectedBalance?.quantityKg ?? 0) + delta;
          const occupancyRatio =
            capacityKg > 0
              ? Math.min(100, ((locationStock + locationPlanned) / capacityKg) * 100)
              : 0;
          const overCapacity =
            type === "INBOUND" &&
            capacityKg > 0 &&
            locationStock + locationPlanned > capacityKg;

          return (
            <fieldset
              key={index}
              disabled={busy || checkingFefo}
              className="min-w-0 space-y-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] pb-2">
                <legend className="flex items-center gap-2 text-xs font-semibold text-[#16261E]">
                  <span>Dòng {index + 1}</span>
                  {selectedLot && (
                    <span className="rounded-full border border-[#E4DFD5] bg-[#F4F1EA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#166534]">
                      {selectedLot.lotCode}
                    </span>
                  )}
                </legend>
                {lines.length > 1 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                    onClick={() => removeLine(index)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    Bỏ
                  </Button>
                )}
              </div>

              <div className="grid gap-3.5 lg:grid-cols-2">
                <div className="min-w-0 space-y-2 text-xs">
                  <label
                    htmlFor={"lot-" + index}
                    className="block font-semibold text-[#16261E]"
                  >
                    Lô nông sản{" "}
                    {type !== "INBOUND" && <span className="text-rose-600">*</span>}
                  </label>
                  <Select
                    className="min-w-0"
                    id={"lot-" + index}
                    required={type !== "INBOUND"}
                    value={line.lotId}
                    onChange={(e) => chooseLot(index, e.target.value)}
                  >
                    <option value="">
                      {lotQuery.isLoading && type === "INBOUND"
                        ? "Đang tải lô nông sản…"
                        : "Chọn lô hàng"}
                    </option>
                    {lots
                      .filter(
                        (lot) =>
                          matchingLotIds.has(lot.id) || lot.id === line.lotId
                      )
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.productName ?? l.productId} · {l.lotCode} · HSD{" "}
                          {expiryLabel(l.expiryDate)}
                        </option>
                      ))}
                  </Select>

                  {selectedLot && (
                    <div className="space-y-2 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3">
                      <p className="text-sm font-semibold text-[#16261E]">
                        {selectedLot.productName ?? selectedLot.productId}
                      </p>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        <div>
                          <dt className="text-[#576B60]">Mã lô</dt>
                          <dd className="font-mono font-semibold text-[#16261E]">
                            {selectedLot.lotCode}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#576B60]">Hạn sử dụng</dt>
                          <dd className="font-medium text-[#16261E]">
                            {expiryLabel(selectedLot.expiryDate)}
                          </dd>
                        </div>
                        {sourceLot && (
                          <div>
                            <dt className="text-[#576B60]">Khai báo nông trại</dt>
                            <dd className="font-medium tabular-nums text-[#16261E]">
                              {sourceLot.initialQuantity.toLocaleString("vi-VN")}{" "}
                              {sourceLot.unit.toLowerCase()}
                            </dd>
                          </div>
                        )}
                        {sourceLot?.targetWarehouseName && (
                          <div>
                            <dt className="text-[#576B60]">Kho đích</dt>
                            <dd className="font-semibold text-[#166534]">
                              {sourceLot.targetWarehouseName}
                            </dd>
                          </div>
                        )}
                        {sourceLot?.remainingReceivableKg != null && (
                          <>
                            <div>
                              <dt className="text-[#576B60]">Đã nhập đạt / Lỗi</dt>
                              <dd className="tabular-nums text-[#16261E]">
                                {(sourceLot.receivedKg ?? 0).toLocaleString("vi-VN")} kg
                                {(sourceLot.damagedKg ?? 0) > 0 && (
                                  <span className="ml-1 font-semibold text-rose-700">
                                    · {(sourceLot.damagedKg ?? 0).toLocaleString("vi-VN")} kg lỗi
                                  </span>
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[#576B60]">Còn lại</dt>
                              <dd className="font-semibold tabular-nums text-[#166534]">
                                {sourceLot.remainingReceivableKg.toLocaleString("vi-VN")} kg
                              </dd>
                            </div>
                          </>
                        )}
                        {sourceLot?.shipmentCode && (
                          <div className="col-span-2">
                            <dt className="text-[#576B60]">Chuyến</dt>
                            <dd className="font-semibold text-[#16261E]">
                              <span className="font-mono">{sourceLot.shipmentCode}</span> ·{" "}
                              {sourceLot.shipmentStatus === "DELIVERED"
                                ? "Đã đến điểm giao"
                                : "Đang vận chuyển"}
                            </dd>
                          </div>
                        )}
                      </dl>
                      {issue && selectedBalance && (
                        <dl className="grid grid-cols-3 gap-2 border-t border-[#E4DFD5] pt-2 text-xs">
                          <div>
                            <dt className="text-[#576B60]">Tồn kệ</dt>
                            <dd className="font-medium tabular-nums text-[#16261E]">
                              {selectedBalance.quantityKg.toLocaleString("vi-VN")} kg
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#576B60]">Giữ đơn</dt>
                            <dd className="font-medium tabular-nums text-[#16261E]">
                              {selectedBalance.reservedKg.toLocaleString("vi-VN")} kg
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#576B60]">Khả dụng</dt>
                            <dd className="font-semibold tabular-nums text-[#166534]">
                              {selectedBalance.availableKg.toLocaleString("vi-VN")} kg
                            </dd>
                          </div>
                        </dl>
                      )}
                    </div>
                  )}

                  {earlierFefoBalance && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950"
                    >
                      <span>
                        <strong>Ưu tiên lô gần hạn:</strong> Lô{" "}
                        <span className="font-mono font-semibold">
                          {earlierFefoBalance.lotCode}
                        </span>{" "}
                        (HSD {expiryLabel(earlierFefoBalance.expiryDate)} ·{" "}
                        {earlierFefoBalance.availableKg.toLocaleString("vi-VN")} kg) hết hạn sớm hơn.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 whitespace-nowrap border-amber-300 bg-white px-2.5 text-xs text-amber-950 hover:bg-amber-100"
                        onClick={() =>
                          update(index, {
                            lotId: earlierFefoBalance.lotId,
                            locationId: earlierFefoBalance.locationId,
                            quantityKg: null,
                          })
                        }
                      >
                        Chọn lô này
                      </Button>
                    </div>
                  )}

                  {type === "INBOUND" && (
                    <div className="space-y-1.5 rounded-xl border border-[#EFECE4] bg-[#FBF9F5] p-2.5 text-xs">
                      <span className="block font-medium text-[#576B60]">
                        Hoặc gõ nhanh Mã lô Farmer để tự điền
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Input
                          aria-label={"Mã lô dòng " + (index + 1)}
                          value={manualLotCodes[index] ?? ""}
                          placeholder="VD: CX-2026-67, DT-MC-2026-11…"
                          className="h-8 bg-white text-xs font-mono"
                          onChange={(e) =>
                            setManualLotCodes((prev) => ({
                              ...prev,
                              [index]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void lookupLot(manualLotCodes[index] ?? "", index);
                            }
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy || readingLot || !(manualLotCodes[index] ?? "").trim()}
                          className="h-8 shrink-0 px-2.5 text-xs"
                          onClick={() => void lookupLot(manualLotCodes[index] ?? "", index)}
                        >
                          Tra mã lô
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="min-w-0 space-y-3">
                  <label className="block space-y-1 text-xs">
                    <span className="font-semibold text-[#16261E]">
                      Vị trí kệ <span className="text-rose-600">*</span>
                    </span>
                    <Select
                      className="min-w-0 max-w-full"
                      required
                      disabled={issue && !line.lotId}
                      value={line.locationId}
                      onChange={(e) =>
                        update(index, {
                          locationId: e.target.value,
                          ...(count ? { quantityKg: null } : {}),
                        })
                      }
                    >
                      <option value="">Chọn vị trí kệ</option>
                      {(() => {
                        const grouped = new Map<string, typeof lineLocations>();
                        for (const loc of lineLocations) {
                          const groupKey = loc.zoneCode
                            ? `Gian ${loc.zoneCode} · ${loc.zoneName ?? ""}`
                            : "Chưa phân khu";
                          const arr = grouped.get(groupKey) ?? [];
                          arr.push(loc);
                          grouped.set(groupKey, arr);
                        }
                        return [...grouped.entries()].map(([groupLabel, locs]) => (
                          <optgroup key={groupLabel} label={groupLabel}>
                            {locs.map((l) => {
                              const avail = issue
                                ? issueStock.find(
                                    (balance) =>
                                      balance.lotId === line.lotId &&
                                      balance.locationId === l.id
                                  )?.availableKg
                                : undefined;
                              return (
                                <option key={l.id} value={l.id}>
                                  {l.zoneCode ? `[${l.zoneCode}] ` : ""}
                                  {l.code} – {l.name}
                                  {issue && avail !== undefined
                                    ? ` · ${avail.toLocaleString("vi-VN")} kg`
                                    : ""}
                                </option>
                              );
                            })}
                          </optgroup>
                        ));
                      })()}
                    </Select>
                  </label>

                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={"qty-" + index}
                        className="font-semibold text-[#16261E]"
                      >
                        {type === "OUTBOUND"
                          ? "Số lượng xuất (kg)"
                          : type === "COUNT"
                            ? "Thực đếm (kg)"
                            : type === "ADJUSTMENT"
                              ? "Số dư mới (kg)"
                              : type === "INBOUND"
                                ? "Thực nhận đạt chuẩn (kg)"
                                : type === "DISPOSAL"
                                  ? "Số lượng xuất hủy (kg)"
                                  : type === "RETURN_IN"
                                    ? "Số lượng hoàn nhập (kg)"
                                    : "Số lượng chuyển (kg)"}{" "}
                        <span className="text-rose-600">*</span>
                      </label>
                      {type === "INBOUND" &&
                        sourceLot?.remainingReceivableKg != null &&
                        sourceLot.remainingReceivableKg > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              update(index, {
                                quantityKg: sourceLot.remainingReceivableKg,
                              })
                            }
                            className="text-xs font-semibold text-[#166534] hover:underline"
                          >
                            Điền đủ còn lại (
                            {sourceLot.remainingReceivableKg.toLocaleString("vi-VN")}{" "}
                            kg)
                          </button>
                        )}
                      {issue && selectedBalance && (
                        <button
                          type="button"
                          onClick={() =>
                            update(index, {
                              quantityKg: selectedBalance.availableKg,
                            })
                          }
                          className="text-xs font-semibold text-[#166534] hover:underline"
                        >
                          Dùng tối đa (
                          {selectedBalance.availableKg.toLocaleString("vi-VN")}{" "}
                          kg)
                        </button>
                      )}
                    </div>
                    <Input
                      id={"qty-" + index}
                      required
                      type="number"
                      min={count || type === "INBOUND" ? 0 : 0.001}
                      step="0.001"
                      value={line.quantityKg ?? ""}
                      max={issue ? selectedBalance?.availableKg : undefined}
                      disabled={issue && !selectedBalance}
                      placeholder={
                        issue && selectedBalance
                          ? `Tối đa ${selectedBalance.availableKg.toLocaleString("vi-VN")} kg`
                          : type === "INBOUND" && sourceLot?.remainingReceivableKg != null
                            ? `VD: ${sourceLot.remainingReceivableKg.toLocaleString("vi-VN")} kg`
                            : "Nhập số kg"
                      }
                      onChange={(e) =>
                        update(index, {
                          quantityKg:
                            e.target.value === ""
                              ? null
                              : e.target.valueAsNumber,
                        })
                      }
                    />
                  </div>

                  {type === "INBOUND" && (
                    <div className="space-y-2 rounded-xl border border-rose-200/80 bg-rose-50/40 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={"dmg-" + index}
                          className="font-semibold text-rose-950"
                        >
                          Hư hỏng / lỗi (kg)
                        </label>
                        {sourceLot?.remainingReceivableKg != null &&
                          line.quantityKg !== null &&
                          Number.isFinite(line.quantityKg) &&
                          sourceLot.remainingReceivableKg - line.quantityKg > 0.0001 && (
                            <button
                              type="button"
                              onClick={() => {
                                const missing =
                                  Math.round(
                                    (sourceLot.remainingReceivableKg! -
                                      (line.quantityKg ?? 0)) *
                                      1000
                                  ) / 1000;
                                if (missing > 0) {
                                  update(index, { damagedKg: missing });
                                }
                              }}
                              className="text-xs font-semibold text-rose-700 underline hover:text-rose-900"
                            >
                              Điền phần thiếu (+
                              {(
                                Math.round(
                                  (sourceLot.remainingReceivableKg -
                                    line.quantityKg) *
                                    1000
                                ) / 1000
                              ).toLocaleString("vi-VN")}{" "}
                              kg)
                            </button>
                          )}
                      </div>
                      <Input
                        id={"dmg-" + index}
                        type="number"
                        min={0}
                        step="0.001"
                        value={line.damagedKg ?? 0}
                        onChange={(e) =>
                          update(index, {
                            damagedKg:
                              e.target.value === "" || !Number.isFinite(e.target.valueAsNumber)
                                ? 0
                                : Math.max(0, e.target.valueAsNumber),
                          })
                        }
                      />
                      {(line.damagedKg ?? 0) > 0 && (
                        <div className="space-y-2">
                          <label className="block space-y-1 text-xs">
                            <span className="font-semibold text-rose-900">
                              Lý do hư hỏng <span className="text-rose-600">*</span>
                            </span>
                            <Input
                              required
                              maxLength={500}
                              placeholder="VD: Dập nát khi vận chuyển, héo úng, quá nhiệt…"
                              value={line.defectReason ?? ""}
                              onChange={(e) =>
                                update(index, { defectReason: e.target.value })
                              }
                            />
                          </label>
                          <div className="space-y-1.5 text-xs">
                            <span className="block font-medium text-rose-900">
                              Ảnh bằng chứng{" "}
                              <span className="font-normal text-rose-700">(tùy chọn)</span>
                            </span>
                            {line.defectEvidenceUrl ? (
                              <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-white p-2">
                                <img
                                  src={resolveBackendUrl(line.defectEvidenceUrl)}
                                  alt="Ảnh bằng chứng hàng lỗi"
                                  className="h-12 w-16 rounded border border-rose-200 object-cover"
                                />
                                <span className="min-w-0 flex-1 text-xs font-semibold text-[#166534]">
                                  Đã đính kèm ảnh
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    update(index, { defectEvidenceUrl: null })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <X size={12} /> Gỡ
                                </button>
                              </div>
                            ) : (
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-50">
                                <Camera size={14} />
                                {uploadingIndex === index
                                  ? "Đang tải ảnh…"
                                  : "Tải ảnh lỗi (JPG/PNG)"}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/gif"
                                  className="hidden"
                                  disabled={uploadingIndex !== null}
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    if (!file) return;
                                    setUploadingIndex(index);
                                    setFormError(null);
                                    try {
                                      const res =
                                        await service.uploadDefectEvidence(
                                          warehouseId,
                                          file
                                        );
                                      update(index, {
                                        defectEvidenceUrl: res.url,
                                      });
                                    } catch (err) {
                                      setFormError(getApiErrorMessage(err));
                                    } finally {
                                      setUploadingIndex(null);
                                    }
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      )}
                      {sourceLot &&
                        line.quantityKg !== null &&
                        Number.isFinite(line.quantityKg) && (
                          <p className="text-xs text-[#576B60]">
                            Đối chiếu{" "}
                            <strong className="font-mono text-[#16261E]">{sourceLot.lotCode}</strong>:{" "}
                            <strong className="tabular-nums text-[#166534]">
                              {((sourceLot.receivedKg ?? 0) + line.quantityKg).toLocaleString("vi-VN")}
                            </strong>{" "}
                            /{" "}
                            <strong className="tabular-nums text-[#16261E]">
                              {sourceLot.initialQuantity.toLocaleString("vi-VN")} kg
                            </strong>{" "}
                            đạt
                            {((sourceLot.damagedKg ?? 0) + (line.damagedKg ?? 0)) > 0 && (
                              <span className="ml-1 font-semibold tabular-nums text-rose-700">
                                ·{" "}
                                {(
                                  (sourceLot.damagedKg ?? 0) +
                                  (line.damagedKg ?? 0)
                                ).toLocaleString("vi-VN")}{" "}
                                kg lỗi
                              </span>
                            )}
                          </p>
                        )}
                    </div>
                  )}

                  {line.lotId &&
                    selectedLocation &&
                    line.quantityKg !== null &&
                    Number.isFinite(line.quantityKg) && (
                      <div className="space-y-1.5 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 text-xs text-[#16261E]">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span>
                            Tồn {selectedLocation.code}:{" "}
                            <strong className="tabular-nums">
                              {(selectedBalance?.quantityKg ?? 0).toLocaleString("vi-VN")} →{" "}
                              {expectedStock.toLocaleString("vi-VN")} kg
                            </strong>
                          </span>
                          {count && (
                            <strong
                              className={
                                "tabular-nums " +
                                (delta < 0 ? "text-rose-700" : "text-[#166534]")
                              }
                            >
                              {delta > 0 ? "+" : ""}
                              {delta.toLocaleString("vi-VN")} kg
                            </strong>
                          )}
                        </div>
                        {type === "INBOUND" && (
                          <div className="space-y-1">
                            <p
                              className={
                                overCapacity
                                  ? "font-semibold text-rose-700"
                                  : "text-[#576B60]"
                              }
                            >
                              Sức chứa:{" "}
                              <span className="tabular-nums">
                                {(locationStock + locationPlanned).toLocaleString("vi-VN")} /{" "}
                                {capacityKg.toLocaleString("vi-VN")} kg ({Math.round(occupancyRatio)}%)
                              </span>
                            </p>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4DFD5]">
                              <div
                                className={`h-full rounded-full transition-all ${overCapacity ? "bg-rose-600" : occupancyRatio > 80 ? "bg-amber-500" : "bg-[#166534]"}`}
                                style={{ width: `${occupancyRatio}%` }}
                              />
                            </div>
                          </div>
                        )}
                        {type === "TRANSFER" && (
                          <p className="text-[#576B60]">
                            {target === warehouseId
                              ? "Chuyển nội bộ: cập nhật ngay khi xác nhận."
                              : "Kho đích cộng tồn khi xác nhận nhận hàng."}
                          </p>
                        )}
                      </div>
                    )}
                </div>

                {type === "TRANSFER" && target === warehouseId && (
                  <label className="block space-y-1 text-xs lg:col-span-2">
                    <span className="font-semibold text-[#16261E]">
                      Vị trí đích (nội bộ){" "}
                      <span className="text-rose-600">*</span>
                    </span>
                    <Select
                      required
                      value={line.targetLocationId ?? ""}
                      onChange={(e) =>
                        update(index, { targetLocationId: e.target.value })
                      }
                    >
                      <option value="">Chọn vị trí nhận</option>
                      {locations
                        .filter((l) => l.active && l.id !== line.locationId)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.zoneCode ? `[${l.zoneCode}] ` : ""}
                            {l.code} – {l.name}
                          </option>
                        ))}
                    </Select>
                  </label>
                )}
              </div>
            </fieldset>
          );
        })}

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-8 px-3 text-xs"
          disabled={busy || checkingFefo || lines.length >= 100}
          onClick={() => setLines([...lines, emptyLine()])}
        >
          <Plus size={14} />
          Thêm dòng
        </Button>

        <div className="rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#16261E]">
              Ghi chú / lý do
              {(count ||
                type === "OUTBOUND" ||
                type === "RETURN_IN" ||
                type === "DISPOSAL") && <span className="text-rose-600"> *</span>}
            </span>
            <Input
              name="note"
              maxLength={500}
              defaultValue={editingDocument?.note ?? ""}
              disabled={busy || checkingFefo}
              required={
                count ||
                type === "OUTBOUND" ||
                type === "RETURN_IN" ||
                type === "DISPOSAL"
              }
              placeholder={
                type === "OUTBOUND"
                  ? "Lý do xuất trực tiếp…"
                  : type === "RETURN_IN"
                    ? "VD: Giao thất bại đơn #ORD-102…"
                    : type === "DISPOSAL"
                      ? "VD: Biên bản BB-HUY-01 — hết hạn/hỏng lạnh…"
                      : "Ghi chú thêm (nếu có)…"
              }
            />
          </label>
        </div>

        {formError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          >
            <AlertCircle size={15} className="mt-0.5 shrink-0" />
            <span>{formError}</span>
          </p>
        )}

        {fefoSuggestion && (
          <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-[#166534]">
              <CheckCircle2 size={15} />
              Gợi ý chọn lô gần hạn nhất
            </p>
            <ul className="space-y-1 text-[#16261E]">
              {fefoSuggestion.map((allocation) => (
                <li key={allocation.balanceId} className="font-medium">
                  <span className="font-mono">{allocation.lotCode}</span> ·{" "}
                  {
                    locations.find(
                      (location) => location.id === allocation.locationId
                    )?.code
                  }{" "}
                  · HSD {expiryLabel(allocation.expiryDate)} ·{" "}
                  <strong className="tabular-nums">
                    {allocation.quantityKg.toLocaleString("vi-VN")} kg
                  </strong>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 px-3 text-xs"
              onClick={() => {
                setLines(
                  fefoSuggestion.map((allocation) => ({
                    lotId: allocation.lotId,
                    locationId: allocation.locationId,
                    quantityKg: allocation.quantityKg,
                  }))
                );
                setFefoSuggestion(null);
                setFormError(null);
              }}
            >
              Áp dụng phân bổ FEFO
            </Button>
          </div>
        )}

        <div className="sticky -bottom-1 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white/95 px-4 py-3 shadow-md backdrop-blur">
          <div>
            <p className="text-xs text-[#576B60]">
              {lines.length} dòng ·{" "}
              {type === "ADJUSTMENT"
                ? "Tổng số dư mới"
                : count
                  ? "Tổng thực đếm"
                  : "Tổng khối lượng"}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#166534]">
              {totalKg.toLocaleString("vi-VN")} kg
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 px-3.5 text-xs"
              disabled={busy || checkingFefo}
              onClick={close}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="h-9 px-3.5 text-xs"
              disabled={
                busy || readingLot || checkingFefo || (issue && !lots.length)
              }
              onClick={() => {
                confirmOnSubmitRef.current = false;
              }}
            >
              Lưu nháp
            </Button>
            <Button
              type="submit"
              size="sm"
              className="h-9 bg-[#166534] px-4 text-xs text-white hover:bg-[#14532D]"
              disabled={
                busy || readingLot || checkingFefo || (issue && !lots.length)
              }
              onClick={() => {
                confirmOnSubmitRef.current = true;
              }}
            >
              {checkingFefo
                ? "Đang kiểm tra FEFO…"
                : `Xác nhận ${names[type]}`}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
