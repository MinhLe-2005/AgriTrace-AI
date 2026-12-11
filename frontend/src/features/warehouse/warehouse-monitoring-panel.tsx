"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
const formatTime = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "—";
const value = (data: FormData, key: string) =>
  String(data.get(key) ?? "").trim();
const number = (data: FormData, key: string) => Number(data.get(key));
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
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
    connecting: "Đang kết nối trực tiếp",
    connected: "Đang cập nhật trực tiếp",
    reconnecting: "Đang kết nối lại · tự tải dự phòng",
    offline: "Chưa kết nối trực tiếp",
  }[status];
  return (
    <span
      role="status"
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " +
        (status === "connected"
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-[#E4DFD5] bg-[#F4F1EA] text-[#576B60]")
      }
    >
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
      <div className="flex items-center justify-between text-xs font-medium">
        <span style={{ color }}>{label}</span>
        <span className="text-slate-500 font-normal">
          Min: {Math.min(...values).toFixed(1)} {unit} · Max: {Math.max(...values).toFixed(1)} {unit}
        </span>
      </div>
      <svg
        viewBox="0 0 720 180"
        role="img"
        aria-label={label}
        className="w-full"
      >
        <line x1="20" y1="150" x2="700" y2="150" stroke="#cbd5e1" />
        {segments.map((segment, index) => (
          <polyline
            key={index}
            points={segment.join(" ")}
            fill="none"
            stroke={color}
            strokeWidth="2"
          />
        ))}
        <text x="20" y="18" fontSize="12" fill="#475569">
          {maximum.toFixed(1)} {unit}
        </text>
        <text x="20" y="140" fontSize="11" fill="#94a3b8">
          {minimum.toFixed(1)} {unit}
        </text>
        <text x="20" y="170" fontSize="11" fill="#64748b">
          {formatTime(points[0].recordedAt)}
        </text>
        <text x="700" y="170" textAnchor="end" fontSize="11" fill="#64748b">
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
  const [metric, setMetric] = useState<"both" | "temperature" | "humidity">("both");
  const points = [...rows].reverse();
  if (points.length < 2)
    return (
      <p className="text-sm text-slate-500">
        Cần ít nhất hai bản đo để vẽ biểu đồ.
      </p>
    );
  const temperatures = points.map((p) => p.temperature);
  const humidities = points.map((p) => p.humidity);
  const start = Date.parse(points[0].recordedAt);
  const end = Date.parse(points[points.length - 1].recordedAt);

  return (
    <div className="space-y-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs">
      <div className="flex items-center justify-between border-b pb-2">
        <h4 className="text-sm font-semibold text-slate-800">
          Biểu đồ nhiệt độ & độ ẩm
        </h4>
        <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMetric("both")}
            className={`rounded px-2.5 py-1 transition-colors ${
              metric === "both"
                ? "bg-white text-slate-900 shadow-sm font-medium"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Cả hai
          </button>
          <button
            type="button"
            onClick={() => setMetric("temperature")}
            className={`rounded px-2.5 py-1 transition-colors ${
              metric === "temperature"
                ? "bg-white text-emerald-700 shadow-sm font-medium"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Nhiệt độ (°C)
          </button>
          <button
            type="button"
            onClick={() => setMetric("humidity")}
            className={`rounded px-2.5 py-1 transition-colors ${
              metric === "humidity"
                ? "bg-white text-sky-700 shadow-sm font-medium"
                : "text-slate-600 hover:text-slate-900"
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
          color="#047857"
          start={start}
          end={end}
          maxGap={maxGap}
          label="Nhiệt độ môi trường (°C)"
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
          label="Độ ẩm không khí (%)"
        />
      )}

      <p className="text-xs text-slate-500 pt-1 border-t">
        Tối đa 2.000 bản đo gần nhất trong khoảng chọn. Đường bị ngắt khi khoảng
        cách giữa hai bản đo vượt cấu hình tín hiệu ({maxGap}s).
      </p>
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
      <Field label="Phạm vi áp dụng (Toàn kho / Khu vực / Kệ)">
        <Select
          name="scope"
          defaultValue={encodeScope(initial?.zoneId, initial?.locationId)}
        >
          <option value="">Toàn kho</option>
          {zones.length > 0 && (
            <optgroup label="Theo Khu vực (Zone)">
              {zones.map((z) => (
                <option key={z.id} value={"zone:" + z.id}>
                  Khu {z.code} · {z.name} ({z.tempMinC}–{z.tempMaxC}°C)
                </option>
              ))}
            </optgroup>
          )}
          {locations.length > 0 && (
            <optgroup label="Theo Kệ cụ thể">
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
          <Field label="Tổng tồn thực tế của lô lớn hơn (kg)">
            <Input
              name="quantity"
              required
              type="number"
              min="0"
              step="0.001"
              defaultValue={initial?.minQuantityKg ?? 500}
            />
          </Field>
          <p className="text-xs text-slate-500">
            Cộng tồn của cùng lô trong phạm vi chọn, gồm hàng đang giữ và cách
            ly.{" "}
            {percent
              ? "% còn lại = (ngày hết hạn − hôm nay) / (ngày hết hạn − ngày thu hoạch) × 100. Thiếu ngày thu hoạch hợp lệ sẽ tạo cảnh báo dữ liệu, không tự suy đoán."
              : "Điều kiện tính theo số ngày còn đến hạn."}
          </p>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Vượt ngưỡng liên tục (phút)">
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
          <Field label="Ổn định để kết thúc (phút)">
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
      <label className="flex items-center gap-2 text-sm">
        <input
          name="enabled"
          type="checkbox"
          defaultChecked={initial?.enabled ?? true}
        />
        Bật quy tắc
      </label>
      <p className="text-xs text-slate-500">
        Thiếu bản đo không được tính là vượt ngưỡng liên tục. Kết thúc sự cố
        nhiệt độ không tự giải phóng hàng cách ly.
      </p>
      <Button type="submit" disabled={busy}>
        Lưu quy tắc
      </Button>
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
      return zone ? `Khu ${zone.code} · ${zone.name}` : `Khu ${zoneId.slice(0, 8)}`;
    }
    return "Cả kho";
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
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Giám sát môi trường kho</h2>
          <p className="text-sm text-slate-500">
            Cảnh báo được kiểm tra tự động; ngưỡng và thời gian duy trì do quản
            lý cấu hình.
          </p>
        </div>
        <WarehouseLiveBadge status={liveStatus} />
      </div>
      {canOperate ? (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              run(
                () => service.evaluate(warehouseId),
                "Đã đánh giá quy tắc giám sát."
              )
            }
          >
            Đánh giá ngay
          </Button>
          <Button variant="secondary" onClick={() => setModal("device")}>
            Thêm cảm biến
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setEditingRule(undefined);
              setModal("rule");
            }}
          >
            Thêm quy tắc
          </Button>
          <Button
            variant="secondary"
            disabled={!settings.data}
            onClick={() => setModal("settings")}
          >
            Tín hiệu & thông báo
          </Button>
        </div>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
          Chế độ chỉ xem (VIEWER): bạn có thể theo dõi số đo, biểu đồ và lịch sử
          cảnh báo nhưng không thể chỉnh sửa cảm biến hay quy tắc.
        </p>
      )}
      <ErrorNotice error={settings.error} />
      <ErrorNotice error={devices.error} />
      <ErrorNotice error={latest.error} />
      <ErrorNotice error={alerts.error} />
      {devices.isPending && <p role="status">Đang tải cảm biến…</p>}
      {!devices.isPending && !devices.error && !devices.data?.length && (
        <p className="rounded-2xl border border-[#E4DFD5] bg-white p-5 text-sm text-[#576B60]">
          Chưa có cảm biến. Đăng ký cảm biến cho kho, khu vực hoặc kệ để bắt đầu
          giám sát nhiệt độ và độ ẩm (qua thiết bị IoT hoặc ghi nhận thủ công).
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {devices.data
          ?.filter((d) => d.active)
          .map((device) => {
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
            return (
              <article
                key={device.id}
                className={
                  "space-y-2 rounded-2xl border p-4 shadow-2xs " +
                  (incident
                    ? "border-rose-200 bg-rose-50/80"
                    : !reading?.fresh
                      ? "border-[#E4DFD5] bg-[#FBF9F5]"
                      : warning
                        ? "border-amber-200 bg-amber-50/80"
                        : "border-emerald-200 bg-emerald-50/70")
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 font-semibold">{device.name}</h3>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-white/80 px-2 py-0.5 text-xs font-medium text-[#166534]">
                    Thiết bị đăng ký
                  </span>
                </div>
                <p className="text-sm font-medium text-[#166534]">
                  {scopeName(device.locationId, device.zoneId)}
                </p>
                <p className="text-2xl font-semibold">
                  {reading
                    ? `${reading.temperature} °C · ${reading.humidity}%`
                    : "Chưa có số đo"}
                </p>
                <p className="text-sm">
                  {!reading?.fresh
                    ? "Chưa có dữ liệu mới"
                    : incident
                      ? "Có cảnh báo cần xử lý"
                      : warning
                        ? "Đang vượt ngưỡng, theo dõi thời gian"
                        : "Trong ngưỡng đã cấu hình"}
                </p>
                <p className="text-xs text-slate-500">
                  Đo: {formatTime(reading?.recordedAt)}
                  <br />
                  Nhận: {formatTime(reading?.receivedAt)}
                </p>
                {canOperate && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSample(device)}
                    >
                      Ghi nhận số đo
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDisable(device)}
                    >
                      Ngừng thiết bị
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
      </div>
      <section className="space-y-3">
        <h3 className="font-semibold">Quy tắc đang cấu hình</h3>
        <ErrorNotice error={rules.error} />
        {!rules.data?.length && !rules.isPending && (
          <p className="text-sm text-slate-500">
            Chưa có quy tắc tùy chỉnh. Các ngưỡng tồn kho cơ bản vẫn được quản
            lý trong tab Cảnh báo.
          </p>
        )}
        {rules.data?.map((rule) => (
          <article
            key={rule.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DFD5] bg-white p-4 shadow-2xs"
          >
            <div>
              <h4 className="font-medium">
                {rule.name}{" "}
                <span className="text-xs text-slate-500">
                  · {rule.enabled ? "Đang bật" : "Đã tắt"}
                </span>
              </h4>
              <p className="text-sm">
                {kinds[rule.kind]} · {rule.threshold}
                {rule.kind === "NEAR_EXPIRY_HIGH_STOCK"
                  ? ` ngày và tồn > ${rule.minQuantityKg} kg`
                  : rule.kind === "SHELF_LIFE_LOW_HIGH_STOCK"
                    ? `% hạn dùng và tồn > ${rule.minQuantityKg} kg`
                    : rule.kind.startsWith("TEMPERATURE")
                      ? " °C"
                      : " %"}{" "}
                · {scopeName(rule.locationId, rule.zoneId)}
              </p>
              {rule.kind !== "NEAR_EXPIRY_HIGH_STOCK" &&
                rule.kind !== "SHELF_LIFE_LOW_HIGH_STOCK" && (
                  <p className="text-xs text-slate-500">
                    Duy trì {rule.durationMinutes} phút · phục hồi{" "}
                    {rule.recoveryMinutes} phút
                  </p>
                )}
              <p className="text-xs text-slate-500">
                Cập nhật: {rule.updatedBy} · {formatTime(rule.updatedAt)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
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
                  onClick={() => {
                    setEditingRule(rule);
                    setModal("rule");
                  }}
                >
                  Sửa quy tắc
                </Button>
              )}
            </div>
          </article>
        ))}
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <h3 className="mr-auto font-semibold">Lịch sử số đo</h3>
          <Field label="Thiết bị">
            <Select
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
          </Field>
          <Field label="Khoảng xem">
            <Select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              <option value={1}>1 giờ</option>
              <option value={2}>2 giờ</option>
              <option value={6}>6 giờ</option>
              <option value={24}>24 giờ</option>
            </Select>
          </Field>
        </div>
        <ErrorNotice error={history.error} />
        {history.isFetching && (
          <p role="status" className="text-sm">
            Đang tải lịch sử…
          </p>
        )}
        {selectedDevice && (
          <ReadingChart
            rows={history.data ?? []}
            maxGap={settings.data?.maxGapSeconds ?? 120}
          />
        )}
        {history.data?.slice(0, 5).map((r) => (
          <p key={r.id} className="text-sm text-slate-600">
            {formatTime(r.recordedAt)} · {r.temperature} °C · {r.humidity}%
          </p>
        ))}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Lịch sử gửi Telegram</h3>
        <ErrorNotice error={deliveries.error} />
        <p className="text-sm text-slate-500">
          {settings.data?.telegramEnabled
            ? "Đã bật gửi đến nhóm cấu hình."
            : "Telegram đang tắt. Cảnh báo trong hệ thống vẫn hoạt động."}{" "}
          Yêu cầu gửi được lưu để thử lại khi có lỗi.
        </p>
        {deliveries.data?.map((d) => (
          <div
            key={d.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3 text-sm"
          >
            <p>
              Cảnh báo {d.alertId.slice(0, 8)} ·{" "}
              {{
                PENDING: "Chờ gửi",
                RETRY: "Đang chờ thử lại",
                SENT: "Đã gửi",
                FAILED: "Gửi thất bại",
                CANCELLED: "Đã hủy",
              }[d.status] ?? d.status}{" "}
              · {d.attempts} lần thử
              {d.sentAt && <span> · {formatTime(d.sentAt)}</span>}
            </p>
            {["RETRY", "FAILED"].includes(d.status) && (
              <Button
                size="sm"
                variant="secondary"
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
        ))}
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={deliveryPage === 0}
            onClick={() => setDeliveryPage(deliveryPage - 1)}
          >
            Trước
          </Button>
          <span className="text-sm">Trang {deliveryPage + 1}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={deliveries.data?.length !== 100}
            onClick={() => setDeliveryPage(deliveryPage + 1)}
          >
            Sau
          </Button>
        </div>
      </section>
      {modal === "device" && (
        <Modal title="Đăng ký cảm biến" onClose={() => !busy && setModal(null)}>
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
            <Field label="Phạm vi đo (Cả kho / Khu vực / Kệ)">
              <Select name="scope" defaultValue="">
                <option value="">Đại diện cả kho</option>
                {zones.filter((z) => z.active).length > 0 && (
                  <optgroup label="Theo Khu vực / Phòng lạnh (Zone)">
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
                  <optgroup label="Theo Kệ cụ thể">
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
            <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
              Cảm biến gắn theo <strong>Khu vực (Zone)</strong> sẽ tự động bảo vệ mọi kệ trong khu và kích hoạt cảnh báo <strong>CRITICAL</strong> ngay khi nhiệt/ẩm vượt dải chuẩn của khu, kể cả khi chưa tạo quy tắc tay.
            </p>
            <p className="text-sm text-slate-500">
              Mỗi phạm vi có một cảm biến đang hoạt động. Sau khi đăng ký, bạn
              có thể nạp khóa vào thiết bị IoT (ESP32/Gateway) hoặc bấm{" "}
              <strong>Ghi nhận số đo</strong> để nhập trực tiếp từ nhiệt kế cầm
              tay.
            </p>
            <Button type="submit" disabled={busy}>
              Đăng ký
            </Button>
          </form>
        </Modal>
      )}
      {secret && (
        <Modal title="Khóa thiết bị mới" onClose={() => setSecret(null)}>
          <div className="space-y-3">
            <p className="text-sm">
              Khóa chỉ hiển thị lần này. Sao chép vào thiết bị IoT (ESP32 /
              Gateway) để đẩy số đo tự động; danh sách cảm biến không trả lại
              khóa. Bạn cũng có thể ghi nhận số đo thủ công trực tiếp trên giao
              diện kho mà không cần nhập lại khóa.
            </p>
            <Field label="ID thiết bị">
              <Input readOnly value={secret.device.id} />
            </Field>
            <Field label="Khóa gửi dữ liệu">
              <Input readOnly value={secret.deviceKey} />
            </Field>
            <Button onClick={() => setSecret(null)}>Đã lưu khóa</Button>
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
            {revisions.isPending && <p>Đang tải lịch sử…</p>}
            {revisions.data?.map((r) => (
              <article key={r.id} className="rounded-xl border border-[#E4DFD5] bg-white p-3 text-sm">
                <p className="font-medium">
                  {r.definition.name} · {r.definition.enabled ? "Bật" : "Tắt"}
                </p>
                <p>
                  {kinds[r.definition.kind]}: {r.definition.threshold}
                  {r.definition.kind === "NEAR_EXPIRY_HIGH_STOCK"
                    ? ` ngày; tồn trên ${r.definition.minQuantityKg} kg`
                    : r.definition.kind === "SHELF_LIFE_LOW_HIGH_STOCK"
                      ? `% hạn dùng; tồn trên ${r.definition.minQuantityKg} kg`
                      : r.definition.kind.startsWith("TEMPERATURE")
                        ? " °C"
                        : " %"}
                </p>
                <p>
                  {scopeName(r.definition.locationId, r.definition.zoneId)} ·{" "}
                  {r.definition.severity} · Duy trì{" "}
                  {r.definition.durationMinutes} phút · phục hồi{" "}
                  {r.definition.recoveryMinutes} phút
                </p>
                <p className="text-xs text-slate-500">
                  {r.actor} · {formatTime(r.createdAt)}
                </p>
              </article>
            ))}
            <div className="flex items-center justify-between">
              <Button
                variant="secondary"
                disabled={!revisionPage || revisions.isFetching}
                onClick={() => setRevisionPage((p) => p - 1)}
              >
                Trước
              </Button>
              <span>Trang {revisionPage + 1}</span>
              <Button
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
          title="Tín hiệu và thông báo"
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
            <Field label="Khoảng cách tối đa giữa hai bản đo (giây)">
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
            <p className="text-xs text-slate-500">
              Quá khoảng này, hệ thống đánh dấu mất dữ liệu. Chuỗi vượt ngưỡng
              có khoảng trống sẽ được tính lại.
            </p>
            <Field label="Mã nhóm Telegram">
              <Input
                name="chatId"
                maxLength={100}
                defaultValue={settings.data.telegramChatId ?? ""}
                placeholder="-100…"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                name="telegramEnabled"
                type="checkbox"
                disabled={!settings.data.telegramConfigured}
                defaultChecked={settings.data.telegramEnabled}
              />
              Bật gửi Telegram
            </label>
            {!settings.data.telegramConfigured && (
              <p className="text-sm text-slate-500">
                Quản trị hệ thống chưa cấu hình bot Telegram.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              Lưu cấu hình
            </Button>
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
                  "Đã ghi nhận số đo và cập nhật trạng thái chuỗi lạnh."
                )
              )
                setSample(null);
            }}
          >
            <p className="text-sm font-medium text-[#16261E]">
              {sample.name} · {scopeName(sample.locationId, sample.zoneId)}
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
            <p className="text-xs text-slate-500">
              Dùng khi kiểm tra kho bằng nhiệt kế/ẩm kế cầm tay hoặc khi chưa
              lắp mạch ESP32. Số đo sẽ được lưu thật vào sổ giám sát, tự động
              đánh giá ngưỡng cảnh báo Zone/Quy tắc và hiển thị trên truy xuất
              QR.
            </p>
            <Button type="submit" disabled={busy}>
              Lưu số đo
            </Button>
          </form>
        </Modal>
      )}
      {disable && (
        <Modal title="Ngừng cảm biến" onClose={() => !busy && setDisable(null)}>
          <p className="mb-4 text-sm">
            Ngừng nhận dữ liệu từ {disable.name}? Lịch sử đo vẫn được giữ lại.
          </p>
          <Button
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
            Ngừng thiết bị này
          </Button>
        </Modal>
      )}
    </div>
  );
}
