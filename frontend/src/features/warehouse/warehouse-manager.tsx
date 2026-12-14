"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  FileText,
  Globe2,
  History,
  LayoutDashboard,
  MapPin,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Warehouse as WarehouseIcon,
  X,
} from "lucide-react";
import { warehouseService as service } from "@/services/warehouse.service";
import { warehouseHeatmapService } from "@/services/warehouse-heatmap.service";
import { distributorService } from "@/services/distributor.service";
import { WarehouseOrderReservation } from "./warehouse-order-reservation";
import {
  REGION_OPTIONS,
  WAREHOUSE_TYPE_OPTIONS,
  WarehouseNetworkPanel,
  regionLabel,
} from "./warehouse-network-panel";
import {
  ZONE_TYPE_OPTIONS,
  WarehouseZonesSection,
} from "./warehouse-zones-section";
import { getApiErrorMessage } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { WarehouseDocumentEditor } from "./warehouse-document-editor";
import {
  WarehouseMonitoringPanel,
  WarehouseLiveBadge,
} from "./warehouse-monitoring-panel";
import { useWarehouseLive } from "./use-warehouse-live";
import { WarehouseHeatmapPanel } from "./warehouse-heatmap";
import { WarehouseOverviewPanel } from "./warehouse-overview-panel";
import {
  DOC_TYPE_LABELS as labels,
  ORDER_STATUS_LABELS,
  WarehouseErrorNotice as ErrorNotice,
  WarehouseStatusBadge as Status,
  WarehouseTable as Table,
  formatDateIso as date,
  formatTime as time,
  quantity,
  roundKg,
} from "./warehouse-utils";
import { WarehouseStockTab, type StockFilterMode } from "./warehouse-stock-tab";
import { WarehouseDocumentsTab } from "./warehouse-documents-tab";
import { WarehouseAlertsTab } from "./warehouse-alerts-tab";
import { WarehouseMovementsTab } from "./warehouse-movements-tab";
import { WarehouseVoucherPrintModal } from "./warehouse-voucher-print";
import { WarehouseOpsQueue } from "./warehouse-ops-queue";
import type {
  DocumentType,
  WarehouseDocument,
  Warehouse,
  WarehouseZone,
  StorageLocation,
  Allocation,
  AlertAction,
  ReconcileReport,
  Reservation,
} from "@/types/warehouse";

function normalizeSearch(text?: string | null) {
  return (text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function canReprepareReservation(r: Reservation) {
  const awaitingPayment = r.orderStatus === "PENDING_PAYMENT";
  const remainingKg = r.lines.reduce(
    (sum, line) => sum + line.quantityKg - (line.dispatchedKg ?? 0),
    0
  );
  const openOrder = ["PENDING", "CONFIRMED", "PAID", "PROCESSING", "SHIPPING"].includes(
    (r.orderStatus ?? "").toUpperCase()
  );
  return (
    ["RELEASED", "EXPIRED"].includes(r.status) &&
    openOrder &&
    !awaitingPayment &&
    remainingKg > 0.001
  );
}

const tabs = [
  "Mạng lưới đa kho",
  "Tổng quan",
  "Sơ đồ & Vị trí",
  "Tồn kho & Kiểm định",
  "Chứng từ & FEFO",
  "Giám sát & Cảnh báo",
  "Nhật ký",
] as const;

type PrimaryTab = (typeof tabs)[number];
type SpaceView = "heatmap" | "locations";
type DocView = "documents" | "fefo";
type MonitorView = "alerts" | "sensors";

const TAB_SLUG_TO_PRIMARY: Record<string, PrimaryTab> = {
  network: "Mạng lưới đa kho",
  overview: "Tổng quan",
  map: "Sơ đồ & Vị trí",
  stock: "Tồn kho & Kiểm định",
  documents: "Chứng từ & FEFO",
  monitoring: "Giám sát & Cảnh báo",
  movements: "Nhật ký",
};

const PRIMARY_TO_TAB_SLUG: Record<PrimaryTab, string> = {
  "Mạng lưới đa kho": "network",
  "Tổng quan": "overview",
  "Sơ đồ & Vị trí": "map",
  "Tồn kho & Kiểm định": "stock",
  "Chứng từ & FEFO": "documents",
  "Giám sát & Cảnh báo": "monitoring",
  "Nhật ký": "movements",
};

interface Field {
  name: string;
  label: string;
  type?: string;
  value?: string | number;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  options?: { value: string; label: string }[];
  optional?: boolean;
}
interface Action {
  title: string;
  fields: Field[];
  submit: (data: FormData) => Promise<unknown>;
}
interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
}
function str(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}
function num(data: FormData, key: string) {
  return Number(data.get(key));
}
export function WarehouseManager() {
  const searchParams = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const authorized = !!user?.roles.some((r) =>
    ["WAREHOUSE", "ROLE_WAREHOUSE", "WAREHOUSE_STAFF", "ROLE_WAREHOUSE_STAFF", "ADMIN", "ROLE_ADMIN"].includes(r)
  );
  const client = useQueryClient();
  const [id, setId] = useState("");
  const [tab, setTab] = useState<PrimaryTab>("Mạng lưới đa kho");
  const [spaceView, setSpaceView] = useState<SpaceView>("heatmap");
  const [docView, setDocView] = useState<DocView>("documents");
  const [monitorView, setMonitorView] = useState<MonitorView>("alerts");
  const [urlReady, setUrlReady] = useState(false);
  const [requestedWarehouseId, setRequestedWarehouseId] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [reserving, setReserving] = useState(false);
  const [reservingOrderCode, setReservingOrderCode] = useState("");
  const [documentType, setDocumentType] = useState<DocumentType | null>(null);
  const [preselectedLine, setPreselectedLine] = useState<{
    lotId: string;
    locationId: string;
  } | null>(null);
  const [preselectedTargetWarehouseId, setPreselectedTargetWarehouseId] =
    useState("");
  const [editingDocument, setEditingDocument] =
    useState<WarehouseDocument | null>(null);
  const [inboundCompletedDoc, setInboundCompletedDoc] =
    useState<WarehouseDocument | null>(null);
  const [stockFilterMode, setStockFilterMode] = useState<StockFilterMode>("ALL");
  const [printingDoc, setPrintingDoc] = useState<WarehouseDocument | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [reconcileResult, setReconcileResult] = useState<ReconcileReport | null>(null);
  const [docTypeFilter, setDocTypeFilter] = useState<"ALL" | DocumentType>("ALL");
  const [docStatusFilter, setDocStatusFilter] = useState<string>("ALL");
  const [alertStatusFilter, setAlertStatusFilter] = useState<string>("ALL");
  const [autoInboundPending, setAutoInboundPending] = useState(false);

  const searchTabParam = searchParams.get("tab") ?? "";
  const searchViewParam = searchParams.get("view") ?? "";
  const searchWarehouseParam = searchParams.get("warehouse") ?? "";
  const searchActionParam = searchParams.get("action") ?? "";

  useEffect(() => {
    if (searchWarehouseParam) setRequestedWarehouseId(searchWarehouseParam);
    if (TAB_SLUG_TO_PRIMARY[searchTabParam]) {
      setTab(TAB_SLUG_TO_PRIMARY[searchTabParam]);
    } else if ((tabs as readonly string[]).includes(searchTabParam)) {
      setTab(searchTabParam as PrimaryTab);
      if (searchTabParam === "Sơ đồ & Vị trí" && (searchViewParam === "heatmap" || searchViewParam === "locations")) {
        setSpaceView(searchViewParam);
      } else if (searchTabParam === "Chứng từ & FEFO" && (searchViewParam === "documents" || searchViewParam === "fefo")) {
        setDocView(searchViewParam);
      } else if (searchTabParam === "Giám sát & Cảnh báo" && (searchViewParam === "alerts" || searchViewParam === "sensors")) {
        setMonitorView(searchViewParam);
      }
    } else if (searchTabParam === "Sơ đồ kho") {
      setTab("Sơ đồ & Vị trí");
      setSpaceView("heatmap");
    } else if (searchTabParam === "Kho & vị trí") {
      setTab("Sơ đồ & Vị trí");
      setSpaceView("locations");
    } else if (searchTabParam === "Tồn & chất lượng") {
      setTab("Tồn kho & Kiểm định");
    } else if (searchTabParam === "Chứng từ") {
      setTab("Chứng từ & FEFO");
      setDocView("documents");
    } else if (searchTabParam === "FEFO & giữ hàng") {
      setTab("Chứng từ & FEFO");
      setDocView("fefo");
    } else if (searchTabParam === "Cảnh báo") {
      setTab("Giám sát & Cảnh báo");
      setMonitorView("alerts");
    } else if (searchTabParam === "Giám sát") {
      setTab("Giám sát & Cảnh báo");
      setMonitorView("sensors");
    }
    if (searchActionParam === "inbound") {
      setAutoInboundPending(true);
    }
    setUrlReady(true);
  }, [searchTabParam, searchViewParam, searchWarehouseParam, searchActionParam]);
  useEffect(() => {
    if (!urlReady || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("warehouse", id);
    url.searchParams.set("tab", PRIMARY_TO_TAB_SLUG[tab] ?? tab);
    if (tab === "Sơ đồ & Vị trí") url.searchParams.set("view", spaceView);
    else if (tab === "Chứng từ & FEFO") url.searchParams.set("view", docView);
    else if (tab === "Giám sát & Cảnh báo") url.searchParams.set("view", monitorView);
    else url.searchParams.delete("view");
    url.searchParams.delete("action");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [id, tab, spaceView, docView, monitorView, urlReady]);
  const [detail, setDetail] = useState<WarehouseDocument | null>(null);
  const [confirmation, setConfirmation] = useState<WarehouseDocument | null>(
    null
  );
  const [history, setHistory] = useState<AlertAction[] | null>(null);
  const [allocation, setAllocation] = useState<Allocation[] | null>(null);
  const [page, setPage] = useState(0);
  const [stockPage, setStockPage] = useState(0);
  const [stockSearch, setStockSearch] = useState("");
  const stockFilter = useDebouncedValue(stockSearch.trim(), 250);
  useEffect(() => {
    setStockPage(0);
  }, [stockFilter]);
  useEffect(() => {
    setPage(0);
    setStockPage(0);
  }, [tab, spaceView, docView, monitorView]);
  const [from, setFrom] = useState(date(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(date(new Date()));
  const warehouses = useQuery({
    queryKey: ["warehouse", "all"],
    queryFn: service.all,
    enabled: authorized,
    retry: false,
  });
  const destinations = useQuery({
    queryKey: ["warehouse", "destinations"],
    queryFn: service.destinations,
    enabled: authorized,
    retry: false,
  });
  const myAccess = useQuery({
    queryKey: ["warehouse", "my-access"],
    queryFn: service.myAccess,
    enabled: authorized,
    retry: false,
  });
  const isSystemAdmin = myAccess.data?.scopeMode === "ADMIN";
  const isNetworkAdmin =
    isSystemAdmin || myAccess.data?.scopeMode === "NETWORK_FALLBACK";
  const currentGrant = myAccess.data?.grants.find((g) => g.warehouseId === id);
  const currentAccessRole = isNetworkAdmin
    ? "MANAGER"
    : (currentGrant?.accessRole ?? null);
  const canOperateWarehouse =
    isNetworkAdmin ||
    currentAccessRole === "MANAGER" ||
    currentAccessRole === "OPERATOR";
  const canManageWarehouse = isSystemAdmin;
  const canCreateWarehouse = isSystemAdmin && Boolean(myAccess.data?.canCreateWarehouse);
  useEffect(() => {
    if (!urlReady || id || !warehouses.data?.length) return;
    const matched = warehouses.data.find((w) => w.id === requestedWarehouseId);
    if (matched) {
      setId(matched.id);
      return;
    }
    const firstGrantedId = myAccess.data?.grants[0]?.warehouseId;
    const firstAccessible = firstGrantedId
      ? warehouses.data.find((w) => w.id === firstGrantedId)
      : undefined;
    setId(firstAccessible ? firstAccessible.id : warehouses.data[0].id);
  }, [id, warehouses.data, myAccess.data, requestedWarehouseId, urlReady]);
  useEffect(() => {
    setPage(0);
    setAllocation(null);
  }, [id, tab, from, to]);
  useEffect(() => {
    setStockPage(0);
  }, [id]);
  const enabled = !!id && authorized;
  useEffect(() => {
    if (autoInboundPending && enabled) {
      setDocumentType("INBOUND");
      setAutoInboundPending(false);
    }
  }, [autoInboundPending, enabled]);
  const liveStatus = useWarehouseLive(enabled ? id : "");
  const locations = useQuery({
    queryKey: ["warehouse", id, "locations"],
    queryFn: () => service.locations(id),
    enabled,
    retry: false,
  });
  const onlyAvailableForEditor =
    documentType === "OUTBOUND" || documentType === "TRANSFER";
  const editorStock = useQuery({
    queryKey: ["warehouse", id, "stock", "editor", onlyAvailableForEditor],
    queryFn: () => service.stock(id, onlyAvailableForEditor),
    enabled: enabled && !!documentType,
    retry: false,
  });
  const stock = useQuery({
    queryKey: ["warehouse", id, "stock", stockFilter, stockPage],
    queryFn: () => service.stockPage(id, stockPage, stockFilter),
    enabled: enabled && tab === "Tồn kho & Kiểm định",
    retry: false,
  });
  const stockProducts = useQuery({
    queryKey: ["warehouse", id, "stock-product-options"],
    queryFn: () => service.stockProductOptions(id),
    enabled:
      enabled &&
      ((tab === "Sơ đồ & Vị trí" && spaceView === "locations") ||
        (tab === "Chứng từ & FEFO" && docView === "fefo")),
    retry: false,
  });
  const conversions = useQuery({
    queryKey: ["warehouse", id, "conversions"],
    queryFn: () => service.conversions(id),
    enabled: enabled && tab === "Sơ đồ & Vị trí" && spaceView === "locations",
    retry: false,
  });
  const documents = useQuery({
    queryKey: ["warehouse", id, "documents", page],
    queryFn: () => service.documents(id, page),
    enabled:
      enabled &&
      (tab === "Tổng quan" ||
        (tab === "Chứng từ & FEFO" && docView === "documents")),
    retry: false,
  });
  const reservations = useQuery({
    queryKey: ["warehouse", id, "reservations", page],
    queryFn: () => service.reservations(id, page),
    enabled:
      enabled &&
      (tab === "Tổng quan" ||
        (tab === "Chứng từ & FEFO" && docView === "fefo")),
    retry: false,
  });
  const expiredPaidOrders = useQuery({
    queryKey: ["warehouse", id, "expired-paid-orders"],
    queryFn: () => service.expiredPaidOrders(id),
    enabled: enabled && tab === "Chứng từ & FEFO" && docView === "fefo",
    retry: false,
  });
  const activeShipments = useQuery({
    queryKey: ["warehouse", "active-shipments"],
    queryFn: () => distributorService.getShipments(),
    enabled: enabled && tab === "Chứng từ & FEFO",
    retry: false,
  });
  const zones = useQuery({
    queryKey: ["warehouse", id, "zones"],
    queryFn: () => service.zones(id),
    enabled:
      enabled &&
      (tab === "Tổng quan" ||
        tab === "Sơ đồ & Vị trí" ||
        tab === "Tồn kho & Kiểm định" ||
        tab === "Giám sát & Cảnh báo"),
    retry: false,
  });
  const incomingFarmerLots = useQuery({
    queryKey: ["warehouse", id, "lots"],
    queryFn: () => service.lots(id),
    enabled: enabled && tab === "Tổng quan",
    retry: false,
  });
  const defectReports = useQuery({
    queryKey: ["warehouse", id, "defect-reports"],
    queryFn: () => service.defectReports(id),
    enabled: enabled && tab === "Tổng quan",
    retry: false,
  });
  const pickupShipments = useQuery({
    queryKey: ["warehouse", id, "pickup-shipments"],
    queryFn: () => service.pickupShipments(id),
    enabled: enabled && tab === "Tổng quan",
    retry: false,
  });
  const pendingOrders = useQuery({
    queryKey: ["warehouse", id, "pending-orders"],
    queryFn: () => service.pendingOrders(id),
    enabled:
      enabled &&
      (tab === "Tổng quan" || (tab === "Chứng từ & FEFO" && docView === "fefo")),
    retry: false,
  });
  const [rejectOrderTarget, setRejectOrderTarget] = useState<{
    reservationId: string;
    orderLabel: string;
  } | null>(null);
  const [rejectOrderReason, setRejectOrderReason] = useState("");
  const capacity = useQuery({
    queryKey: ["warehouse", id, "capacity"],
    queryFn: () => service.capacity(id),
    enabled: enabled && tab === "Sơ đồ & Vị trí" && spaceView === "locations",
    retry: false,
  });
  const managers = useQuery({
    queryKey: ["warehouse", "managers"],
    queryFn: service.managers,
    enabled: authorized && isSystemAdmin,
    retry: false,
  });
  const heatmapSummary = useQuery({
    queryKey: ["warehouse", id, "heatmap"],
    queryFn: () => warehouseHeatmapService.map(id),
    enabled: enabled && tab === "Sơ đồ & Vị trí" && spaceView === "locations",
    retry: false,
  });
  const shipmentOptions = useMemo(
    () =>
      (activeShipments.data ?? [])
        .filter((s) => s.status === "PREPARING" || s.status === "IN_TRANSIT")
        .map((s) => ({
          value: s.shipmentCode,
          label: `${s.shipmentCode} — ${s.destination || s.driverName || s.status}`,
        })),
    [activeShipments.data]
  );
  const [resSort, setResSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [resQuery, setResQuery] = useState("");
  const [resStatusFilter, setResStatusFilter] = useState<
    "ALL" | "ACTIVE" | "PARTIAL" | "CONSUMED" | "RELEASED_EXPIRED" | "NEEDS_REPREPARE"
  >("ALL");
  const [resPage, setResPage] = useState(1);
  const RES_PAGE_SIZE = 12;

  useEffect(() => {
    setResPage(1);
  }, [id, resQuery, resStatusFilter]);

  const resLocationById = useMemo(
    () => new Map((locations.data ?? []).map((loc) => [loc.id, loc])),
    [locations.data]
  );

  const resCounts = useMemo(() => {
    const list = reservations.data ?? [];
    const counts = {
      ALL: list.length,
      ACTIVE: 0,
      PARTIAL: 0,
      CONSUMED: 0,
      RELEASED_EXPIRED: 0,
      NEEDS_REPREPARE: 0,
    };
    for (const r of list) {
      if (r.status === "ACTIVE") counts.ACTIVE++;
      else if (r.status === "PARTIALLY_CONSUMED") counts.PARTIAL++;
      else if (r.status === "CONSUMED") counts.CONSUMED++;
      else if (r.status === "RELEASED" || r.status === "EXPIRED") counts.RELEASED_EXPIRED++;
      if (canReprepareReservation(r)) counts.NEEDS_REPREPARE++;
    }
    return counts;
  }, [reservations.data]);

  const sortedReservations = useMemo(() => {
    const list = reservations.data ?? [];
    const q = normalizeSearch(resQuery);
    const filtered = list.filter((r) => {
      const matchStatus =
        resStatusFilter === "ALL" ||
        (resStatusFilter === "ACTIVE" && r.status === "ACTIVE") ||
        (resStatusFilter === "PARTIAL" && r.status === "PARTIALLY_CONSUMED") ||
        (resStatusFilter === "CONSUMED" && r.status === "CONSUMED") ||
        (resStatusFilter === "RELEASED_EXPIRED" &&
          (r.status === "RELEASED" || r.status === "EXPIRED")) ||
        (resStatusFilter === "NEEDS_REPREPARE" && canReprepareReservation(r));
      if (!matchStatus) return false;
      if (!q) return true;
      const haystack = normalizeSearch(
        [
          r.id,
          r.id.slice(0, 8),
          r.orderCode ? `#${r.orderCode}` : "",
          r.orderCode ?? "",
          String(r.orderId),
          r.status,
          r.orderStatus ?? "",
          ...r.lines.flatMap((line) => {
            const loc = resLocationById.get(line.locationId);
            return [
              line.lotCode,
              line.productName ?? "",
              line.productId ?? "",
              loc ? `${loc.code} ${loc.name}` : "",
            ];
          }),
        ].join(" ")
      );
      return haystack.includes(q);
    });
    if (!resSort) return filtered;
    return [...filtered].sort((a, b) => {
      const av =
        resSort.key === "expiresAt"
          ? new Date(a.expiresAt).getTime()
          : resSort.key === "remainingKg"
            ? a.lines.reduce((sum, l) => sum + l.quantityKg - (l.dispatchedKg ?? 0), 0)
            : a.status;
      const bv =
        resSort.key === "expiresAt"
          ? new Date(b.expiresAt).getTime()
          : resSort.key === "remainingKg"
            ? b.lines.reduce((sum, l) => sum + l.quantityKg - (l.dispatchedKg ?? 0), 0)
            : b.status;
      if (av < bv) return resSort.dir === "asc" ? -1 : 1;
      if (av > bv) return resSort.dir === "asc" ? 1 : -1;
      return 0;
    });
  }, [reservations.data, resQuery, resStatusFilter, resSort, resLocationById]);

  const totalResPages = Math.max(1, Math.ceil(sortedReservations.length / RES_PAGE_SIZE));
  const safeResPage = Math.min(resPage, totalResPages);
  const pagedReservations = useMemo(() => {
    const start = (safeResPage - 1) * RES_PAGE_SIZE;
    return sortedReservations.slice(start, start + RES_PAGE_SIZE);
  }, [sortedReservations, safeResPage]);
  const alerts = useQuery({
    queryKey: ["warehouse", id, "alerts"],
    queryFn: () => service.alerts(id),
    enabled:
      enabled &&
      (tab === "Tổng quan" ||
        (tab === "Giám sát & Cảnh báo" && monitorView === "alerts")),
    retry: false,
  });
  const rules = useQuery({
    queryKey: ["warehouse", id, "rules"],
    queryFn: () => service.rules(id),
    enabled:
      enabled &&
      ((tab === "Giám sát & Cảnh báo" && monitorView === "alerts") ||
        tab === "Tồn kho & Kiểm định"),
    retry: false,
  });
  const inspections = useQuery({
    queryKey: ["warehouse", id, "inspections", page],
    queryFn: () => service.inspections(id, page),
    enabled: enabled && tab === "Tồn kho & Kiểm định",
    retry: false,
  });
  const dashboard = useQuery({
    queryKey: ["warehouse", id, "dashboard", from, to],
    queryFn: () => service.dashboard(id, from, to),
    enabled: enabled && tab === "Tổng quan",
    retry: false,
  });
  const forecast = useQuery({
    queryKey: ["warehouse", id, "forecast"],
    queryFn: () => service.forecast(id),
    enabled: enabled && tab === "Tổng quan",
    retry: false,
  });
  const movements = useQuery({
    queryKey: ["warehouse", id, "movements", from, to, page],
    queryFn: () => service.movements(id, from, to, page),
    enabled: enabled && (tab === "Nhật ký" || tab === "Tổng quan"),
    retry: false,
  });
  const confirmationLots = useQuery({
    queryKey: ["warehouse", id, "lots"],
    queryFn: () => service.lots(id),
    enabled:
      enabled &&
      (confirmation?.type === "INBOUND" ||
        detail?.type === "INBOUND" ||
        printingDoc?.type === "INBOUND" ||
        inboundCompletedDoc?.type === "INBOUND"),
    retry: false,
  });
  const inspectedIds = [...new Set((tab === "Tồn kho & Kiểm định" ? inspections.data : [])?.map((i) => i.balanceId))];
  const selectedDocument =
    confirmation ?? detail ?? printingDoc ?? inboundCompletedDoc;
  const warehouseById = useMemo(
    () => new Map((warehouses.data ?? []).map((w) => [w.id, w])),
    [warehouses.data]
  );
  const targetTransferWarehouseId =
    selectedDocument?.type === "TRANSFER" &&
    selectedDocument.targetWarehouseId &&
    selectedDocument.targetWarehouseId !== id
      ? selectedDocument.targetWarehouseId
      : "";
  const canReadTargetTransferLocations =
    !!targetTransferWarehouseId &&
    (isNetworkAdmin || warehouseById.has(targetTransferWarehouseId)) &&
    !!selectedDocument?.lines.some((l) => !!l.targetLocationId);
  const targetTransferLocations = useQuery({
    queryKey: ["warehouse", targetTransferWarehouseId, "locations"],
    queryFn: () => service.locations(targetTransferWarehouseId),
    enabled: canReadTargetTransferLocations,
    retry: false,
  });
  const visibleLots = [
    ...new Set(
      selectedDocument
        ? selectedDocument.lines.map((line) => line.lotId)
        : tab === "Chứng từ & FEFO" && docView === "documents"
          ? (documents.data ?? [])
              .flatMap((d) => d.lines.map((l) => l.lotId))
              .slice(0, 100)
          : (tab === "Nhật ký" ? movements.data : [])?.map((m) => m.lotId)
    ),
  ];
  const stockLabels = useQuery({
    queryKey: ["warehouse", id, "stock-labels", inspectedIds, visibleLots],
    queryFn: () => service.stockLabels(id, inspectedIds, visibleLots),
    enabled: enabled && (inspectedIds.length > 0 || visibleLots.length > 0),
    retry: false,
  });
  const checkConfirmationReservation = confirmation?.type === "OUTBOUND" && !!confirmation.reservationId;
  const confirmationReservation = useQuery({
    queryKey: ["warehouse", id, "confirmation-reservation", confirmation?.reservationId],
    queryFn: () => service.findReservation(id, confirmation!.reservationId!),
    enabled: enabled && checkConfirmationReservation,
    staleTime: 0,
    retry: false,
  });
  const invalidConfirmationReservation = checkConfirmationReservation && confirmationReservation.isSuccess && (
    !confirmationReservation.data || !["ACTIVE", "PARTIALLY_CONSUMED"].includes(confirmationReservation.data.status) ||
    new Date(confirmationReservation.data.expiresAt).getTime() <= Date.now()
  );
  const reservationConfirmationPending = checkConfirmationReservation && (
    confirmationReservation.isFetching || !confirmationReservation.isSuccess || invalidConfirmationReservation
  );
  const todayIso = useMemo(() => date(new Date()), []);
  const expiryCutoffIso = useMemo(() => {
    const warnDays = rules.data?.expiryWarningDays ?? 3;
    return date(new Date(Date.now() + warnDays * 86400000));
  }, [rules.data?.expiryWarningDays]);

  const warehouseNamesById = useMemo(() => {
    const map = new Map<string, string>();
    (destinations.data ?? []).forEach((w) =>
      map.set(w.id, w.code ? `[${w.code}] ${w.name}` : w.name)
    );
    (warehouses.data ?? []).forEach((w) =>
      map.set(w.id, w.code ? `[${w.code}] ${w.name}` : w.name)
    );
    return map;
  }, [destinations.data, warehouses.data]);
  const warehouse = useMemo(
    () => warehouses.data?.find((w) => w.id === id),
    [warehouses.data, id]
  );
  const locationCodeById = useMemo(() => {
    const map = new Map<string, string>();
    (locations.data ?? []).forEach((l) =>
      map.set(l.id, l.zoneCode ? `[${l.zoneCode}] ${l.code}` : l.code)
    );
    (targetTransferLocations.data ?? []).forEach((l) =>
      map.set(l.id, l.zoneCode ? `[${l.zoneCode}] ${l.code}` : l.code)
    );
    return map;
  }, [locations.data, targetTransferLocations.data]);
  const labelByBalanceId = useMemo(
    () =>
      new Map(
        (stockLabels.data ?? [])
          .filter((b) => b.balanceId)
          .map((b) => [b.balanceId!, b])
      ),
    [stockLabels.data]
  );
  const labelByLotId = useMemo(
    () => new Map((stockLabels.data ?? []).map((b) => [b.lotId, b])),
    [stockLabels.data]
  );
  const inboundLotById = useMemo(
    () => new Map((confirmationLots.data ?? []).map((lot) => [lot.id, lot])),
    [confirmationLots.data]
  );
  const locationLabel = (value: string) =>
    locationCodeById.get(value) ?? value.slice(0, 8);
  async function run(
    fn: () => Promise<unknown>,
    message = "Đã lưu thay đổi.",
    actionId?: string
  ) {
    if (actionId ? actionLoadingId === actionId : busy) return false;
    if (actionId) setActionLoadingId(actionId);
    setBusy(true);
    try {
      await fn();
      await client.invalidateQueries({ queryKey: ["warehouse"] });
      toast.success(message);
      return true;
    } catch (e) {
      toast.error(getApiErrorMessage(e));
      return false;
    } finally {
      if (actionId) setActionLoadingId(null);
      setBusy(false);
    }
  }
  function openNewDocument(
    docType: DocumentType,
    line: { lotId: string; locationId: string } | null = null,
    targetWarehouseId = ""
  ) {
    setEditingDocument(null);
    setPreselectedLine(line);
    setPreselectedTargetWarehouseId(targetWarehouseId);
    setDocumentType(docType);
  }
  const capacityFields = (w?: Warehouse | StorageLocation): Field[] => [
    {
      name: "capacityTons",
      label: "Sức chứa (tấn)",
      type: "number",
      min: 0.01,
      max: 99999999.99,
      step: 0.01,
      value: w?.capacityTons ?? 1,
    },
    {
      name: "tempTargetC",
      label: "Nhiệt độ mục tiêu (°C)",
      type: "number",
      min: -999.9,
      max: 999.9,
      step: 0.1,
      value: w?.tempTargetC ?? 4,
    },
    {
      name: "humidityTarget",
      label: "Độ ẩm mục tiêu (%)",
      type: "number",
      min: 0,
      max: 100,
      step: 0.1,
      value: w?.humidityTarget ?? 85,
    },
  ];
  function editWarehouse(w?: Warehouse) {
    const managerOptions = [
      { value: "", label: "— Chưa gán người phụ trách —" },
      ...(managers.data ?? []).map((m) => ({
        value: m.id,
        label: `${m.fullName} (${m.email})`,
      })),
    ];
    setAction({
      title: w ? "Sửa thông tin kho" : "Tạo kho mới",
      fields: [
        {
          name: "code",
          label: "Mã kho",
          value: w?.code ?? "",
          placeholder: "VD: KHO-HCM01",
          optional: true,
        },
        { name: "name", label: "Tên kho", value: w?.name },
        {
          name: "region",
          label: "Khu vực",
          value: w?.region ?? "MIEN_NAM",
          options: REGION_OPTIONS,
          optional: true,
        },
        {
          name: "province",
          label: "Tỉnh / Thành phố",
          value: w?.province ?? "",
          placeholder: "VD: TP. Hồ Chí Minh, Lâm Đồng",
          optional: true,
        },
        {
          name: "warehouseType",
          label: "Loại hình kho",
          value: w?.warehouseType ?? "COLD_HUB",
          options: WAREHOUSE_TYPE_OPTIONS,
        },
        { name: "location", label: "Địa chỉ", value: w?.location },
        {
          name: "contactPhone",
          label: "Điện thoại liên hệ",
          value: w?.contactPhone ?? "",
          placeholder: "VD: 0901234567",
          optional: true,
        },
        {
          name: "managerId",
          label: "Người phụ trách",
          value: w?.managerId ?? "",
          options: managerOptions,
          optional: true,
        },
        ...capacityFields(w),
      ],
      submit: (data) =>
        service.save(
          {
            code: str(data, "code") || null,
            name: str(data, "name"),
            region: str(data, "region") || null,
            province: str(data, "province") || null,
            warehouseType: str(data, "warehouseType") || "COLD_HUB",
            contactPhone: str(data, "contactPhone") || null,
            location: str(data, "location"),
            capacityTons: num(data, "capacityTons"),
            tempTargetC: num(data, "tempTargetC"),
            humidityTarget: num(data, "humidityTarget"),
            managerId: str(data, "managerId") || null,
          },
          w?.id
        ),
    });
  }
  function editZone(z?: WarehouseZone) {
    setAction({
      title: z ? `Sửa khu vực ${z.code}` : "Tạo khu vực mới",
      fields: [
        {
          name: "code",
          label: "Mã khu vực",
          value: z?.code ?? "",
          placeholder: "VD: KHU-MAT-A",
        },
        {
          name: "name",
          label: "Tên khu vực",
          value: z?.name ?? "",
          placeholder: "VD: Khu lạnh rau lá",
        },
        {
          name: "zoneType",
          label: "Loại khu vực",
          value: z?.zoneType ?? "CHILLED",
          options: ZONE_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        },
        {
          name: "capacityTons",
          label: "Sức chứa khu (tấn)",
          type: "number",
          min: 0.01,
          step: 0.01,
          value: z?.capacityTons ?? "",
          optional: true,
        },
        {
          name: "tempMinC",
          label: "Nhiệt độ tối thiểu (°C)",
          type: "number",
          min: -99.9,
          max: 99.9,
          step: 0.1,
          value: z?.tempMinC ?? 2,
        },
        {
          name: "tempMaxC",
          label: "Nhiệt độ tối đa (°C)",
          type: "number",
          min: -99.9,
          max: 99.9,
          step: 0.1,
          value: z?.tempMaxC ?? 6,
        },
        {
          name: "humidityMin",
          label: "Độ ẩm tối thiểu (%)",
          type: "number",
          min: 0,
          max: 100,
          step: 0.1,
          value: z?.humidityMin ?? 75,
        },
        {
          name: "humidityMax",
          label: "Độ ẩm tối đa (%)",
          type: "number",
          min: 0,
          max: 100,
          step: 0.1,
          value: z?.humidityMax ?? 90,
        },
        {
          name: "description",
          label: "Ghi chú bảo quản",
          value: z?.description ?? "",
          optional: true,
        },
      ],
      submit: (data) => {
        const capRaw = str(data, "capacityTons");
        const zoneType = str(data, "zoneType") || "CHILLED";
        const defaultColor =
          ZONE_TYPE_OPTIONS.find((o) => o.value === zoneType)?.color ?? "#0f766e";
        return service.saveZone(
          id,
          {
            code: str(data, "code"),
            name: str(data, "name"),
            zoneType,
            capacityTons: capRaw ? Number(capRaw) : null,
            tempMinC: num(data, "tempMinC"),
            tempMaxC: num(data, "tempMaxC"),
            humidityMin: num(data, "humidityMin"),
            humidityMax: num(data, "humidityMax"),
            colorHex: z?.colorHex || defaultColor,
            description: str(data, "description") || null,
          },
          z?.id
        );
      },
    });
  }
  function editLocation(l?: StorageLocation, defaultZoneId?: string) {
    const zoneOptions = [
      { value: "", label: "— Chưa gắn khu vực —" },
      ...(zones.data ?? [])
        .filter((z) => z.active || z.id === l?.zoneId)
        .map((z) => ({ value: z.id, label: `[${z.code}] ${z.name}` })),
    ];
    setAction({
      title: l ? "Sửa vị trí / kệ" : "Thêm vị trí / kệ",
      fields: [
        { name: "code", label: "Mã vị trí / kệ", value: l?.code },
        { name: "name", label: "Tên vị trí", value: l?.name },
        {
          name: "zoneId",
          label: "Thuộc khu vực (Zone)",
          value: l?.zoneId ?? defaultZoneId ?? "",
          options: zoneOptions,
          optional: true,
        },
        ...capacityFields(l),
      ],
      submit: (data) =>
        service.saveLocation(
          id,
          {
            code: str(data, "code"),
            name: str(data, "name"),
            zoneId: str(data, "zoneId") || null,
            capacityTons: num(data, "capacityTons"),
            tempTargetC: num(data, "tempTargetC"),
            humidityTarget: num(data, "humidityTarget"),
          },
          l?.id
        ),
    });
  }
  function requestToggleWarehouseStatus(w: Warehouse) {
    setPendingConfirm({
      title: w.active ? `Ngừng hoạt động ${w.name}?` : `Kích hoạt lại ${w.name}?`,
      description: w.active
        ? `Tạm ngừng nhận/xuất hàng mới tại "${w.name}". Chỉ thực hiện được khi hết tồn kho, giữ hàng và chuyến đang đi.`
        : `Kích hoạt lại kho "${w.name}" để tiếp nhận và xuất hàng.`,
      confirmLabel: w.active ? "Ngừng hoạt động" : "Kích hoạt lại",
      onConfirm: () =>
        run(
          () => service.status(w.id, !w.active),
          w.active ? "Đã ngừng hoạt động kho." : "Đã kích hoạt lại kho."
        ),
    });
  }
  function requestToggleZoneStatus(z: WarehouseZone) {
    setPendingConfirm({
      title: z.active ? `Ngừng khu vực ${z.code}?` : `Kích hoạt khu vực ${z.code}?`,
      description: z.active
        ? `Khu vực "${z.name}" cần tắt hết kệ đang hoạt động trước khi tạm ngừng.`
        : `Kích hoạt lại khu vực "${z.name}".`,
      confirmLabel: z.active ? "Ngừng khu vực" : "Kích hoạt",
      onConfirm: () =>
        run(
          () => service.zoneStatus(id, z.id, !z.active),
          z.active ? "Đã ngừng khu vực." : "Đã kích hoạt khu vực."
        ),
    });
  }
  function requestToggleLocationStatus(l: StorageLocation) {
    setPendingConfirm({
      title: l.active ? `Ngừng vị trí ${l.code}?` : `Bật lại vị trí ${l.code}?`,
      description: l.active
        ? `Vị trí "${l.code} · ${l.name}" chỉ ngừng được khi không còn tồn kho.`
        : `Bật lại vị trí "${l.code} · ${l.name}".`,
      confirmLabel: l.active ? "Ngừng vị trí" : "Bật vị trí",
      onConfirm: () =>
        run(
          () => service.locationStatus(id, l.id, !l.active),
          l.active ? "Đã ngừng vị trí." : "Đã bật lại vị trí."
        ),
    });
  }
  const productFields: Field[] = [
    {
      name: "productId",
      label: "Sản phẩm",
      options: (stockProducts.data ?? []).map((p) => ({
        value: p.productId,
        label: p.productName || p.productId,
      })),
    },
    {
      name: "quantityKg",
      label: "Số lượng (kg)",
      type: "number",
      min: 0.001,
      step: 0.001,
      value: 1,
    },
  ];
  const paginated =
    tab === "Nhật ký" ||
    tab === "Tồn kho & Kiểm định" ||
    tab === "Chứng từ & FEFO";
  const pageLength =
    tab === "Chứng từ & FEFO"
      ? docView === "documents"
        ? documents.data?.length
        : reservations.data?.length
      : tab === "Nhật ký"
        ? movements.data?.length
        : inspections.data?.length;
  const activeQuery =
    tab === "Mạng lưới đa kho"
      ? warehouses
      : tab === "Tổng quan"
        ? dashboard
        : tab === "Sơ đồ & Vị trí"
          ? locations
          : tab === "Tồn kho & Kiểm định"
            ? stock
            : tab === "Chứng từ & FEFO"
              ? docView === "documents"
                ? documents
                : reservations
              : tab === "Giám sát & Cảnh báo"
                ? alerts
                : movements;
  if (!authorized)
    return (
      <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm font-medium text-amber-900">
        Tài khoản cần quyền Warehouse hoặc Admin để quản lý kho.
      </p>
    );
  const tabIcons: Record<PrimaryTab, React.ReactNode> = {
    "Mạng lưới đa kho": <Globe2 size={15} />,
    "Tổng quan": <LayoutDashboard size={15} />,
    "Sơ đồ & Vị trí": <MapPin size={15} />,
    "Tồn kho & Kiểm định": <Package size={15} />,
    "Chứng từ & FEFO": <FileText size={15} />,
    "Giám sát & Cảnh báo": <Activity size={15} />,
    "Nhật ký": <History size={15} />,
  };

  return (
    <div className="warehouse-sheet space-y-3.5">
      {/* Unified Command Header */}
      {tab === "Mạng lưới đa kho" ? (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#166534]/20 bg-gradient-to-r from-[#16261E] via-[#1B3A2A] to-[#166534] px-4 py-3 text-white shadow-2xs">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-amber-300">
              <Globe2 className="size-4.5" />
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
                Mạng lưới kho lạnh
              </h1>
              {myAccess.data && (
                <span className="rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-50">
                  {myAccess.data.scopeMode === "ADMIN"
                    ? "Quản trị mạng lưới"
                    : `${warehouses.data?.length ?? 0} kho được phân công`}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="h-8 border-white/25 bg-white/10 text-xs text-white hover:bg-white/20"
              onClick={() => client.invalidateQueries({ queryKey: ["warehouse"] })}
            >
              <RefreshCw size={13} className={enabled && activeQuery.isFetching ? "animate-spin" : ""} />
              Tải lại
            </Button>
            {canCreateWarehouse && (
              <Button
                size="sm"
                variant="secondary"
                className="h-8 border-0 bg-white text-xs text-[#16261E] shadow-2xs hover:bg-[#FBF9F5]"
                onClick={() => editWarehouse()}
              >
                <Plus size={13} />
                Tạo kho mới
              </Button>
            )}
          </div>
        </header>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white px-4 py-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#166534] text-white">
              <WarehouseIcon className="size-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Chọn chi nhánh kho"
                  className="h-8 w-auto min-w-[210px] rounded-xl border-[#D8D1C4] bg-[#FBF9F5] pr-7 text-sm font-bold text-[#16261E]"
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                >
                  {warehouses.data?.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code ? `[${w.code}] ` : ""}
                      {w.name}
                      {w.province ? ` · ${w.province}` : ""}
                      {w.active ? "" : " (Đã ngừng)"}
                    </option>
                  ))}
                </Select>
                {warehouse && (
                  <span
                    className={
                      "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                      (warehouse.active
                        ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                        : "border-rose-200 bg-rose-50 text-rose-800")
                    }
                  >
                    {warehouse.active ? "Hoạt động" : "Đã ngừng"}
                  </span>
                )}
                {myAccess.data && (
                  <span
                    className={
                      "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                      (myAccess.data.scopeMode === "ADMIN"
                        ? "border-purple-200 bg-purple-50 text-purple-900"
                        : currentAccessRole === "MANAGER"
                          ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                          : currentAccessRole === "OPERATOR"
                            ? "border-sky-200 bg-sky-50 text-sky-900"
                            : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
                    }
                  >
                    {myAccess.data.scopeMode === "ADMIN"
                      ? "ADMIN"
                      : currentAccessRole
                        ? currentAccessRole
                        : "Chưa phân quyền"}
                  </span>
                )}
                {enabled && !(tab === "Giám sát & Cảnh báo" && monitorView === "sensors") && (
                  <WarehouseLiveBadge status={liveStatus} />
                )}
              </div>
              {warehouse && (
                <p className="mt-0.5 text-[11px] text-[#576B60]">
                  {regionLabel(warehouse.region)}
                  {warehouse.province ? ` · ${warehouse.province}` : ""} — {warehouse.location}
                  {zones.data ? ` · ${zones.data.length} khu` : ""}
                  {locations.data ? ` · ${locations.data.length} kệ` : ""}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canOperateWarehouse && (
              <>
                <Button
                  size="sm"
                  className="h-8 text-xs"
                  disabled={!warehouse?.active}
                  onClick={() => openNewDocument("INBOUND")}
                >
                  <Plus size={13} />
                  Nhập kho
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs"
                  disabled={!warehouse?.active}
                  onClick={() => openNewDocument("OUTBOUND")}
                >
                  Xuất kho
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs"
                  disabled={!warehouse?.active}
                  onClick={() => openNewDocument("TRANSFER")}
                >
                  Chuyển kho
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-xs text-[#576B60]"
              title="Làm mới dữ liệu"
              aria-label="Làm mới dữ liệu"
              onClick={() => client.invalidateQueries({ queryKey: ["warehouse"] })}
            >
              <RefreshCw size={13} className={enabled && activeQuery.isFetching ? "animate-spin" : ""} />
            </Button>
            {canCreateWarehouse && (
              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                onClick={() => editWarehouse()}
              >
                <Plus size={13} />
                Tạo kho
              </Button>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-1 border-t border-[#EFECE4] pt-2 lg:hidden">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                disabled={t !== "Mạng lưới đa kho" && !enabled}
                onClick={() => setTab(t)}
                className={
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
                  (tab === t
                    ? "bg-emerald-50 text-[#166534]"
                    : "text-[#576B60] hover:bg-[#F4F1EA]")
                }
              >
                {tabIcons[t]}
                <span>{t === "Chứng từ & FEFO" ? "Phiếu kho & Đóng hàng" : t}</span>
              </button>
            ))}
          </div>
        </header>
      )}
      <ErrorNotice error={warehouses.error} />
      {warehouses.isPending && (
        <p role="status" className="rounded-2xl border border-[#E4DFD5] bg-white p-5 text-sm text-[#576B60]">
          Đang tải danh sách kho…
        </p>
      )}

      {tab === "Mạng lưới đa kho" && (
        <WarehouseNetworkPanel
          currentWarehouseId={id}
          warehouses={warehouses.data ?? []}
          onSelectWarehouse={(warehouseId, targetSlug) => {
            setId(warehouseId);
            setTab(TAB_SLUG_TO_PRIMARY[targetSlug ?? "overview"] ?? "Tổng quan");
          }}
          onCreateWarehouse={canCreateWarehouse ? () => editWarehouse() : undefined}
          onEditWarehouse={canManageWarehouse ? (w) => editWarehouse(w) : undefined}
          onToggleWarehouseStatus={
            canManageWarehouse ? (w) => requestToggleWarehouseStatus(w) : undefined
          }
        />
      )}

      {tab !== "Mạng lưới đa kho" &&
        !warehouses.isPending &&
        !warehouses.error &&
        !warehouses.data?.length && (
          <div className="rounded-2xl border border-[#E4DFD5] bg-white p-8 text-center text-[#576B60] shadow-2xs">
            Chưa có kho. Tạo kho đầu tiên để bắt đầu vận hành.
          </div>
        )}

      {enabled && tab !== "Mạng lưới đa kho" && (
        <>
          {(tab === "Tổng quan" || tab === "Nhật ký") && (
            <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
              <span className="whitespace-nowrap font-medium text-[#576B60]">Khoảng ngày:</span>
              <Input
                aria-label="Từ ngày"
                type="date"
                className="h-8 !w-[140px] shrink-0 rounded-xl border-[#D8D1C4] bg-white text-xs"
                value={from}
                onChange={(e) => {
                  const next = e.target.value;
                  setFrom(next);
                  if (next && to && next > to) setTo(next);
                }}
              />
              <span className="text-[#576B60]">→</span>
              <Input
                aria-label="Đến ngày"
                type="date"
                className="h-8 !w-[140px] shrink-0 rounded-xl border-[#D8D1C4] bg-white text-xs"
                min={from}
                value={to}
                onChange={(e) => {
                  const next = e.target.value;
                  setTo(next);
                  if (next && from && next < from) setFrom(next);
                }}
              />
            </div>
          )}

          {tab === "Sơ đồ & Vị trí" && (
            <div className="space-y-4">
              <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSpaceView("heatmap")}
                  className={
                    "rounded-lg px-3 py-1.5 font-semibold transition " +
                    (spaceView === "heatmap"
                      ? "bg-white text-[#166534] shadow-2xs"
                      : "text-[#576B60] hover:text-[#16261E]")
                  }
                >
                  Sơ đồ kho
                </button>
                <button
                  type="button"
                  onClick={() => setSpaceView("locations")}
                  className={
                    "rounded-lg px-3 py-1.5 font-semibold transition " +
                    (spaceView === "locations"
                      ? "bg-white text-[#166534] shadow-2xs"
                      : "text-[#576B60] hover:text-[#16261E]")
                  }
                >
                  Vị trí &amp; Quy đổi
                </button>
              </div>
              {spaceView === "heatmap" && (
                <WarehouseHeatmapPanel
                  key={id}
                  warehouseId={id}
                  liveStatus={liveStatus}
                  canOperate={canOperateWarehouse}
                  onQuickDocument={
                    canOperateWarehouse
                      ? (type, lotId, locationId) =>
                          openNewDocument(
                            type,
                            { lotId, locationId },
                            type === "TRANSFER" ? id : ""
                          )
                      : undefined
                  }
                  onViewAlerts={() => {
                    setAlertStatusFilter("OPEN_ALL");
                    setTab("Giám sát & Cảnh báo");
                    setMonitorView("alerts");
                  }}
                />
              )}
            </div>
          )}

          {tab === "Giám sát & Cảnh báo" && (
            <div className="space-y-4">
              <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setMonitorView("alerts")}
                  className={
                    "rounded-lg px-3 py-1.5 font-semibold transition " +
                    (monitorView === "alerts"
                      ? "bg-white text-[#166534] shadow-2xs"
                      : "text-[#576B60] hover:text-[#16261E]")
                  }
                >
                  Cảnh báo & Đối soát
                </button>
                <button
                  type="button"
                  onClick={() => setMonitorView("sensors")}
                  className={
                    "rounded-lg px-3 py-1.5 font-semibold transition " +
                    (monitorView === "sensors"
                      ? "bg-white text-[#166534] shadow-2xs"
                      : "text-[#576B60] hover:text-[#16261E]")
                  }
                >
                  Cảm biến IoT & Luật
                </button>
              </div>
              {monitorView === "sensors" && (
                <WarehouseMonitoringPanel
                  key={id}
                  warehouseId={id}
                  zones={zones.data ?? []}
                  locations={locations.data ?? []}
                  liveStatus={liveStatus}
                  canOperate={canOperateWarehouse}
                />
              )}
            </div>
          )}

          <ErrorNotice error={locations.error} />
          {((tab === "Sơ đồ & Vị trí" && spaceView === "locations") ||
            (tab === "Chứng từ & FEFO" && docView === "fefo")) && (
            <ErrorNotice error={stockProducts.error} />
          )}
          {(visibleLots.length > 0 || inspectedIds.length > 0) && (
            <ErrorNotice error={stockLabels.error} />
          )}

          {tab === "Tổng quan" && (
            <div className="space-y-4">
              <WarehouseOpsQueue
                warehouseId={id}
                warehouseName={warehouse?.name}
                warehouseActive={warehouse?.active}
                canOperate={canOperateWarehouse}
                documents={documents.data ?? []}
                reservations={reservations.data ?? []}
                locations={locations.data ?? []}
                alerts={alerts.data ?? []}
                incomingLots={incomingFarmerLots.data ?? []}
                defectReports={defectReports.data ?? []}
                pickupShipments={pickupShipments.data ?? []}
                pendingOrders={pendingOrders.data ?? []}
                warehouseNamesById={warehouseNamesById}
                accessibleWarehouses={(warehouses.data ?? []).map((w) => ({
                  id: w.id,
                  name: w.name,
                }))}
                onSwitchWarehouse={(targetWhId) => setId(targetWhId)}
                onCreateDocument={(docType) => openNewDocument(docType)}
                onReceiveLot={(lotId) =>
                  openNewDocument("INBOUND", { lotId, locationId: "" })
                }
                onPrepareOrder={(orderId, orderCode) =>
                  run(
                    () => service.prepareOrder(id, orderId),
                    `Đơn #${orderCode} đã chuyển sang trạng thái Đang chuẩn bị hàng.`
                  )
                }
                onPackOrder={(reservationId, orderCode) =>
                  run(
                    () =>
                      service.quickOutboundPack(id, {
                        reservationId,
                        note: `Đang đóng hàng cho đơn #${orderCode}`,
                      }),
                    `Đơn #${orderCode} đã chuyển sang trạng thái Đang đóng hàng.`
                  )
                }
                onShipOrder={(documentId, orderCode, shipmentCode) =>
                  run(
                    () =>
                      service.handover(
                        id,
                        documentId,
                        `BB-${orderCode}`,
                        shipmentCode || undefined
                      ),
                    `Đơn #${orderCode} đã bàn giao — chuyển sang trạng thái Đang chuyển đi.`
                  )
                }
                onResolveDefectReport={(
                  lotCode,
                  note,
                  evidenceUrl,
                  faultParty,
                  resolutionAction
                ) =>
                  run(
                    () =>
                      service.resolveDefectReport(
                        id,
                        lotCode,
                        note,
                        evidenceUrl,
                        faultParty,
                        resolutionAction
                      ),
                    `Đã gửi biên bản chốt đối soát hàng lỗi cho lô ${lotCode}`
                  )
                }
                onReceiveTransfer={(d) => {
                  setTab("Chứng từ & FEFO");
                  setDocView("documents");
                  setDetail(d);
                }}
                onOpenDocument={(d) => {
                  setConfirmation(d);
                }}
                onJumpOrders={() => {
                  setDocView("fefo");
                  setTab("Chứng từ & FEFO");
                }}
                onJumpAlerts={() => {
                  setAlertStatusFilter("OPEN_ALL");
                  setMonitorView("alerts");
                  setTab("Giám sát & Cảnh báo");
                }}
                onJumpDrafts={() => {
                  setDocTypeFilter("ALL");
                  setDocStatusFilter("DRAFT");
                  setDocView("documents");
                  setTab("Chứng từ & FEFO");
                }}
              />
              <WarehouseOverviewPanel
                dashboard={dashboard.data}
                dashboardPending={dashboard.isPending}
                dashboardError={dashboard.error}
                onRetryDashboard={() => void dashboard.refetch()}
                forecasts={forecast.data}
                forecastError={forecast.error}
                onRetryForecast={() => void forecast.refetch()}
                movements={movements.data}
                onJumpInbound={() => {
                  setDocTypeFilter("INBOUND");
                  setDocStatusFilter("ALL");
                  setDocView("documents");
                  setTab("Chứng từ & FEFO");
                }}
                onJumpOutbound={() => {
                  setDocTypeFilter("OUTBOUND");
                  setDocStatusFilter("ALL");
                  setDocView("documents");
                  setTab("Chứng từ & FEFO");
                }}
                onJumpExpiring={() => {
                  setStockFilterMode("EXPIRING");
                  setTab("Tồn kho & Kiểm định");
                }}
                onJumpHeld={() => {
                  setStockFilterMode("HELD");
                  setTab("Tồn kho & Kiểm định");
                }}
                onJumpAlerts={() => {
                  setAlertStatusFilter("OPEN_ALL");
                  setMonitorView("alerts");
                  setTab("Giám sát & Cảnh báo");
                }}
                onJumpDrafts={() => {
                  setDocTypeFilter("ALL");
                  setDocStatusFilter("DRAFT");
                  setDocView("documents");
                  setTab("Chứng từ & FEFO");
                }}
                onSuggestFefo={() => openNewDocument("OUTBOUND")}
              />
            </div>
          )}
          {tab === "Sơ đồ & Vị trí" && spaceView === "locations" && (
            <>
              <ErrorNotice error={locations.error ?? zones.error} />
              <WarehouseZonesSection
                warehouse={warehouse}
                capacity={capacity.data}
                zones={zones.data ?? []}
                locations={locations.data ?? []}
                heatmapCells={heatmapSummary.data?.cells ?? []}
                canOperate={canOperateWarehouse}
                canManage={canManageWarehouse}
                onEditWarehouse={() => warehouse && editWarehouse(warehouse)}
                onToggleWarehouseStatus={() =>
                  warehouse && requestToggleWarehouseStatus(warehouse)
                }
                onCreateZone={() => editZone()}
                onEditZone={(z) => editZone(z)}
                onToggleZoneStatus={(z) => requestToggleZoneStatus(z)}
                onCreateLocation={(defaultZoneId) =>
                  editLocation(undefined, defaultZoneId)
                }
                onEditLocation={(l) => editLocation(l)}
                onToggleLocationStatus={(l) => requestToggleLocationStatus(l)}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div>
                  <h2 className="text-sm font-bold text-[#16261E]">Quy đổi trọng lượng</h2>
                  <p className="text-xs text-[#576B60]">Kg, g, tấn quy đổi sẵn; khai báo thêm cho bó/hộp.</p>
                </div>
                {canOperateWarehouse && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    onClick={() =>
                      setAction({
                        title: "Khai báo quy đổi trọng lượng",
                        fields: [
                          {
                            name: "productId",
                            label: "Sản phẩm (theo mã SKU / đơn hàng)",
                            ...(stockProducts.data?.length
                              ? {
                                  options: [
                                    { value: "", label: "— Chọn nông sản trong kho —" },
                                    ...stockProducts.data.map((p) => ({
                                      value: p.productId,
                                      label:
                                        p.productName && p.productName !== p.productId
                                          ? `${p.productName} (${p.productId})`
                                          : p.productId,
                                    })),
                                  ],
                                }
                              : { placeholder: "VD: SKU:1 hoặc tên sản phẩm" }),
                          },
                          { name: "unit", label: "Đơn vị (bó, hộp…)" },
                          {
                            name: "kgPerUnit",
                            label: "Kg / đơn vị",
                            type: "number",
                            min: 0.000001,
                            step: 0.000001,
                          },
                        ],
                        submit: (data) =>
                          service.saveConversion(id, {
                            productId: str(data, "productId"),
                            unit: str(data, "unit"),
                            kgPerUnit: num(data, "kgPerUnit"),
                          }),
                      })
                    }
                  >
                    Khai báo quy đổi
                  </Button>
                )}
              </div>
              <ErrorNotice error={conversions.error} />
              <Table
                head={["Sản phẩm", "Đơn vị", "Kg / đơn vị", "Người cập nhật"]}
                numericCols={[2]}
                empty={!conversions.data?.length}
              >
                {conversions.data?.map((c) => {
                  const matchedProduct = stockProducts.data?.find(
                    (p) => p.productId === c.productId
                  );
                  return (
                    <tr key={c.productId + ":" + c.unit}>
                      <td>
                        {matchedProduct &&
                        matchedProduct.productName !== c.productId ? (
                          <div>
                            <p className="font-medium text-[#16261E]">
                              {matchedProduct.productName}
                            </p>
                            <p className="font-mono text-[11px] text-[#576B60]">
                              {c.productId}
                            </p>
                          </div>
                        ) : (
                          c.productId
                        )}
                      </td>
                      <td>{c.unit}</td>
                      <td className="text-right font-mono tabular-nums">
                        {c.kgPerUnit.toLocaleString("vi-VN", {
                          maximumFractionDigits: 6,
                        })}
                      </td>
                      <td>
                        {c.updatedBy} · {time(c.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            </>
          )}
          {tab === "Tồn kho & Kiểm định" && (
            <WarehouseStockTab
              warehouseName={warehouse?.name}
              canOperate={canOperateWarehouse}
              rows={stock.data?.rows ?? []}
              hasNext={stock.data?.hasNext}
              stockLoaded={stock.isSuccess}
              stockError={stock.error}
              inspections={inspections.data ?? []}
              inspectionsError={inspections.error}
              stockPage={stockPage}
              onStockPageChange={setStockPage}
              stockSearch={stockSearch}
              onStockSearchChange={setStockSearch}
              zones={zones.data ?? []}
              locations={locations.data ?? []}
              filterMode={stockFilterMode}
              onFilterModeChange={setStockFilterMode}
              todayIso={todayIso}
              expiryCutoffIso={expiryCutoffIso}
              locationLabel={locationLabel}
              inspectionLotCode={(balanceId) =>
                labelByBalanceId.get(balanceId)?.lotCode ??
                balanceId.slice(0, 8)
              }
              onInspect={(b) =>
                setAction({
                  title: b.held ? "Giải phóng cách ly" : "Kiểm tra và cách ly",
                  fields: [
                    { name: "note", label: "Kết quả kiểm tra và lý do" },
                  ],
                  submit: (data) =>
                    service.inspect(id, b.id, !b.held, str(data, "note")),
                })
              }
              onQuickDocument={(docType, balance) =>
                openNewDocument(
                  docType,
                  { lotId: balance.lotId, locationId: balance.locationId },
                  docType === "TRANSFER" ? id : ""
                )
              }
            />
          )}
          {tab === "Chứng từ & FEFO" && (
            <div className="inline-flex rounded-xl border border-[#E4DFD5] bg-[#F4F1EA] p-1 text-xs">
              <button
                type="button"
                onClick={() => setDocView("documents")}
                className={
                  "rounded-lg px-3 py-1.5 font-semibold transition " +
                  (docView === "documents"
                    ? "bg-white text-[#166534] shadow-2xs"
                    : "text-[#576B60] hover:text-[#16261E]")
                }
              >
                Chứng từ kho
              </button>
              <button
                type="button"
                onClick={() => setDocView("fefo")}
                className={
                  "rounded-lg px-3 py-1.5 font-semibold transition " +
                  (docView === "fefo"
                    ? "bg-white text-[#166534] shadow-2xs"
                    : "text-[#576B60] hover:text-[#16261E]")
                }
              >
                Chuẩn bị &amp; Đóng hàng
              </button>
            </div>
          )}
          {tab === "Chứng từ & FEFO" && docView === "documents" && (
            <WarehouseDocumentsTab
              warehouseId={id}
              warehouseName={warehouse?.name}
              warehouseActive={warehouse?.active ?? false}
              warehouseNamesById={warehouseNamesById}
              documents={documents.data ?? []}
              error={documents.error}
              busy={busy}
              actionLoadingId={actionLoadingId}
              typeFilter={docTypeFilter}
              statusFilter={docStatusFilter}
              onTypeFilterChange={setDocTypeFilter}
              onStatusFilterChange={setDocStatusFilter}
              onCreateDocument={(t) => openNewDocument(t)}
              onOpenDetail={(d) => setDetail(d)}
              onOpenPrint={(d) => setPrintingDoc(d)}
              onEditDraft={(d) => {
                setPreselectedLine(null);
                setPreselectedTargetWarehouseId("");
                setEditingDocument(d);
                setDocumentType(d.type);
              }}
              onConfirmDocument={(d) => setConfirmation(d)}
              onRequestCancel={(d) =>
                setPendingConfirm({
                  title: "Hủy phiếu nháp",
                  description: `Hủy phiếu ${labels[d.type].toLowerCase()} #${d.id.slice(0, 8)}? Thao tác không thể hoàn tác.`,
                  confirmLabel: "Hủy phiếu",
                  onConfirm: () =>
                    run(
                      () => service.cancel(id, d.id),
                      "Đã hủy phiếu.",
                      `cancel-${d.id}`
                    ),
                })
              }
              onReceiveTransfer={(d) => {
                const activeLocalLocations = (locations.data ?? []).filter(
                  (loc) => loc.active
                );
                const locationOptions = activeLocalLocations.map((loc) => ({
                  value: loc.id,
                  label: `${loc.zoneCode ? `[${loc.zoneCode}] ` : ""}${loc.code} – ${loc.name}`,
                }));
                setAction({
                  title: "Nhận hàng chuyển kho",
                  fields: [
                    ...d.lines.flatMap((l) => {
                      const lotMeta = labelByLotId.get(l.lotId);
                      const lotTitle = lotMeta?.lotCode
                        ? `${lotMeta.lotCode} (${lotMeta.productName || lotMeta.productId})`
                        : `Lô #${l.lotId}`;
                      return [
                        {
                          name: "receive-" + l.id,
                          label:
                            lotTitle +
                            " · Tổng nhận (kg) (đã nhận " +
                            quantity(l.receivedKg) +
                            ")",
                          type: "number",
                          min: roundKg(l.receivedKg ?? 0),
                          max: roundKg(l.quantityKg),
                          step: 0.001,
                          value: roundKg(l.quantityKg),
                        },
                        {
                          name: "target-loc-" + l.id,
                          label: lotTitle + " · Vị trí kệ nhận tại kho",
                          value: l.targetLocationId ?? "",
                          options: locationOptions,
                        },
                      ];
                    }),
                    {
                      name: "note",
                      label: "Ghi chú nhận hàng",
                      optional: true,
                    },
                  ],
                  submit: (data) =>
                    service.receive(
                      id,
                      d.id,
                      d.lines.map((l) => ({
                        lineId: l.id ?? "",
                        receivedKg: num(data, "receive-" + l.id),
                        targetLocationId: str(data, "target-loc-" + l.id),
                      })),
                      str(data, "note")
                    ),
                });
              }}
              onHandover={(d) =>
                setAction({
                  title: "Ghi nhận bàn giao",
                  fields: [
                    {
                      name: "reference",
                      label: "Mã biên bản bàn giao",
                    },
                    ...(d.type === "OUTBOUND"
                      ? [
                          {
                            name: "shipmentCode",
                            label: "Mã chuyến giao",
                            placeholder: "Để trống dùng chuyến của đơn",
                            optional: true,
                            ...(shipmentOptions.length > 0
                              ? {
                                  options: [
                                    { value: "", label: "— Theo chuyến của đơn —" },
                                    ...shipmentOptions,
                                  ],
                                }
                              : {}),
                          },
                        ]
                      : d.type === "TRANSFER" && d.inTransit && !d.shipmentCode
                        ? [
                            {
                              name: "shipmentCode",
                              label: "Mã chuyến chuyển kho",
                              optional: true,
                              ...(shipmentOptions.length > 0
                                ? {
                                    options: [
                                      { value: "", label: "— Gắn sau —" },
                                      ...shipmentOptions,
                                    ],
                                  }
                                : {}),
                            },
                          ]
                        : []),
                  ],
                  submit: (data) =>
                    service.handover(
                      id,
                      d.id,
                      str(data, "reference"),
                      str(data, "shipmentCode") || undefined
                    ),
                })
              }
              onAttachShipment={(d) =>
                setAction({
                  title: "Gắn mã chuyến giao",
                  fields: [
                    {
                      name: "shipmentCode",
                      label: "Mã chuyến giao",
                      placeholder: "VD: SHIP-...",
                      ...(shipmentOptions.length > 0 ? { options: shipmentOptions } : {}),
                    },
                  ],
                  submit: (data) =>
                    service.handover(
                      id,
                      d.id,
                      d.handoverReference!,
                      str(data, "shipmentCode")
                    ),
                })
              }
            />
          )}
          {tab === "Chứng từ & FEFO" && docView === "fefo" && (
            <div className="space-y-3">
              <div className="space-y-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => {
                        setReservingOrderCode("");
                        setReserving(true);
                      }}
                    >
                      Chuẩn bị hàng cho đơn
                    </Button>
                    {!!expiredPaidOrders.data?.length && (
                      <button
                        type="button"
                        onClick={() => {
                          setReservingOrderCode("");
                          setReserving(true);
                        }}
                        className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        {expiredPaidOrders.data.length} đơn đã thanh toán cần giữ lại hàng
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search
                        size={13}
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#576B60]"
                      />
                      <input
                        type="text"
                        value={resQuery}
                        onChange={(e) => setResQuery(e.target.value)}
                        placeholder="Tìm mã đơn, mã giữ, tên món, lô, kệ…"
                        className="h-8 w-64 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] pl-8 pr-7 text-xs text-[#16261E] outline-none focus:border-[#166534] focus:bg-white sm:w-72"
                      />
                      {resQuery && (
                        <button
                          type="button"
                          aria-label="Xóa từ khóa tìm kiếm"
                          onClick={() => setResQuery("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#576B60] hover:bg-[#EFECE4] hover:text-[#16261E]"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                    <span className="whitespace-nowrap rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#16261E]">
                      {sortedReservations.length} / {resCounts.ALL} lượt giữ
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F4F1EA] pt-2.5">
                  {(
                    [
                      { key: "ALL", label: "Tất cả", count: resCounts.ALL },
                      { key: "ACTIVE", label: "Đang giữ", count: resCounts.ACTIVE },
                      { key: "PARTIAL", label: "Xuất một phần", count: resCounts.PARTIAL },
                      { key: "CONSUMED", label: "Đã xuất", count: resCounts.CONSUMED },
                      {
                        key: "RELEASED_EXPIRED",
                        label: "Đã giải phóng / Hết hạn",
                        count: resCounts.RELEASED_EXPIRED,
                      },
                      {
                        key: "NEEDS_REPREPARE",
                        label: "Cần chuẩn bị lại",
                        count: resCounts.NEEDS_REPREPARE,
                      },
                    ] as const
                  ).map((chip) => {
                    const active = resStatusFilter === chip.key;
                    const highlightWarn = chip.key === "NEEDS_REPREPARE" && chip.count > 0;
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() => setResStatusFilter(chip.key)}
                        className={
                          "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition " +
                          (active
                            ? highlightWarn
                              ? "border-amber-600 bg-amber-600 text-white"
                              : "border-[#166534] bg-[#166534] text-white"
                            : highlightWarn
                              ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                              : "border-[#E4DFD5] bg-[#FBF9F5] text-[#576B60] hover:bg-[#F4F1EA] hover:text-[#16261E]")
                        }
                      >
                        <span>{chip.label}</span>
                        <span
                          className={
                            "rounded-full px-1.5 font-mono text-[10px] font-bold " +
                            (active ? "bg-white/20 text-white" : "bg-white text-[#16261E]")
                          }
                        >
                          {chip.count}
                        </span>
                      </button>
                    );
                  })}
                  {(resQuery || resStatusFilter !== "ALL") && (
                    <button
                      type="button"
                      onClick={() => {
                        setResQuery("");
                        setResStatusFilter("ALL");
                      }}
                      className="ml-auto text-[11px] font-semibold text-[#166534] hover:underline"
                    >
                      Đặt lại bộ lọc
                    </button>
                  )}
                </div>
              </div>
              {allocation && (
                <div className="space-y-2.5">
                  <Table
                    head={["Lô", "Vị trí", "Hạn dùng", "Số lượng (kg)"]}
                    numericCols={[3]}
                    empty={!allocation.length}
                  >
                    {allocation.map((a) => (
                      <tr key={a.balanceId}>
                        <td className="font-mono font-medium">{a.lotCode}</td>
                        <td>{locationLabel(a.locationId)}</td>
                        <td className="font-mono text-xs">{a.expiryDate}</td>
                        <td className="text-right font-mono tabular-nums">{quantity(a.quantityKg)}</td>
                      </tr>
                    ))}
                  </Table>
                  <Button
                    size="sm"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() =>
                      run(
                        () =>
                          service.createDocument(id, "OUTBOUND", {
                            note: "Đề xuất FEFO",
                            lines: allocation.map((a) => ({
                              lotId: a.lotId,
                              locationId: a.locationId,
                              quantityKg: a.quantityKg,
                            })),
                          }),
                        "Đã tạo phiếu xuất nháp."
                      )
                    }
                  >
                    Lập phiếu xuất theo đề xuất
                  </Button>
                </div>
              )}
              <ErrorNotice error={reservations.error} />
              <Table
                head={[
                  "Mã giữ",
                  "Đơn / Mặt hàng",
                  "Hết hạn",
                  "Trạng thái",
                  "Đã xuất / Còn lại (kg)",
                  "Thao tác",
                ]}
                sortKeys={[undefined, undefined, "expiresAt", "status", "remainingKg", undefined]}
                sort={resSort ?? undefined}
                onSort={(key) =>
                  setResSort((prev) =>
                    prev?.key === key
                      ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
                      : { key, dir: "asc" }
                  )
                }
                numericCols={[4]}
                empty={!sortedReservations.length}
              >
                {pagedReservations.map((r) => {
                  const awaitingPayment = r.orderStatus === "PENDING_PAYMENT";
                  const reservationProducts = new Map<
                    string,
                    { name: string; quantityKg: number; lots: string[] }
                  >();
                  for (const line of r.lines) {
                    const key = line.productId || line.productName || line.lotCode;
                    const loc = resLocationById.get(line.locationId);
                    const lotTag = loc ? `${line.lotCode} · ${loc.code}` : line.lotCode;
                    const item = reservationProducts.get(key) ?? {
                      name: line.productName || line.productId || line.lotCode,
                      quantityKg: 0,
                      lots: [],
                    };
                    item.quantityKg += line.quantityKg;
                    if (lotTag && !item.lots.includes(lotTag)) item.lots.push(lotTag);
                    reservationProducts.set(key, item);
                  }
                  const canPrepareAgain = canReprepareReservation(r);
                  const orderLabelText = r.orderCode ? "#" + r.orderCode : String(r.orderId);
                  return (
                  <tr key={r.id}>
                    <td className="font-mono text-xs text-[#576B60]">{r.id.slice(0, 8)}</td>
                    <td>
                      <button
                        type="button"
                        title="Bấm để lọc nhanh tất cả lượt giữ của đơn này"
                        onClick={() => setResQuery(r.orderCode || String(r.orderId))}
                        className="font-semibold text-[#16261E] hover:text-[#166534] hover:underline"
                      >
                        {orderLabelText}
                      </button>
                      {!!reservationProducts.size && (
                        <div className="mt-1 space-y-1">
                          {[...reservationProducts.entries()].map(([key, item]) => (
                            <div key={key} className="space-y-0.5">
                              <p className="line-clamp-1 text-[11px] text-[#576B60]" title={item.name}>
                                {item.name} · <strong className="font-mono text-[#16261E]">{quantity(item.quantityKg)} kg</strong>
                              </p>
                              {item.lots.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {item.lots.slice(0, 3).map((tag) => (
                                    <span
                                      key={tag}
                                      className="inline-flex rounded border border-[#E4DFD5] bg-[#FBF9F5] px-1.5 py-0.2 font-mono text-[10px] text-[#576B60]"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                  {item.lots.length > 3 && (
                                    <span className="font-mono text-[10px] text-[#576B60]">
                                      +{item.lots.length - 3}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {r.orderStatus && (
                        <span
                          className={
                            "mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold " +
                            (awaitingPayment
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-50 text-[#166534]")
                          }
                        >
                          {ORDER_STATUS_LABELS[r.orderStatus.toUpperCase()] ?? r.orderStatus}
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-[#576B60]">{time(r.expiresAt)}</td>
                    <td>
                      <Status value={r.status} />
                    </td>
                    <td className="text-right font-mono tabular-nums">
                      {quantity(
                        r.lines.reduce(
                          (sum, l) => sum + (l.dispatchedKg ?? 0),
                          0
                        )
                      )}
                      {" / "}
                      {quantity(
                        r.lines.reduce(
                          (sum, l) =>
                            sum + l.quantityKg - (l.dispatchedKg ?? 0),
                          0
                        )
                      )}
                    </td>
                    <td>
                      {canPrepareAgain && (
                        <Button
                          size="sm"
                          className="h-7 text-xs"
                          disabled={busy || !warehouse?.active}
                          onClick={() =>
                            run(
                              () => service.prepareOrder(id, r.orderId),
                              `Đơn #${r.orderCode || r.orderId} đã được giữ hàng lại theo FEFO.`
                            )
                          }
                        >
                          Chuẩn bị lại
                        </Button>
                      )}
                      {(r.status === "ACTIVE" ||
                        r.status === "PARTIALLY_CONSUMED") && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            className="h-7 text-xs"
                            disabled={busy || awaitingPayment || !warehouse?.active}
                            title={
                              awaitingPayment
                                ? "Đơn chưa thanh toán"
                                : undefined
                            }
                            onClick={() => {
                              const orderLabel = r.orderCode ? "#" + r.orderCode : String(r.orderId);
                              const defaultRef = "BB-" + (r.orderCode || r.orderId);
                              setAction({
                                title: "Xuất & Bàn giao " + orderLabel,
                                fields: [
                                  {
                                    name: "reference",
                                    label: "Mã biên bản bàn giao",
                                    value: defaultRef,
                                  },
                                  {
                                    name: "shipmentCode",
                                    label: "Mã chuyến giao",
                                    placeholder: "Để trống theo chuyến đơn",
                                    optional: true,
                                    ...(shipmentOptions.length > 0
                                      ? {
                                          options: [
                                            { value: "", label: "— Theo chuyến của đơn —" },
                                            ...shipmentOptions,
                                          ],
                                        }
                                      : {}),
                                  },
                                ],
                                submit: (data) =>
                                  service.quickOutboundHandover(id, {
                                    reservationId: r.id,
                                    reference: str(data, "reference") || defaultRef,
                                    shipmentCode: str(data, "shipmentCode") || undefined,
                                    note: "Xuất nhanh & bàn giao cho đơn " + orderLabel,
                                  }),
                              });
                            }}
                          >
                            Xuất &amp; Bàn giao
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-7 text-xs"
                            disabled={busy || awaitingPayment || !warehouse?.active}
                            onClick={() => {
                              const pendingLines = r.lines.filter(
                                (l) => roundKg(l.quantityKg - (l.dispatchedKg ?? 0)) > 0
                              );
                              const orderLabel = r.orderCode ? "#" + r.orderCode : String(r.orderId);
                              setAction({
                                title: "Xuất kho đơn " + orderLabel,
                                fields: pendingLines.map((l) => {
                                  const rem = roundKg(l.quantityKg - (l.dispatchedKg ?? 0));
                                  return {
                                    name: "qty-" + l.balanceId,
                                    label:
                                      l.lotCode +
                                      " · " +
                                      locationLabel(l.locationId) +
                                      " (tối đa " +
                                      quantity(rem) +
                                      " kg)",
                                    type: "number",
                                    min: 0,
                                    step: 0.001,
                                    max: rem,
                                    value: rem,
                                  };
                                }),
                                submit: (data) => {
                                  const lines = pendingLines
                                    .map((l) => ({
                                      lotId: l.lotId,
                                      locationId: l.locationId,
                                      quantityKg: num(
                                        data,
                                        "qty-" + l.balanceId
                                      ),
                                    }))
                                    .filter((l) => l.quantityKg > 0);
                                  if (!lines.length)
                                    throw new Error(
                                      "Nhập ít nhất một lượng xuất lớn hơn 0."
                                    );
                                  return service.createDocument(
                                    id,
                                    "OUTBOUND",
                                    {
                                      reservationId: r.id,
                                      note: "Xuất cho đơn " + orderLabel,
                                      lines,
                                    }
                                  );
                                },
                              });
                            }}
                          >
                            Lập phiếu xuất
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-7 text-xs"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () => service.reconcile(id, r.id),
                                "Đã phân bổ lại giữ hàng."
                              )
                            }
                          >
                            Phân bổ lại
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="h-7 text-xs"
                            disabled={busy}
                            onClick={() =>
                              setPendingConfirm({
                                title: "Giải phóng giữ hàng",
                                description: `Giải phóng giữ hàng đơn ${r.orderCode ? "#" + r.orderCode : r.orderId} về tồn khả dụng?`,
                                confirmLabel: "Giải phóng",
                                onConfirm: () =>
                                  run(
                                    () => service.release(id, r.id),
                                    "Đã giải phóng giữ hàng."
                                  ),
                              })
                            }
                          >
                            Giải phóng
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            className="h-7 border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              setRejectOrderReason("");
                              setRejectOrderTarget({
                                reservationId: r.id,
                                orderLabel: r.orderCode ? "#" + r.orderCode : String(r.orderId),
                              });
                            }}
                          >
                            Từ chối / Hủy đơn
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </Table>
              {sortedReservations.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] px-4 py-2 text-[11px] text-[#576B60]">
                  <span>
                    Hiển thị{" "}
                    <strong className="font-mono text-[#16261E]">
                      {(safeResPage - 1) * RES_PAGE_SIZE + 1}–
                      {Math.min(safeResPage * RES_PAGE_SIZE, sortedReservations.length)}
                    </strong>{" "}
                    / <strong className="font-mono text-[#16261E]">{sortedReservations.length}</strong> lượt giữ
                  </span>
                  {totalResPages > 1 && (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeResPage <= 1}
                        onClick={() => setResPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[#E4DFD5] bg-white px-2 font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                      >
                        <ChevronLeft size={13} />
                        Trước
                      </button>
                      <span className="px-2 font-mono font-semibold text-[#16261E]">
                        {safeResPage} / {totalResPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeResPage >= totalResPages}
                        onClick={() => setResPage((p) => Math.min(totalResPages, p + 1))}
                        className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[#E4DFD5] bg-white px-2 font-semibold text-[#16261E] hover:bg-[#F4F1EA] disabled:opacity-40"
                      >
                        Sau
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {tab === "Giám sát & Cảnh báo" && monitorView === "alerts" && (
            <WarehouseAlertsTab
              alerts={alerts.data ?? []}
              rules={rules.data}
              alertsError={alerts.error}
              rulesError={rules.error}
              busy={busy}
              statusFilter={alertStatusFilter}
              locationLabel={locationLabel}
              onStatusFilterChange={setAlertStatusFilter}
              onRefreshAlerts={() =>
                run(() => service.refreshAlerts(id), "Đã quét cảnh báo.")
              }
              onReconcileEndOfDay={async () => {
                if (busy) return;
                setBusy(true);
                try {
                  const report = await service.reconcileEndOfDay(id);
                  await client.invalidateQueries({ queryKey: ["warehouse"] });
                  setReconcileResult(report);
                  toast.success(
                    report.diffKg === 0
                      ? "Đối soát cuối ngày khớp sổ cái 100%."
                      : `Phát hiện chênh lệch sổ cái ${quantity(report.diffKg)} kg!`
                  );
                } catch (e) {
                  toast.error(getApiErrorMessage(e));
                } finally {
                  setBusy(false);
                }
              }}
              onConfigureRules={() =>
                setAction({
                  title: "Ngưỡng cảnh báo",
                  fields: [
                    {
                      name: "expiry",
                      label: "Cảnh báo trước hạn (ngày)",
                      type: "number",
                      min: 0,
                      max: 365,
                      value: rules.data?.expiryWarningDays,
                    },
                    {
                      name: "stale",
                      label: "Lưu kho dài (ngày)",
                      type: "number",
                      min: 1,
                      max: 3650,
                      value: rules.data?.staleDays,
                    },
                    {
                      name: "low",
                      label: "Tồn tối thiểu / sản phẩm (kg)",
                      type: "number",
                      min: 0,
                      step: 0.001,
                      value: rules.data?.lowStockKg,
                    },
                  ],
                  submit: (data) =>
                    service.saveRules(id, {
                      expiryWarningDays: num(data, "expiry"),
                      staleDays: num(data, "stale"),
                      lowStockKg: num(data, "low"),
                    }),
                })
              }
              onActAlert={(a, targetStatus) =>
                setAction({
                  title:
                    targetStatus === "RESOLVED"
                      ? "Hoàn tất cảnh báo"
                      : "Tiếp nhận cảnh báo",
                  fields: [{ name: "note", label: "Ghi nhận xử lý" }],
                  submit: (data) =>
                    service.act(id, a.id, targetStatus, str(data, "note")),
                })
              }
              onViewHistory={async (alertId) => {
                try {
                  setHistory(await service.alertHistory(id, alertId));
                } catch (e) {
                  toast.error(getApiErrorMessage(e));
                }
              }}
            />
          )}
          {tab === "Nhật ký" && (
            <WarehouseMovementsTab
              warehouseName={warehouse?.name}
              movements={movements.data ?? []}
              error={movements.error}
              locationLabel={locationLabel}
              getLotMeta={(lotId) =>
                labelByLotId.get(lotId) ?? inboundLotById.get(lotId)
              }
            />
          )}
          {paginated && (
            <div className="flex items-center justify-end gap-2.5 text-xs text-[#576B60]">
              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Trước
              </Button>
              <span className="font-medium">
                {tab === "Tồn kho & Kiểm định"
                  ? `Kiểm định · Trang ${page + 1}`
                  : `Trang ${page + 1}`}
              </span>
              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={pageLength !== 100}
                onClick={() => setPage(page + 1)}
              >
                Sau
              </Button>
            </div>
          )}
        </>
      )}
      {reserving && (
        <WarehouseOrderReservation
          key={`${id}-${reservingOrderCode}`}
          warehouseId={id}
          pendingOrders={pendingOrders.data ?? []}
          initialOrderCode={reservingOrderCode}
          busy={busy}
          close={() => {
            setReserving(false);
            setReservingOrderCode("");
          }}
          reserve={(orderId, product, kg, ttl) =>
            run(() => service.reserve(id, orderId, product, kg, ttl), "Đã chuyển đơn sang trạng thái Đang chuẩn bị hàng.")
          }
        />
      )}
      {action && (
        <Modal title={action.title} onClose={() => setAction(null)}>
          <form
            className="max-h-[65vh] space-y-3 overflow-auto pr-1"
            onSubmit={async (e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              if (await run(() => action.submit(data))) setAction(null);
            }}
          >
            {action.fields.map((f) => (
              <label key={f.name} className="block space-y-1 text-xs">
                <span className="font-semibold text-[#16261E]">{f.label}</span>
                {f.options ? (
                  <Select
                    name={f.name}
                    required={!f.optional}
                    defaultValue={f.value ?? ""}
                  >
                    {!f.options.some((o) => o.value === "") && (
                      <option value="">Chọn…</option>
                    )}
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    name={f.name}
                    type={f.type ?? "text"}
                    required={!f.optional}
                    defaultValue={f.value}
                    placeholder={f.placeholder}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    maxLength={500}
                  />
                )}
              </label>
            ))}
            <div className="flex justify-end gap-2 border-t border-[#E4DFD5] pt-3">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                onClick={() => setAction(null)}
              >
                Đóng
              </Button>
              <Button type="submit" size="sm" className="h-8 text-xs" disabled={busy}>
                Lưu
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {documentType && !editorStock.data && (
        <Modal
          title={editingDocument ? "Sửa phiếu nháp" : "Lập phiếu kho"}
          onClose={() => {
            setDocumentType(null);
            setPreselectedLine(null);
            setPreselectedTargetWarehouseId("");
            setEditingDocument(null);
          }}
        >
          {editorStock.isError ? (
            <div className="space-y-3">
              <ErrorNotice error={editorStock.error} />
              <Button size="sm" onClick={() => editorStock.refetch()}>Thử lại</Button>
            </div>
          ) : (
            <p role="status" className="text-sm text-[#576B60]">Đang tải tồn kho…</p>
          )}
        </Modal>
      )}
      {documentType && editorStock.data && (
        <WarehouseDocumentEditor
          key={
            id +
            documentType +
            (editingDocument ? ":edit:" + editingDocument.id : "") +
            (preselectedLine
              ? ":" + preselectedLine.lotId + ":" + preselectedLine.locationId
              : "") +
            (preselectedTargetWarehouseId
              ? ":" + preselectedTargetWarehouseId
              : "")
          }
          warehouseId={id}
          type={documentType}
          warehouses={warehouses.data ?? []}
          locations={locations.data ?? []}
          balances={editorStock.data}
          busy={busy}
          initialLine={preselectedLine}
          initialTargetWarehouseId={preselectedTargetWarehouseId || undefined}
          editingDocument={editingDocument}
          run={run}
          close={() => {
            setDocumentType(null);
            setPreselectedLine(null);
            setPreselectedTargetWarehouseId("");
            setEditingDocument(null);
          }}
          onOrderOutbound={() => {
            setDocumentType(null);
            setPreselectedLine(null);
            setPreselectedTargetWarehouseId("");
            setEditingDocument(null);
            setDocView("fefo");
            setTab("Chứng từ & FEFO");
          }}
          onCompleted={(doc) => {
            if (doc.type === "INBOUND") {
              setInboundCompletedDoc(doc);
            }
          }}
        />
      )}
      {confirmation && (
        <Modal
          size="wide"
          title={`Xác nhận phiếu ${labels[confirmation.type].toLowerCase()}`}
          onClose={() => !busy && setConfirmation(null)}
        >
          <div className="space-y-4">
            {checkConfirmationReservation && confirmationReservation.isFetching && (
              <p role="status" className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                Đang kiểm tra hiệu lực giữ hàng…
              </p>
            )}
            {checkConfirmationReservation && <ErrorNotice error={confirmationReservation.error} />}
            {invalidConfirmationReservation && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                Lượt giữ hàng đã hết hiệu lực. Hãy hủy phiếu nháp này, giữ hàng lại cho đơn và lập phiếu xuất mới.
              </p>
            )}
            <p className="text-sm text-[#576B60]">
              Xác nhận phiếu{" "}
              <strong className="text-[#16261E]">
                {labels[confirmation.type]}
              </strong>{" "}
              <code className="rounded bg-[#F4F1EA] px-1.5 py-0.5 font-mono text-xs text-[#16261E]">
                {confirmation.id.slice(0, 8)}
              </code>{" "}
              và cập nhật tồn kho?
            </p>
            {confirmation.note && (
              <p className="rounded-xl border border-[#E4DFD5] bg-white px-3 py-2 text-xs text-[#576B60]">
                <strong className="text-[#16261E]">Ghi chú:</strong> {confirmation.note}
              </p>
            )}
            <div className="max-h-60 overflow-y-auto rounded-xl border border-[#E4DFD5] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] uppercase tracking-wide text-[#576B60]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Nông sản / mã lô</th>
                    <th className="px-3 py-2 font-semibold">Vị trí</th>
                    {confirmation.type === "TRANSFER" && (
                      <th className="px-3 py-2 font-semibold">Vị trí đích</th>
                    )}
                    <th className="px-3 py-2 text-right font-semibold">Số lượng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {confirmation.lines.map((l, i) => (
                    <tr key={i} className="hover:bg-[#FBF9F5]">
                      <td className="px-3 py-2 font-mono text-[#16261E]">
                        <p className="font-sans font-semibold">
                          {labelByLotId.get(l.lotId)?.productName ??
                            labelByLotId.get(l.lotId)?.productId ??
                            inboundLotById.get(l.lotId)?.productName ??
                            inboundLotById.get(l.lotId)?.productId ??
                            "Lô nông sản"}
                        </p>
                        <span className="text-[11px] text-[#576B60]">
                          {labelByLotId.get(l.lotId)?.lotCode ?? inboundLotById.get(l.lotId)?.lotCode ?? l.lotId.slice(0, 8)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#576B60]">
                        {locationLabel(l.locationId)}
                      </td>
                      {confirmation.type === "TRANSFER" && (
                        <td className="px-3 py-2 text-[#576B60]">
                          {l.targetLocationId
                            ? locationLabel(l.targetLocationId)
                            : confirmation.targetWarehouseId !== confirmation.warehouseId
                              ? "Chọn khi tiếp nhận"
                              : "—"}
                        </td>
                      )}
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#16261E]">
                        {(confirmation.type === "COUNT" || confirmation.type === "ADJUSTMENT") && l.expectedKg != null ? (
                          <>
                            {quantity(l.expectedKg)} → {quantity(l.quantityKg)} kg
                            <span className="block font-sans text-[11px] font-normal text-[#576B60]">
                              Chênh {l.quantityKg > l.expectedKg ? "+" : ""}{quantity(l.quantityKg - l.expectedKg)} kg
                            </span>
                          </>
                        ) : (
                          <>
                            <span>{quantity(l.quantityKg)} kg đạt</span>
                            {(l.damagedKg ?? 0) > 0 && (
                              <span className="block font-sans text-[11px] font-semibold text-rose-700">
                                Lỗi: {quantity(l.damagedKg ?? 0)} kg
                                {l.defectReason ? ` (${l.defectReason})` : ""}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-[#E4DFD5] bg-[#FBF9F5] font-medium">
                  <tr>
                    <td
                      colSpan={confirmation.type === "TRANSFER" ? 3 : 2}
                      className="px-3 py-2 text-[#576B60]"
                    >
                      Tổng cộng ({confirmation.lines.length} dòng)
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-[#166534]">
                      {quantity(
                        confirmation.lines.reduce(
                          (sum, l) => sum + (l.quantityKg ?? 0),
                          0
                        )
                      )}{" "}
                      kg
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E4DFD5] pt-3">
              {invalidConfirmationReservation && (
                <Button
                  size="sm"
                  variant="danger"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await run(
                        () => service.cancel(id, confirmation.id),
                        "Đã hủy phiếu nháp hết hiệu lực.",
                        `cancel-${confirmation.id}`
                      )
                    )
                      setConfirmation(null);
                  }}
                >
                  Hủy phiếu nháp
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={actionLoadingId === `confirm-${confirmation.id}`}
                onClick={() => setConfirmation(null)}
              >
                Đóng
              </Button>
              <Button
                size="sm"
                className="h-8 text-xs"
                disabled={actionLoadingId === `confirm-${confirmation.id}` || reservationConfirmationPending}
                onClick={async () => {
                  const targetDoc = confirmation;
                  let confirmedResult: WarehouseDocument | null = null;
                  if (
                    await run(
                      async () => {
                        confirmedResult = await service.confirm(id, targetDoc.id);
                        return confirmedResult;
                      },
                      "Đã xác nhận phiếu.",
                      `confirm-${targetDoc.id}`
                    )
                  ) {
                    setConfirmation(null);
                    if (targetDoc.type === "INBOUND" && confirmedResult) {
                      setInboundCompletedDoc(confirmedResult);
                    }
                  }
                }}
              >
                {actionLoadingId === `confirm-${confirmation.id}`
                  ? "Đang xác nhận..."
                  : "Xác nhận phiếu"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {detail && (
        <Modal
          title={"Chi tiết phiếu " + detail.id.slice(0, 8)}
          onClose={() => setDetail(null)}
        >
          <div className="max-h-[65vh] space-y-3 overflow-auto pr-0.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#16261E]">
              <span>{labels[detail.type]}</span>
              <Status value={detail.status} />
            </div>
            {detail.type === "TRANSFER" && detail.targetWarehouseId && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
                Kho đích:{" "}
                <strong>
                  {warehouseById.get(detail.targetWarehouseId)?.name ??
                    warehouseNamesById.get(detail.targetWarehouseId) ??
                    detail.targetWarehouseId.slice(0, 8)}
                </strong>
                {detail.targetWarehouseId === detail.warehouseId && " (Đổi kệ nội bộ)"}
              </p>
            )}
            {detail.note && (
              <p className="rounded-xl border border-[#E4DFD5] bg-white px-3 py-2 text-xs text-[#576B60]">
                {detail.note}
              </p>
            )}
            <div className="space-y-2">
              {detail.lines.map((l, i) => (
                <div key={i} className="space-y-1 rounded-xl border border-[#E4DFD5] bg-white p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[#16261E]">
                      {labelByLotId.get(l.lotId)?.productName ??
                        labelByLotId.get(l.lotId)?.productId ??
                        inboundLotById.get(l.lotId)?.productName ??
                        inboundLotById.get(l.lotId)?.productId ??
                        "Lô nông sản"}
                    </p>
                    <span className="font-mono font-bold text-[#166534]">
                      {quantity(l.quantityKg)} kg
                    </span>
                  </div>
                  <p className="text-[#576B60]">
                    Mã lô:{" "}
                    <span className="font-mono font-medium text-[#16261E]">
                      {labelByLotId.get(l.lotId)?.lotCode ??
                        inboundLotById.get(l.lotId)?.lotCode ??
                        l.lotId}
                    </span>
                  </p>
                  <p className="text-[#576B60]">
                    Vị trí: <span className="text-[#16261E]">{locationLabel(l.locationId)}</span>
                    {l.targetLocationId ? (
                      <> → <strong className="text-[#16261E]">{locationLabel(l.targetLocationId)}</strong></>
                    ) : detail.type === "TRANSFER" &&
                      detail.targetWarehouseId &&
                      detail.targetWarehouseId !== detail.warehouseId ? (
                      <> → <span className="italic text-[#576B60]">Chọn kệ khi tiếp nhận</span></>
                    ) : null}
                  </p>
                  {((l.damagedKg ?? 0) > 0 ||
                    (l.receivedKg != null && detail.type === "TRANSFER") ||
                    l.expectedKg != null) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[#576B60]">
                      {(l.damagedKg ?? 0) > 0 && (
                        <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-800">
                          Lỗi: {quantity(l.damagedKg ?? 0)} kg
                          {l.defectReason ? ` · ${l.defectReason}` : ""}
                        </span>
                      )}
                      {l.receivedKg != null && detail.type === "TRANSFER" && (
                        <span>Đã nhận: {quantity(l.receivedKg)} kg</span>
                      )}
                      {l.expectedKg != null && (
                        <span>Tồn kiểm kê: {quantity(l.expectedKg)} kg</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#576B60]">
              Lập: {detail.createdBy} · Xác nhận: {detail.confirmedBy ?? "—"}
            </p>
            {detail.receivedBy && (
              <p className="text-[11px] text-[#166534]">
                Tiếp nhận: {detail.receivedBy} · {time(detail.receivedAt)}
                {detail.receivingNote ? ` — ${detail.receivingNote}` : ""}
              </p>
            )}
            {detail.handoverReference && (
              <p className="text-[11px] text-[#16261E]">
                Bàn giao: <strong>{detail.handoverReference}</strong> · {detail.handoverBy} ·{" "}
                {time(detail.handedOverAt)}
                {detail.shipmentCode && <> · {detail.shipmentCode}</>}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4DFD5] pt-3">
              {detail.type === "INBOUND" &&
              detail.status === "CONFIRMED" &&
              detail.lines.length > 0 &&
              warehouse?.active ? (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    onClick={() => {
                      const firstLine = detail.lines[0];
                      setDetail(null);
                      setPreselectedLine({
                        lotId: firstLine.lotId,
                        locationId: firstLine.locationId,
                      });
                      setPreselectedTargetWarehouseId(id);
                      setDocumentType("TRANSFER");
                    }}
                  >
                    Đổi kệ (Chuyển kho)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    onClick={() => {
                      const firstLine = detail.lines[0];
                      setDetail(null);
                      setPreselectedLine({
                        lotId: firstLine.lotId,
                        locationId: firstLine.locationId,
                      });
                      setPreselectedTargetWarehouseId("");
                      setDocumentType("ADJUSTMENT");
                    }}
                  >
                    Điều chỉnh số lượng
                  </Button>
                </div>
              ) : (
                <span />
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                onClick={() => {
                  const targetDoc = detail;
                  setDetail(null);
                  setPrintingDoc(targetDoc);
                }}
              >
                <Printer size={13} />
                In phiếu
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {rejectOrderTarget && (
        <Modal
          title={`Từ chối & Hủy đơn ${rejectOrderTarget.orderLabel}`}
          onClose={() => {
            if (!busy) setRejectOrderTarget(null);
          }}
        >
          <form
            className="space-y-4 text-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!rejectOrderReason.trim()) return;
              const ok = await run(
                () =>
                  service.rejectOrder(
                    id,
                    rejectOrderTarget.reservationId,
                    rejectOrderReason.trim()
                  ),
                `Đã hủy đơn ${rejectOrderTarget.orderLabel} và thông báo cho khách hàng.`
              );
              if (ok) {
                setRejectOrderTarget(null);
                setRejectOrderReason("");
              }
            }}
          >
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              Đơn <strong>{rejectOrderTarget.orderLabel}</strong> sẽ chuyển Đã hủy, giải phóng giữ hàng FEFO và gửi thông báo hoàn tiền/lý do tới khách hàng.
            </p>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-[#16261E]">
                Lý do từ chối gửi khách hàng *
              </span>
              <Input
                required
                maxLength={300}
                value={rejectOrderReason}
                onChange={(e) => setRejectOrderReason(e.target.value)}
                placeholder="VD: Lô hàng bị cách ly KCS, không đủ hàng đạt chuẩn..."
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-[#E4DFD5] pt-3">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={busy}
                onClick={() => setRejectOrderTarget(null)}
              >
                Đóng
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={busy || !rejectOrderReason.trim()}
                className="h-8 bg-rose-600 text-xs text-white hover:bg-rose-700"
              >
                Xác nhận hủy đơn
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {inboundCompletedDoc && (
        <Modal
          size="wide"
          title={
            inboundCompletedDoc.status === "CONFIRMED"
              ? "Đã xác nhận nhập kho"
              : "Đã lưu phiếu nhập nháp"
          }
          onClose={() => setInboundCompletedDoc(null)}
        >
          <div className="space-y-4 text-sm">
            {inboundCompletedDoc.status === "CONFIRMED" ? (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 text-xs font-medium text-emerald-950">
                Đã cộng tồn kho, cập nhật sơ đồ kệ &amp; truy xuất QR
                {inboundCompletedDoc.lines.some((l) => (l.damagedKg ?? 0) > 0)
                  ? " và gửi báo cáo hàng lỗi về Nông trại."
                  : "."}
              </p>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
                Phiếu đang ở trạng thái Nháp — tồn kho chưa thay đổi.
              </p>
            )}

            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E4DFD5] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E4DFD5] bg-[#F4F1EA] text-[11px] uppercase tracking-wide text-[#576B60]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Lô / Nông sản</th>
                    <th className="px-3 py-2 font-semibold">Vị trí kệ</th>
                    <th className="px-3 py-2 text-right font-semibold">Thực nhận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {inboundCompletedDoc.lines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <p className="font-semibold text-[#16261E]">
                          {labelByLotId.get(l.lotId)?.productName ??
                            labelByLotId.get(l.lotId)?.productId ??
                            inboundLotById.get(l.lotId)?.productName ??
                            inboundLotById.get(l.lotId)?.productId ??
                            "Lô nông sản"}
                        </p>
                        <p className="font-mono text-[11px] text-[#576B60]">
                          {labelByLotId.get(l.lotId)?.lotCode ??
                            inboundLotById.get(l.lotId)?.lotCode ??
                            l.lotId.slice(0, 8)}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-[#576B60]">
                        {locationLabel(l.locationId)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#166534]">
                        {quantity(l.quantityKg)} kg
                        {(l.damagedKg ?? 0) > 0 && (
                          <span className="block font-sans text-[11px] text-rose-700">
                            Lỗi: {quantity(l.damagedKg ?? 0)} kg
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {inboundCompletedDoc.status === "CONFIRMED" &&
              inboundCompletedDoc.lines.length > 0 &&
              warehouse?.active && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD5] bg-white px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-[#576B60]">
                    Cần điều chỉnh sau nhập?
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 text-xs"
                      onClick={() => {
                        const firstLine = inboundCompletedDoc.lines[0];
                        setInboundCompletedDoc(null);
                        setPreselectedLine({
                          lotId: firstLine.lotId,
                          locationId: firstLine.locationId,
                        });
                        setPreselectedTargetWarehouseId(id);
                        setDocumentType("TRANSFER");
                      }}
                    >
                      Chuyển sang kệ khác
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 text-xs"
                      onClick={() => {
                        const firstLine = inboundCompletedDoc.lines[0];
                        setInboundCompletedDoc(null);
                        setPreselectedLine({
                          lotId: firstLine.lotId,
                          locationId: firstLine.locationId,
                        });
                        setPreselectedTargetWarehouseId("");
                        setDocumentType("ADJUSTMENT");
                      }}
                    >
                      Điều chỉnh số lượng
                    </Button>
                  </div>
                </div>
              )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4DFD5] pt-3">
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs"
                  onClick={() => {
                    const targetDoc = inboundCompletedDoc;
                    setInboundCompletedDoc(null);
                    setPrintingDoc(targetDoc);
                  }}
                >
                  <Printer size={13} />
                  In phiếu nhập
                </Button>
                {inboundCompletedDoc.status === "CONFIRMED" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs"
                      onClick={() => {
                        setInboundCompletedDoc(null);
                        setSpaceView("heatmap");
                        setTab("Sơ đồ & Vị trí");
                      }}
                    >
                      Xem Sơ đồ kho
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs"
                      onClick={() => {
                        setInboundCompletedDoc(null);
                        setTab("Tồn kho & Kiểm định");
                      }}
                    >
                      Kiểm định KCS
                    </Button>
                  </>
                )}
                {inboundCompletedDoc.status === "DRAFT" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs"
                      onClick={() => {
                        const targetDoc = inboundCompletedDoc;
                        setInboundCompletedDoc(null);
                        setPreselectedLine(null);
                        setPreselectedTargetWarehouseId("");
                        setEditingDocument(targetDoc);
                        setDocumentType(targetDoc.type);
                      }}
                    >
                      Sửa phiếu nháp
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => {
                        const targetDoc = inboundCompletedDoc;
                        setInboundCompletedDoc(null);
                        setConfirmation(targetDoc);
                      }}
                    >
                      Xác nhận ngay
                    </Button>
                  </>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setInboundCompletedDoc(null)}
              >
                Xong
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {printingDoc && (
        <WarehouseVoucherPrintModal
          document={printingDoc}
          warehouse={warehouse}
          targetWarehouse={
            printingDoc.targetWarehouseId
              ? warehouseById.get(printingDoc.targetWarehouseId)
              : undefined
          }
          locationLabel={locationLabel}
          getLotMeta={(lotId) =>
            labelByLotId.get(lotId) ?? inboundLotById.get(lotId)
          }
          onClose={() => setPrintingDoc(null)}
        />
      )}
      {reconcileResult && (
        <Modal
          title="Kết quả đối soát cuối ngày"
          onClose={() => setReconcileResult(null)}
        >
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[#E4DFD5] bg-white p-3">
                <p className="text-[11px] text-[#576B60]">Tổng sổ cái</p>
                <p className="mt-1 font-mono text-base font-bold text-[#16261E]">
                  {quantity(reconcileResult.ledgerKg)} kg
                </p>
              </div>
              <div className="rounded-xl border border-[#E4DFD5] bg-white p-3">
                <p className="text-[11px] text-[#576B60]">Tổng tồn kho</p>
                <p className="mt-1 font-mono text-base font-bold text-[#16261E]">
                  {quantity(reconcileResult.balanceKg)} kg
                </p>
              </div>
              <div
                className={
                  "rounded-xl border p-3 " +
                  (reconcileResult.diffKg === 0
                    ? "border-emerald-200 bg-emerald-50 text-[#166534]"
                    : "border-rose-200 bg-rose-50 text-rose-900")
                }
              >
                <p className="text-[11px] opacity-80">Chênh lệch</p>
                <p className="mt-1 font-mono text-base font-bold">
                  {quantity(reconcileResult.diffKg)} kg
                </p>
              </div>
            </div>
            <ul className="space-y-1.5 rounded-xl border border-[#E4DFD5] bg-white p-3 text-xs text-[#576B60]">
              <li className="flex justify-between">
                <span>Phiếu nháp treo quá hạn</span>
                <strong className="font-mono text-[#16261E]">{reconcileResult.staleDrafts}</strong>
              </li>
              <li className="flex justify-between">
                <span>Giữ hàng treo lâu</span>
                <strong className="font-mono text-[#16261E]">{reconcileResult.staleReservations}</strong>
              </li>
              <li className="flex justify-between">
                <span>Giữ hàng hết hạn đã giải phóng</span>
                <strong className="font-mono text-[#16261E]">{reconcileResult.expiredReservations}</strong>
              </li>
            </ul>
            <div className="flex justify-end border-t border-[#E4DFD5] pt-3">
              <Button size="sm" className="h-8 text-xs" onClick={() => setReconcileResult(null)}>
                Đóng
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {pendingConfirm && (
        <Modal
          title={pendingConfirm.title}
          onClose={() => !busy && setPendingConfirm(null)}
        >
          <div className="space-y-4 text-sm text-[#576B60]">
            <p>{pendingConfirm.description}</p>
            <div className="flex justify-end gap-2 border-t border-[#E4DFD5] pt-3">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 text-xs"
                disabled={busy}
                onClick={() => setPendingConfirm(null)}
              >
                Quay lại
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                className="h-8 text-xs"
                disabled={busy}
                onClick={async () => {
                  await pendingConfirm.onConfirm();
                  setPendingConfirm(null);
                }}
              >
                {pendingConfirm.confirmLabel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {history && (
        <Modal title="Lịch sử xử lý cảnh báo" onClose={() => setHistory(null)}>
          <div className="max-h-[60vh] space-y-2.5 overflow-auto pr-0.5">
            {history.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#576B60]">Chưa có lịch sử xử lý.</p>
            ) : (
              history.map((a) => (
                <div key={a.id} className="rounded-xl border border-[#E4DFD5] bg-white p-3 text-xs">
                  <Status value={a.status} />
                  <p className="mt-1.5 text-[#16261E]">{a.note}</p>
                  <p className="mt-1 text-[11px] text-[#576B60]">
                    {a.actor} · {time(a.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
