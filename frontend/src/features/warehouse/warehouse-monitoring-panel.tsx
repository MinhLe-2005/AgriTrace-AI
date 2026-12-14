"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bell, Plus, RefreshCw, Settings2 } from "lucide-react";
import { warehouseMonitoringService as service } from "@/services/warehouse-monitoring.service";
import { warehouseService } from "@/services/warehouse.service";
import { getApiErrorMessage } from "@/lib/api";
import { toast } from "@/stores/toast-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { WarehouseErrorNotice as ErrorNotice } from "./warehouse-utils";
import type { StorageLocation, WarehouseZone } from "@/types/warehouse";
import type {
  MonitoringRule,
  MonitoringRuleInput,
  MonitoringRuleKind,
  SensorDevice,
  SensorSecret,
  SensorReading,
} from "@/types/warehouse-monitoring";
import type { WarehouseLiveStatus } from "./use-warehouse-live";

const kinds: Record<MonitoringRuleKind, string> = {
  TEMPERATURE_HIGH: "Nhiệt độ cao hơn ngưỡng",
  TEMPERATURE_LOW: "Nhiệt độ thấp hơn ngưỡng",
  HUMIDITY_HIGH: "Độ ẩm cao hơn ngưỡng",
  HUMIDITY_LOW: "Độ ẩm thấp hơn ngưỡng",
  NEAR_EXPIRY_HIGH_STOCK: "Gần hết hạn và tồn lớn",
  SHELF_LIFE_LOW_HIGH_STOCK: "Phần trăm hạn dùng thấp và tồn lớn",
};

const SEVERITY_META: Record<string, { label: string; cls: string }> = {
  CRITICAL: {
    label: "Khẩn cấp",
    cls: "border-rose-200 bg-rose-50 text-rose-800",
  },
  HIGH: {
    label: "Cao",
    cls: "border-orange-200 bg-orange-50 text-orange-800",
  },
  MEDIUM: {
    label: "Trung bình",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
  },
};

const DELIVERY_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: "Chờ gửi",
    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]",
  },
  RETRY: {
    label: "Chờ thử lại",
    cls: "border-amber-200 bg-amber-50 text-amber-900",
  },
  SENT: {
    label: "Đã gửi",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  FAILED: {
    label: "Thất bại",
    cls: "border-rose-200 bg-rose-50 text-rose-800",
  },
  CANCELLED: {
    label: "Đã hủy",
    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]",
  },
};

const formatTime = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "—";
const value = (data: FormData, key: string) =>
  String(data.get(key) ?? "").trim();
const number = (data: FormData, key: string) => Number(data.get(key));

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-xs font-semibold text-[#45564D]">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function WarehouseLiveBadge({
  status,
}: {
  status: WarehouseLiveStatus;
}) {
  const text = {
    connecting: "Đang kết nối…",
    connected: "Trực tiếp",
    reconnecting: "Đang kết nối lại",
    offline: "Ngoại tuyến",
  }[status];
  const connected = status === "connected";
  return (
    <span
      role="status"
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
        (connected
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
      }
    >
      <span
        aria-hidden="true"
        className={
          "h-1.5 w-1.5 rounded-full " +
          (connected ? "bg-[#166534]" : "bg-[#8B978E]")
        }
      />
      {text}
    </span>
  );
}

function SingleSvgChart({
  points,
  values,
  unit,
  color,
  start,
  end,
  maxGap,
  label,
}: {
  points: SensorReading[];
  values: number[];
  unit: string;
  color: string;
  start: number;
  end: number;
  maxGap: number;
  label: string;
}) {
  const minimum = Math.min(...values) - (unit === "%" ? 2 : 1);
  const maximum = Math.max(...values) + (unit === "%" ? 2 : 1);
  const range = Math.max(0.01, maximum - minimum);
  const segments: string[][] = [];
  points.forEach((point, index) => {
    if (
      index === 0 ||
      Date.parse(point.recordedAt) - Date.parse(points[index - 1].recordedAt) >
        maxGap * 1000
    )
      segments.push([]);
    segments[segments.length - 1].push(
      `${20 + ((Date.parse(point.recordedAt) - start) / Math.max(1, end - start)) * 680},${
        150 - ((values[index] - minimum) / range) * 120
      }`
    );
  });

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span style={{ color }}>{label}</span>
        <span className="font-normal tabular-nums text-[#576B60]">
          Min: {Math.min(...values).toFixed(1)} {unit} · Max:{" "}
          {Math.max(...values).toFixed(1)} {unit}
        </span>
      </div>
      <svg
        viewBox="0 0 720 180"
        role="img"
        aria-label={label}
        className="w-full"
      >
        <line x1="20" y1="150" x2="700" y2="150" stroke="#E4DFD5" />
        {segments.map((segment, index) => (
          <polyline
            key={index}
            points={segment.join(" ")}
            fill="none"
            stroke={color}
            strokeWidth="2"
          />
        ))}
        <text x="20" y="18" fontSize="12" fill="#45564D">
          {maximum.toFixed(1)} {unit}
        </text>
        <text x="20" y="140" fontSize="11" fill="#8B978E">
          {minimum.toFixed(1)} {unit}
        </text>
        <text x="20" y="170" fontSize="11" fill="#576B60">
          {formatTime(points[0].recordedAt)}
        </text>
        <text x="700" y="170" textAnchor="end" fontSize="11" fill="#576B60">
          {formatTime(points[points.length - 1].recordedAt)}
        </text>
      </svg>
    </div>
  );
}

function ReadingChart({
  rows,
  maxGap,
}: {
  rows: SensorReading[];
  maxGap: number;
}) {
  const [metric, setMetric] = useState<"both" | "temperature" | "humidity">(
    "both"
  );
  const points = [...rows].reverse();
  if (points.length < 2)
    return (
      <div className="rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] px-4 py-6 text-center text-xs text-[#576B60]">
        Cần ít nhất 2 bản đo để hiển thị biểu đồ.
      </div>
    );
  const temperatures = points.map((p) => p.temperature);
  const humidities = points.map((p) => p.humidity);
  const start = Date.parse(points[0].recordedAt);
  const end = Date.parse(points[points.length - 1].recordedAt);

  return (
    <div className="space-y-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-2.5">
        <div className="flex items-center gap-2">
          <h4 className="text-sm font-semibold text-[#16261E]">
            Biểu đồ nhiệt độ & độ ẩm
          </h4>
          <span className="text-[11px] text-[#576B60]">
            Ngắt khi mất tín hiệu &gt; {maxGap}s
          </span>
        </div>
        <div className="flex gap-1 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMetric("both")}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              metric === "both"
                ? "bg-white font-semibold text-[#16261E] shadow-2xs"
                : "text-[#576B60] hover:text-[#16261E]"
            }`}
          >
            Cả hai
          </button>
          <button
            type="button"
            onClick={() => setMetric("temperature")}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              metric === "temperature"
                ? "bg-white font-semibold text-[#166534] shadow-2xs"
                : "text-[#576B60] hover:text-[#16261E]"
            }`}
          >
            Nhiệt độ (°C)
          </button>
          <button
            type="button"
            onClick={() => setMetric("humidity")}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              metric === "humidity"
                ? "bg-white font-semibold text-sky-700 shadow-2xs"
                : "text-[#576B60] hover:text-[#16261E]"
            }`}
          >
            Độ ẩm (%)
          </button>
        </div>
      </div>

      {(metric === "both" || metric === "temperature") && (
        <SingleSvgChart
          points={points}
          values={temperatures}
          unit="°C"
          color="#166534"
          start={start}
          end={end}
          maxGap={maxGap}
          label="Nhiệt độ (°C)"
        />
      )}

      {(metric === "both" || metric === "humidity") && (
        <SingleSvgChart
          points={points}
          values={humidities}
          unit="%"
          color="#0284c7"
          start={start}
          end={end}
          maxGap={maxGap}
          label="Độ ẩm (%)"
        />
      )}
    </div>
  );
}

function decodeScope(raw: string): {
  zoneId: string | null;
  locationId: string | null;
} {
  if (raw.startsWith("zone:")) {
    return { zoneId: raw.slice(5) || null, locationId: null };
  }
  if (raw.startsWith("loc:")) {
    return { zoneId: null, locationId: raw.slice(4) || null };
  }
  return { zoneId: null, locationId: null };
}

function encodeScope(
  zoneId?: string | null,
  locationId?: string | null
): string {
  if (locationId) return "loc:" + locationId;
  if (zoneId) return "zone:" + zoneId;
  return "";
}

function RuleForm({
  initial,
  zones,
  locations,
  busy,
  save,
}: {
  initial?: MonitoringRule;
  zones: WarehouseZone[];
  locations: StorageLocation[];
  busy: boolean;
  save: (input: MonitoringRuleInput, id?: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<MonitoringRuleKind>(
    initial?.kind ?? "TEMPERATURE_HIGH"
  );
  const percent = kind === "SHELF_LIFE_LOW_HIGH_STOCK";
  const stock = kind === "NEAR_EXPIRY_HIGH_STOCK" || percent;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const scope = decodeScope(value(data, "scope"));
    await save(
      {
        name: value(data, "name"),
        kind,
        zoneId: scope.zoneId,
        locationId: scope.locationId,
        threshold: number(data, "threshold"),
        durationMinutes: stock ? 0 : number(data, "duration"),
        recoveryMinutes: stock ? 0 : number(data, "recovery"),
        minQuantityKg: stock ? number(data, "quantity") : null,
        severity: value(data, "severity"),
        enabled: data.has("enabled"),
      },
      initial?.id
    );
  }
  return (
    <form
      onSubmit={submit}
      className="max-h-[70vh] space-y-3 overflow-auto pr-1"
    >
      <Field label="Tên quy tắc">
        <Input
          name="name"
          required
          maxLength={100}
          defaultValue={initial?.name}
        />
      </Field>
      <Field label="Điều kiện">
        <Select
          value={kind}
          onChange={(e) => setKind(e.target.value as MonitoringRuleKind)}
        >
          {Object.entries(kinds).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Phạm vi áp dụng">
        <Select
          name="scope"
          defaultValue={encodeScope(initial?.zoneId, initial?.locationId)}
        >
          <option value="">Toàn kho</option>
          {zones.length > 0 && (
            <optgroup label="Theo khu vực">
              {zones.map((z) => (
                <option key={z.id} value={"zone:" + z.id}>
                  Khu {z.code} · {z.name} ({z.tempMinC}–{z.tempMaxC}°C)
                </option>
              ))}
            </optgroup>
          )}
          {locations.length > 0 && (
            <optgroup label="Theo kệ">
              {locations.map((l) => (
                <option key={l.id} value={"loc:" + l.id}>
                  Kệ {l.code} · {l.name}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      </Field>
      <Field
        label={
          percent
            ? "Hạn dùng còn dưới (%)"
            : stock
              ? "Hạn dùng còn tối đa (ngày)"
              : kind.startsWith("TEMPERATURE")
                ? "Ngưỡng nhiệt độ (°C)"
                : "Ngưỡng độ ẩm (%)"
        }
      >
        <Input
          key={kind}
          name="threshold"
          type="number"
          required
          step={stock && !percent ? 1 : 0.1}
          min={stock ? 0 : kind.startsWith("HUMIDITY") ? 0 : -100}
          max={stock && !percent ? 365 : 100}
          defaultValue={
            initial?.kind === kind
              ? initial.threshold
              : stock && !percent
                ? 3
                : 10
          }
        />
      </Field>
      {stock ? (
        <>
          <Field label="Tồn tối thiểu của lô (kg)">
            <Input
              name="quantity"
              required
              type="number"
              min="0"
              step="0.001"
              defaultValue={initial?.minQuantityKg ?? 500}
            />
          </Field>
          {percent && (
            <p className="text-xs text-[#576B60]">
              Lô thiếu ngày thu hoạch hợp lệ sẽ tạo cảnh báo thiếu dữ liệu.
            </p>
          )}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Duy trì vượt ngưỡng (phút)">
            <Input
              name="duration"
              required
              type="number"
              min={0}
              max={1440}
              step={1}
              defaultValue={initial?.durationMinutes ?? 120}
            />
          </Field>
          <Field label="Ổn định để đóng (phút)">
            <Input
              name="recovery"
              required
              type="number"
              min={0}
              max={1440}
              step={1}
              defaultValue={initial?.recoveryMinutes ?? 5}
            />
          </Field>
        </div>
      )}
      <Field label="Mức độ">
        <Select name="severity" defaultValue={initial?.severity ?? "HIGH"}>
          <option value="MEDIUM">Trung bình</option>
          <option value="HIGH">Cao</option>
          <option value="CRITICAL">Khẩn cấp</option>
        </Select>
      </Field>
      <label className="flex items-center gap-2 text-sm font-medium text-[#16261E]">
        <input
          name="enabled"
          type="checkbox"
          className="accent-[#166534]"
          defaultChecked={initial?.enabled ?? true}
        />
        Bật quy tắc
      </label>
      <div className="flex justify-end pt-1">
        <Button type="submit" disabled={busy}>
          Lưu quy tắc
        </Button>
      </div>
    </form>
  );
}

export function WarehouseMonitoringPanel({
  warehouseId,
  zones = [],
  locations,
  liveStatus,
  canOperate = true,
}: {
  warehouseId: string;
  zones?: WarehouseZone[];
  locations: StorageLocation[];
  liveStatus: WarehouseLiveStatus;
  canOperate?: boolean;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false),
    [modal, setModal] = useState<"device" | "rule" | "settings" | null>(null);
  const [editingRule, setEditingRule] = useState<MonitoringRule | undefined>();
  const [historyRule, setHistoryRule] = useState<MonitoringRule | null>(null);
  const [revisionPage, setRevisionPage] = useState(0);
  const [secret, setSecret] = useState<SensorSecret | null>(null),
    [sample, setSample] = useState<SensorDevice | null>(null),
    [disable, setDisable] = useState<SensorDevice | null>(null);
  const [selectedDevice, setSelectedDevice] = useState(""),
    [hours, setHours] = useState(2),
    [deliveryPage, setDeliveryPage] = useState(0);
  const prefix = ["warehouse", warehouseId, "monitoring"];
  const settings = useQuery({
    queryKey: [...prefix, "settings"],
    queryFn: () => service.settings(warehouseId),
    retry: false,
  });
  const devices = useQuery({
    queryKey: [...prefix, "devices"],
    queryFn: () => service.devices(warehouseId),
    retry: false,
    refetchInterval: 30000,
  });
  const rules = useQuery({
    queryKey: [...prefix, "rules"],
    queryFn: () => service.rules(warehouseId),
    retry: false,
  });
  const latest = useQuery({
    queryKey: [...prefix, "latest"],
    queryFn: () => service.latest(warehouseId),
    retry: false,
    refetchInterval: 30000,
  });
  const revisions = useQuery({
    queryKey: [...prefix, "revisions", historyRule?.id, revisionPage],
    queryFn: () =>
      service.ruleHistory(warehouseId, historyRule!.id, revisionPage),
    enabled: !!historyRule,
    retry: false,
  });
  const alerts = useQuery({
    queryKey: ["warehouse", warehouseId, "alerts"],
    queryFn: () => warehouseService.alerts(warehouseId),
    retry: false,
    refetchInterval: 30000,
  });
  const deliveries = useQuery({
    queryKey: [...prefix, "deliveries", deliveryPage],
    queryFn: () => service.deliveries(warehouseId, deliveryPage),
    retry: false,
    refetchInterval: 30000,
  });
  useEffect(() => {
    if (!selectedDevice && devices.data?.length)
      setSelectedDevice(devices.data[0].id);
  }, [selectedDevice, devices.data]);
  const history = useQuery({
    queryKey: [...prefix, "history", selectedDevice, hours],
    queryFn: () => {
      const end = new Date();
      return service.readings(
        warehouseId,
        selectedDevice,
        new Date(end.getTime() - hours * 3600000).toISOString(),
        end.toISOString()
      );
    },
    enabled: !!selectedDevice,
    retry: false,
    refetchInterval: 30000,
  });
  const scopeName = (
    locationId: string | null | undefined,
    zoneId?: string | null
  ) => {
    if (locationId) {
      const loc = locations.find((l) => l.id === locationId);
      return loc ? `Kệ ${loc.code} · ${loc.name}` : locationId.slice(0, 8);
    }
    if (zoneId) {
      const zone = zones.find((z) => z.id === zoneId);
      return zone
        ? `Khu ${zone.code} · ${zone.name}`
        : `Khu ${zoneId.slice(0, 8)}`;
    }
    return "Toàn kho";
  };
  async function run(
    action: () => Promise<unknown>,
    message = "Đã lưu thay đổi."
  ) {
    if (busy) return false;
    setBusy(true);
    try {
      await action();
      await client.invalidateQueries({ queryKey: ["warehouse", warehouseId] });
      toast.success(message);
      return true;
    } catch (error) {
      toast.error(getApiErrorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const activeDevices = devices.data?.filter((d) => d.active) ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#16261E]">
            <Activity size={17} className="text-[#166534]" aria-hidden="true" />
            Giám sát môi trường
          </h2>
          <WarehouseLiveBadge status={liveStatus} />
        </div>
        {canOperate ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                run(
                  () => service.evaluate(warehouseId),
                  "Đã đánh giá quy tắc giám sát."
                )
              }
            >
              <RefreshCw size={13} aria-hidden="true" />
              Đánh giá ngay
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setModal("device")}
            >
              <Plus size={13} aria-hidden="true" />
              Cảm biến
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditingRule(undefined);
                setModal("rule");
              }}
            >
              <Plus size={13} aria-hidden="true" />
              Quy tắc
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!settings.data}
              onClick={() => setModal("settings")}
            >
              <Settings2 size={13} aria-hidden="true" />
              Tín hiệu & thông báo
            </Button>
          </div>
        ) : (
          <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#576B60]">
            Chế độ chỉ xem
          </span>
        )}
      </div>

      <ErrorNotice error={settings.error} />
      <ErrorNotice error={devices.error} />
      <ErrorNotice error={latest.error} />
      <ErrorNotice error={alerts.error} />

      {devices.isPending && (
        <p role="status" className="text-sm text-[#576B60]">
          Đang tải cảm biến…
        </p>
      )}
      {!devices.isPending && !devices.error && !activeDevices.length && (
        <div className="rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] p-5 text-center text-sm text-[#576B60]">
          Chưa có cảm biến nào được đăng ký.
        </div>
      )}

      {activeDevices.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {activeDevices.map((device) => {
            const reading = latest.data?.find((r) => r.deviceId === device.id);
            const incident = alerts.data?.some(
              (a) => a.deviceId === device.id && a.status !== "RESOLVED"
            );
            const warning =
              reading?.fresh &&
              rules.data?.some(
                (r) =>
                  r.enabled &&
                  (r.locationId === null ||
                    r.locationId === device.locationId) &&
                  (r.kind === "TEMPERATURE_HIGH"
                    ? reading.temperature > r.threshold
                    : r.kind === "TEMPERATURE_LOW"
                      ? reading.temperature < r.threshold
                      : r.kind === "HUMIDITY_HIGH"
                        ? reading.humidity > r.threshold
                        : r.kind === "HUMIDITY_LOW"
                          ? reading.humidity < r.threshold
                          : false)
              );

            const statusBadge = incident
              ? {
                  label: "Cảnh báo",
                  cls: "border-rose-200 bg-rose-50 text-rose-800",
                }
              : !reading?.fresh
                ? {
                    label: "Mất tín hiệu",
                    cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]",
                  }
                : warning
                  ? {
                      label: "Vượt ngưỡng",
                      cls: "border-amber-200 bg-amber-50 text-amber-900",
                    }
                  : {
                      label: "Ổn định",
                      cls: "border-emerald-200 bg-emerald-50 text-emerald-900",
                    };

            return (
              <article
                key={device.id}
                className={
                  "flex flex-col justify-between space-y-2.5 rounded-2xl border p-4 shadow-2xs " +
                  (incident
                    ? "border-rose-200 bg-rose-50/45"
                    : !reading?.fresh
                      ? "border-[#E4DFD5] bg-[#FBF9F5]"
                      : warning
                        ? "border-amber-200 bg-amber-50/45"
                        : "border-emerald-200/80 bg-white")
                }
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-[#16261E]">
                        {device.name}
                      </h3>
                      <p className="text-xs font-medium text-[#166534]">
                        {scopeName(device.locationId, device.zoneId)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}
                    >
                      {statusBadge.label}
                    </span>
                  </div>
                  <p
                    className={
                      reading
                        ? "text-2xl font-bold tabular-nums text-[#16261E]"
                        : "text-sm font-medium text-[#576B60]"
                    }
                  >
                    {reading
                      ? `${reading.temperature} °C · ${reading.humidity}%`
                      : "Chưa có số đo"}
                  </p>
                  <p className="text-[11px] text-[#576B60]">
                    Đo: {formatTime(reading?.recordedAt)} · Nhận:{" "}
                    {formatTime(reading?.receivedAt)}
                  </p>
                </div>
                {canOperate && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EFECE4] pt-2.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setSample(device)}
                    >
                      Ghi số đo
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2.5 text-xs text-[#576B60] hover:text-rose-700"
                      onClick={() => setDisable(device)}
                    >
                      Ngừng
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#16261E]">Quy tắc giám sát</h3>
          {rules.data && (
            <span className="rounded-full border border-[#E4DFD5] bg-[#FBF9F5] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#576B60]">
              {rules.data.length} quy tắc
            </span>
          )}
        </div>
        <ErrorNotice error={rules.error} />
        {!rules.data?.length && !rules.isPending && (
          <div className="rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] p-4 text-center text-xs text-[#576B60]">
            Chưa có quy tắc tùy chỉnh.
          </div>
        )}
        <div className="space-y-2.5">
          {rules.data?.map((rule) => {
            const sev = SEVERITY_META[rule.severity];
            return (
              <article
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-[#16261E]">
                      {rule.name}
                    </h4>
                    <span
                      className={
                        "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                        (rule.enabled
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                          : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
                      }
                    >
                      {rule.enabled ? "Đang bật" : "Đã tắt"}
                    </span>
                    {sev && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${sev.cls}`}
                      >
                        {sev.label}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#16261E]">
                    {kinds[rule.kind]} ·{" "}
                    <strong className="font-semibold tabular-nums">
                      {rule.threshold}
                      {rule.kind === "NEAR_EXPIRY_HIGH_STOCK"
                        ? ` ngày & tồn > ${rule.minQuantityKg} kg`
                        : rule.kind === "SHELF_LIFE_LOW_HIGH_STOCK"
                          ? `% hạn dùng & tồn > ${rule.minQuantityKg} kg`
                          : rule.kind.startsWith("TEMPERATURE")
                            ? " °C"
                            : " %"}
                    </strong>{" "}
                    ·{" "}
                    <span className="font-medium text-[#166534]">
                      {scopeName(rule.locationId, rule.zoneId)}
                    </span>
                  </p>
                  <p className="text-[11px] text-[#576B60]">
                    {rule.kind !== "NEAR_EXPIRY_HIGH_STOCK" &&
                      rule.kind !== "SHELF_LIFE_LOW_HIGH_STOCK" && (
                        <>
                          Duy trì {rule.durationMinutes}p · ổn định{" "}
                          {rule.recoveryMinutes}p ·{" "}
                        </>
                      )}
                    {rule.updatedBy} · {formatTime(rule.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2.5 text-xs text-[#576B60] hover:text-[#16261E]"
                    onClick={() => {
                      setRevisionPage(0);
                      setHistoryRule(rule);
                    }}
                  >
                    Lịch sử
                  </Button>
                  {canOperate && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => {
                        setEditingRule(rule);
                        setModal("rule");
                      }}
                    >
                      Sửa
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD5] bg-white p-3 shadow-2xs">
          <h3 className="text-sm font-bold text-[#16261E]">Lịch sử số đo</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Chọn cảm biến"
              className="h-8 min-w-[180px] text-xs"
              value={selectedDevice}
              onChange={(e) => setSelectedDevice(e.target.value)}
            >
              <option value="">Chọn cảm biến</option>
              {devices.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.active ? "" : " (đã ngừng)"}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Khoảng thời gian"
              className="h-8 w-28 text-xs"
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              <option value={1}>1 giờ</option>
              <option value={2}>2 giờ</option>
              <option value={6}>6 giờ</option>
              <option value={24}>24 giờ</option>
            </Select>
          </div>
        </div>
        <ErrorNotice error={history.error} />
        {history.isFetching && (
          <p role="status" className="text-xs text-[#576B60]">
            Đang tải lịch sử…
          </p>
        )}
        {selectedDevice && (
          <ReadingChart
            rows={history.data ?? []}
            maxGap={settings.data?.maxGapSeconds ?? 120}
          />
        )}
        {history.data && history.data.length > 0 && (
          <div className="rounded-2xl border border-[#E4DFD5] bg-white p-3.5 shadow-2xs">
            <div className="mb-2 text-xs font-semibold text-[#576B60]">
              5 bản đo gần nhất
            </div>
            <div className="divide-y divide-[#EFECE4]">
              {history.data.slice(0, 5).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"
                >
                  <span className="font-mono text-[#576B60]">
                    {formatTime(r.recordedAt)}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#16261E]">
                    {r.temperature} °C · {r.humidity}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#16261E]">
              <Bell size={15} className="text-[#166534]" aria-hidden="true" />
              Thông báo Telegram
            </h3>
            <span
              className={
                "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
                (settings.data?.telegramEnabled
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
              }
            >
              {settings.data?.telegramEnabled ? "Đang bật" : "Đang tắt"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              disabled={deliveryPage === 0}
              onClick={() => setDeliveryPage(deliveryPage - 1)}
            >
              Trước
            </Button>
            <span className="text-xs font-medium tabular-nums text-[#576B60]">
              Trang {deliveryPage + 1}
            </span>
            <Button
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              disabled={deliveries.data?.length !== 100}
              onClick={() => setDeliveryPage(deliveryPage + 1)}
            >
              Sau
            </Button>
          </div>
        </div>
        <ErrorNotice error={deliveries.error} />
        {!deliveries.data?.length && !deliveries.isPending ? (
          <div className="rounded-2xl border border-[#E4DFD5] bg-[#FBF9F5] p-4 text-center text-xs text-[#576B60]">
            Chưa có lượt gửi thông báo.
          </div>
        ) : (
          <div className="space-y-2">
            {deliveries.data?.map((d) => {
              const st = DELIVERY_STATUS_META[d.status] ?? {
                label: d.status,
                cls: "border-[#E4DFD5] bg-[#F4F1EA] text-[#45564D]",
              };
              return (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD5] bg-white px-3.5 py-2.5 text-xs shadow-2xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[#16261E]">
                      #{d.alertId.slice(0, 8)}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}
                    >
                      {st.label}
                    </span>
                    <span className="text-[#576B60]">
                      {d.attempts} lần thử
                      {d.sentAt && ` · ${formatTime(d.sentAt)}`}
                    </span>
                  </div>
                  {["RETRY", "FAILED"].includes(d.status) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2.5 text-xs"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => service.retryDelivery(warehouseId, d.id),
                          "Đã đưa vào hàng chờ gửi lại."
                        )
                      }
                    >
                      Thử lại
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {modal === "device" && (
        <Modal
          title="Đăng ký cảm biến"
          onClose={() => !busy && setModal(null)}
        >
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const scope = decodeScope(value(data, "scope"));
              if (
                await run(
                  async () =>
                    setSecret(
                      await service.createDevice(warehouseId, {
                        name: value(data, "name"),
                        zoneId: scope.zoneId,
                        locationId: scope.locationId,
                      })
                    ),
                  "Đã đăng ký thiết bị."
                )
              )
                setModal(null);
            }}
          >
            <Field label="Tên cảm biến">
              <Input name="name" required maxLength={100} />
            </Field>
            <Field label="Phạm vi đo">
              <Select name="scope" defaultValue="">
                <option value="">Toàn kho</option>
                {zones.filter((z) => z.active).length > 0 && (
                  <optgroup label="Theo khu vực">
                    {zones
                      .filter((z) => z.active)
                      .map((z) => (
                        <option key={z.id} value={"zone:" + z.id}>
                          Khu {z.code} · {z.name} ({z.tempMinC}–{z.tempMaxC}°C)
                        </option>
                      ))}
                  </optgroup>
                )}
                {locations.filter((l) => l.active).length > 0 && (
                  <optgroup label="Theo kệ">
                    {locations
                      .filter((l) => l.active)
                      .map((l) => (
                        <option key={l.id} value={"loc:" + l.id}>
                          Kệ {l.code} · {l.name}
                        </option>
                      ))}
                  </optgroup>
                )}
              </Select>
            </Field>
            <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
              Cảm biến theo khu vực tự động kiểm tra theo dải nhiệt/ẩm chuẩn của
              khu.
            </p>
            <div className="flex justify-end pt-1">
              <Button type="submit" disabled={busy}>
                Đăng ký
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {secret && (
        <Modal title="Khóa thiết bị mới" onClose={() => setSecret(null)}>
          <div className="space-y-3">
            <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
              Khóa chỉ hiển thị một lần. Sao chép và lưu vào thiết bị IoT trước
              khi đóng.
            </p>
            <Field label="ID thiết bị">
              <Input readOnly value={secret.device.id} />
            </Field>
            <Field label="Khóa gửi dữ liệu">
              <Input readOnly value={secret.deviceKey} />
            </Field>
            <div className="flex justify-end pt-1">
              <Button onClick={() => setSecret(null)}>Đã lưu khóa</Button>
            </div>
          </div>
        </Modal>
      )}

      {historyRule && (
        <Modal
          title={"Lịch sử quy tắc · " + historyRule.name}
          onClose={() => setHistoryRule(null)}
        >
          <div className="space-y-3">
            <ErrorNotice error={revisions.error} />
            {revisions.isPending && (
              <p className="text-xs text-[#576B60]">Đang tải lịch sử…</p>
            )}
            {revisions.data?.map((r) => (
              <article
                key={r.id}
                className="space-y-1 rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] p-3 text-xs"
              >
                <p className="font-semibold text-[#16261E]">
                  {r.definition.name} · {r.definition.enabled ? "Bật" : "Tắt"}
                </p>
                <p className="text-[#16261E]">
                  {kinds[r.definition.kind]}: {r.definition.threshold}
                  {r.definition.kind === "NEAR_EXPIRY_HIGH_STOCK"
                    ? ` ngày · tồn > ${r.definition.minQuantityKg} kg`
                    : r.definition.kind === "SHELF_LIFE_LOW_HIGH_STOCK"
                      ? `% hạn dùng · tồn > ${r.definition.minQuantityKg} kg`
                      : r.definition.kind.startsWith("TEMPERATURE")
                        ? " °C"
                        : " %"}
                </p>
                <p className="text-[#45564D]">
                  {scopeName(r.definition.locationId, r.definition.zoneId)} ·{" "}
                  {SEVERITY_META[r.definition.severity]?.label ??
                    r.definition.severity}{" "}
                  · Duy trì {r.definition.durationMinutes}p · ổn định{" "}
                  {r.definition.recoveryMinutes}p
                </p>
                <p className="text-[11px] text-[#576B60]">
                  {r.actor} · {formatTime(r.createdAt)}
                </p>
              </article>
            ))}
            <div className="flex items-center justify-between pt-1">
              <Button
                size="sm"
                variant="secondary"
                disabled={!revisionPage || revisions.isFetching}
                onClick={() => setRevisionPage((p) => p - 1)}
              >
                Trước
              </Button>
              <span className="text-xs font-medium text-[#576B60]">
                Trang {revisionPage + 1}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={
                  revisions.isFetching || (revisions.data?.length ?? 0) < 100
                }
                onClick={() => setRevisionPage((p) => p + 1)}
              >
                Sau
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {modal === "rule" && (
        <Modal
          title={editingRule ? "Sửa quy tắc" : "Thêm quy tắc"}
          onClose={() => !busy && setModal(null)}
        >
          <RuleForm
            key={editingRule?.id ?? "new"}
            initial={editingRule}
            zones={zones}
            locations={locations}
            busy={busy}
            save={async (input, id) => {
              if (
                await run(
                  () => service.saveRule(warehouseId, input, id),
                  "Đã lưu quy tắc."
                )
              )
                setModal(null);
            }}
          />
        </Modal>
      )}

      {modal === "settings" && settings.data && (
        <Modal
          title="Tín hiệu & thông báo"
          onClose={() => !busy && setModal(null)}
        >
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              if (
                await run(() =>
                  service.saveSettings(warehouseId, {
                    maxGapSeconds: number(data, "gap"),
                    telegramEnabled: data.has("telegramEnabled"),
                    telegramChatId: value(data, "chatId") || null,
                  })
                )
              )
                setModal(null);
            }}
          >
            <Field label="Ngưỡng mất tín hiệu (giây)">
              <Input
                name="gap"
                type="number"
                required
                min={10}
                max={3600}
                step={1}
                defaultValue={settings.data.maxGapSeconds}
              />
            </Field>
            <Field label="Mã nhóm Telegram">
              <Input
                name="chatId"
                maxLength={100}
                defaultValue={settings.data.telegramChatId ?? ""}
                placeholder="-100…"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm font-medium text-[#16261E]">
              <input
                name="telegramEnabled"
                type="checkbox"
                className="accent-[#166534]"
                disabled={!settings.data.telegramConfigured}
                defaultChecked={settings.data.telegramEnabled}
              />
              Bật gửi Telegram
            </label>
            {!settings.data.telegramConfigured && (
              <p className="text-xs text-[#576B60]">
                Hệ thống chưa cấu hình bot Telegram.
              </p>
            )}
            <div className="flex justify-end pt-1">
              <Button type="submit" disabled={busy}>
                Lưu cấu hình
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {sample && (
        <Modal
          title="Ghi nhận số đo thủ công"
          onClose={() => !busy && setSample(null)}
        >
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              if (
                await run(
                  () =>
                    service.recordManualReading(warehouseId, {
                      deviceId: sample.id,
                      temperature: number(data, "temperature"),
                      humidity: number(data, "humidity"),
                    }),
                  "Đã ghi nhận số đo."
                )
              )
                setSample(null);
            }}
          >
            <p className="rounded-xl border border-[#E4DFD5] bg-[#FBF9F5] px-3 py-2 text-xs font-semibold text-[#16261E]">
              {sample.name} ·{" "}
              <span className="text-[#166534]">
                {scopeName(sample.locationId, sample.zoneId)}
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nhiệt độ (°C)">
                <Input
                  name="temperature"
                  type="number"
                  required
                  min={-100}
                  max={100}
                  step="0.1"
                  defaultValue={4}
                />
              </Field>
              <Field label="Độ ẩm (%)">
                <Input
                  name="humidity"
                  type="number"
                  required
                  min={0}
                  max={100}
                  step="0.1"
                  defaultValue={85}
                />
              </Field>
            </div>
            <div className="flex justify-end pt-1">
              <Button type="submit" disabled={busy}>
                Lưu số đo
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {disable && (
        <Modal
          title="Ngừng cảm biến"
          onClose={() => !busy && setDisable(null)}
        >
          <p className="mb-4 text-sm text-[#16261E]">
            Ngừng nhận dữ liệu từ <strong>{disable.name}</strong>? Lịch sử đo
            vẫn được giữ lại.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setDisable(null)}
            >
              Hủy
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await run(
                    () => service.disableDevice(warehouseId, disable.id),
                    "Đã ngừng thiết bị."
                  )
                )
                  setDisable(null);
              }}
            >
              Ngừng thiết bị
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
