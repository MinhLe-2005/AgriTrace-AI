"use client";

import {
  Archive,
  CheckCircle2,
  Database,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FolderSync,
  Pencil,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/states";
import { getApiErrorMessage } from "@/lib/api";
import { knowledgeService } from "@/services/knowledge.service";
import { toast } from "@/stores/toast-store";
import type {
  CreateKnowledgeDocumentInput,
  KnowledgeDocument,
  KnowledgeDocumentStatus,
  KnowledgeLanguage,
  KnowledgePreview,
  KnowledgeRole,
  KnowledgeSensitivity,
  KnowledgeVersion,
  UpdateKnowledgeDocumentInput,
} from "@/types/knowledge";

const statusLabels: Record<KnowledgeDocumentStatus, string> = {
  DRAFT: "Bản nháp",
  IN_REVIEW: "Chờ duyệt",
  APPROVED: "Đã duyệt · chờ lập chỉ mục",
  REJECTED: "Cần chỉnh sửa",
  PUBLISHED: "Đã xuất bản",
  ARCHIVED: "Đã lưu trữ",
};

const statusTones: Record<KnowledgeDocumentStatus, "neutral" | "warning" | "success" | "danger" | "primary"> = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  APPROVED: "primary",
  REJECTED: "danger",
  PUBLISHED: "success",
  ARCHIVED: "neutral",
};

const roleOptions: { value: KnowledgeRole; label: string }[] = [
  { value: "ADMIN", label: "Quản trị viên" },
  { value: "FARMER", label: "Nông dân" },
  { value: "WAREHOUSE", label: "Nhân viên kho" },
  { value: "DISTRIBUTOR", label: "Nhà phân phối" },
  { value: "CUSTOMER", label: "Khách hàng" },
  { value: "USER", label: "Người dùng" },
];

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(value?: string) {
  return value ? new Date(value).toLocaleString("vi-VN") : "—";
}

export function KnowledgeManager() {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string>();
  const [syncingRepo, setSyncingRepo] = useState(false);
  const [syncingSystem, setSyncingSystem] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | KnowledgeDocumentStatus>("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<KnowledgeDocument>();
  const [previewTarget, setPreviewTarget] = useState<KnowledgeDocument>();
  const [versionTarget, setVersionTarget] = useState<KnowledgeDocument>();

  async function load() {
    setLoading(true);
    setError(false);
    try {
      setDocuments(await knowledgeService.list());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return documents.filter((item) =>
      (status === "ALL" || item.status === status) &&
      (!term || item.title.toLowerCase().includes(term) || item.description?.toLowerCase().includes(term))
    );
  }, [documents, query, status]);

  async function action(id: string, run: () => Promise<KnowledgeDocument>, success: string) {
    setBusyId(id);
    try {
      const updated = await run();
      setDocuments((current) => current.map((item) => (item.id === id ? updated : item)));
      toast.success(success);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusyId(undefined);
    }
  }

  async function reject(item: KnowledgeDocument, version: KnowledgeVersion) {
    const reason = window.prompt("Nhập lý do cần chỉnh sửa tài liệu:");
    if (!reason?.trim()) return;
    await action(item.id, () => knowledgeService.reject(item.id, version.id, reason.trim()), "Đã trả phiên bản về để chỉnh sửa.");
  }

  async function handleDownload(documentId: string, version: KnowledgeVersion) {
    try {
      await knowledgeService.download(documentId, version.id, version.originalFilename);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    }
  }

  async function handlePublish(item: KnowledgeDocument, versionId?: string) {
    setBusyId(item.id);
    try {
      await knowledgeService.publish(item.id, versionId);
      toast.success("Đã xếp hàng lập chỉ mục & xuất bản tài liệu.");
      await load();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusyId(undefined);
    }
  }

  async function handleSyncRepo() {
    setSyncingRepo(true);
    try {
      const summary = await knowledgeService.syncRepository();
      toast.success(`Đồng bộ repo: kiểm tra ${summary.checkedFiles} tệp, xếp hàng ${summary.queuedJobs}, bỏ qua ${summary.skippedUnchanged}.`);
      await load();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSyncingRepo(false);
    }
  }

  async function handleSyncSystem() {
    setSyncingSystem(true);
    try {
      const summary = await knowledgeService.syncSystem();
      toast.success(`Đồng bộ Blog & Sản phẩm: kiểm tra ${summary.checkedFiles} nguồn, xếp hàng ${summary.queuedJobs}, bỏ qua ${summary.skippedUnchanged}.`);
      await load();
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSyncingSystem(false);
    }
  }

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorState message="Không thể tải kho tri thức." onRetry={() => void load()} />;

  const counts = {
    total: documents.length,
    review: documents.filter((item) => item.versions[0]?.reviewStatus === "IN_REVIEW").length,
    approved: documents.filter((item) => item.versions[0]?.reviewStatus === "APPROVED").length,
    published: documents.filter((item) => item.status === "PUBLISHED").length,
  };

  return <div className="space-y-5">
    <section className="flex flex-col justify-between gap-4 rounded-3xl border border-[#243B2E] bg-gradient-to-r from-[#16261E] via-[#1B3326] to-[#16261E] p-6 text-white shadow-xl sm:flex-row sm:items-center">
      <div>
        <div className="flex items-center gap-2.5"><Database className="text-amber-300" size={22} /><h1 className="font-serif text-xl font-bold">Kho tri thức AI</h1></div>
        <p className="mt-1 text-sm text-emerald-100/80">Quản lý tài liệu, phiên bản, phân quyền và quy trình kiểm duyệt trước khi lập chỉ mục.</p>
      </div>
      <div className="flex flex-wrap gap-2"><Button variant="secondary" loading={syncingSystem} onClick={() => void handleSyncSystem()}><Database size={16} />Đồng bộ Blog &amp; SP</Button><Button variant="secondary" loading={syncingRepo} onClick={() => void handleSyncRepo()}><FolderSync size={16} />Đồng bộ repo</Button><Button variant="secondary" onClick={() => void load()}><RefreshCw size={16} />Làm mới</Button><Button onClick={() => setCreateOpen(true)}><Upload size={16} />Tải tài liệu</Button></div>
    </section>

    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[["Tổng tài liệu", counts.total], ["Chờ duyệt", counts.review], ["Đã duyệt", counts.approved], ["Đã xuất bản", counts.published]].map(([label, value]) =>
        <Card key={String(label)} className="p-4"><p className="text-xs font-bold uppercase text-stone-500">{label}</p><p className="mt-1 text-2xl font-extrabold text-[#16261E]">{value}</p></Card>)}
    </div>

    <Card className="p-4">
      <div className="flex flex-col gap-3 md:flex-row">
        <label className="relative flex-1"><span className="sr-only">Tìm tài liệu</span><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm theo tiêu đề hoặc mô tả" /></label>
        <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="h-10 rounded-lg border border-border bg-card px-3 text-sm" aria-label="Lọc trạng thái">
          <option value="ALL">Mọi trạng thái</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
    </Card>

    {filtered.length === 0 ? <EmptyState title="Chưa có tài liệu phù hợp" description="Tải tài liệu PDF, DOCX hoặc TXT đầu tiên vào kho tri thức." action={<Button onClick={() => setCreateOpen(true)}>Tải tài liệu</Button>} /> :
      <div className="space-y-3">{filtered.map((item) => {
        const latestVersion = item.versions[0];
        const currentVersion = item.versions.find((version) => version.id === item.currentVersionId) ?? item.versions[0];
        const hasPendingVersion = Boolean(latestVersion && latestVersion.id !== item.currentVersionId);
        const canUploadVersion = item.status !== "ARCHIVED" && (
          (!hasPendingVersion && (item.status === "DRAFT" || item.status === "REJECTED" || item.status === "PUBLISHED")) ||
          (hasPendingVersion && latestVersion?.reviewStatus === "REJECTED")
        );
        const isBusy = busyId === item.id;
        return <Card key={item.id} className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><FileText size={18} className="text-primary" /><h2 className="font-semibold text-[#16261E]">{item.title}</h2><Badge tone={statusTones[item.status]}>{statusLabels[item.status]}</Badge><Badge tone={item.sensitivity === "RESTRICTED" ? "danger" : item.sensitivity === "INTERNAL" ? "warning" : "success"}>{item.sensitivity}</Badge></div>
              {item.description && <p className="mt-2 text-sm text-stone-600">{item.description}</p>}
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-stone-500"><span>Ngôn ngữ: {item.language}</span><span>Người tạo: {item.createdBy}</span><span>Cập nhật: {formatDate(item.updatedAt)}</span>{currentVersion && <span>v{currentVersion.versionNumber} · {formatBytes(currentVersion.byteSize)}</span>}</div>
              <div className="mt-2 flex flex-wrap gap-1">{item.allowedRoles.length === 0 ? <Badge tone="success">Mọi người</Badge> : item.allowedRoles.map((role) => <Badge key={role} tone="neutral">{role}</Badge>)}</div>
              {item.reviewNote && <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><strong>Ghi chú duyệt:</strong> {item.reviewNote}</div>}
            </div>
              <div className="flex max-w-xl flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPreviewTarget(item)}><Eye size={15} />Xem &amp; lịch sử</Button>
              {currentVersion && <Button size="sm" variant="secondary" onClick={() => void handleDownload(item.id, currentVersion)}><Download size={15} />Tải tệp</Button>}
              {item.status !== "ARCHIVED" && <Button size="sm" variant="secondary" onClick={() => setEditTarget(item)}><Pencil size={15} />Sửa quyền</Button>}
              {latestVersion && (latestVersion.reviewStatus === "DRAFT" || latestVersion.reviewStatus === "REJECTED") && <Button size="sm" loading={isBusy} onClick={() => void action(item.id, () => knowledgeService.submitReview(item.id, latestVersion.id), "Đã gửi phiên bản để duyệt.")}><Send size={15} />Gửi duyệt v{latestVersion.versionNumber}</Button>}
              {latestVersion?.reviewStatus === "IN_REVIEW" && <><Button size="sm" loading={isBusy} onClick={() => void action(item.id, () => knowledgeService.approve(item.id, latestVersion.id), "Đã phê duyệt phiên bản tài liệu.")}><CheckCircle2 size={15} />Phê duyệt v{latestVersion.versionNumber}</Button><Button size="sm" variant="secondary" onClick={() => void reject(item, latestVersion)}><X size={15} />Yêu cầu sửa</Button></>}
              {latestVersion?.reviewStatus === "APPROVED" && <Button size="sm" loading={isBusy} onClick={() => void handlePublish(item, latestVersion.id)}><Rocket size={15} />{latestVersion.id === item.currentVersionId ? "Lập chỉ mục lại" : "Xuất bản v" + latestVersion.versionNumber}</Button>}
              {canUploadVersion && <Button size="sm" variant="secondary" onClick={() => setVersionTarget(item)}><FilePlus2 size={15} />Phiên bản mới</Button>}
              {item.status !== "ARCHIVED" && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm("Lưu trữ tài liệu này?")) void action(item.id, () => knowledgeService.archive(item.id), "Đã lưu trữ tài liệu."); }}><Archive size={15} />Lưu trữ</Button>}
            </div>
          </div>
        </Card>;
      })}</div>}

    {createOpen && <CreateKnowledgeModal onClose={() => setCreateOpen(false)} onCreated={(created) => { setDocuments((current) => [created, ...current]); setCreateOpen(false); }} />}
    {editTarget && <EditKnowledgeModal document={editTarget} onClose={() => setEditTarget(undefined)} onSaved={(updated) => { setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditTarget(undefined); }} />}
    {previewTarget && <DocumentDetailModal document={previewTarget} onClose={() => setPreviewTarget(undefined)} onDownload={handleDownload} />}
    {versionTarget && <VersionModal document={versionTarget} onClose={() => setVersionTarget(undefined)} onSaved={(updated) => { setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item)); setVersionTarget(undefined); }} />}
  </div>;
}

function CreateKnowledgeModal({ onClose, onCreated }: { onClose: () => void; onCreated: (document: KnowledgeDocument) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [language, setLanguage] = useState<KnowledgeLanguage>("VI");
  const [sensitivity, setSensitivity] = useState<KnowledgeSensitivity>("PUBLIC");
  const [allowExternal, setAllowExternal] = useState(false);
  const [roles, setRoles] = useState<KnowledgeRole[]>([]);
  const [file, setFile] = useState<File>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return toast.error("Vui lòng chọn tệp PDF, DOCX hoặc TXT.");
    if (sensitivity !== "PUBLIC" && roles.length === 0) return toast.error("Tài liệu nội bộ phải có ít nhất một vai trò được phép.");
    const normalizedRoles = sensitivity === "PUBLIC" ? [] : roles;
    const input: CreateKnowledgeDocumentInput = {
      title,
      description,
      language,
      sensitivity,
      allowExternalProcessing: sensitivity === "PUBLIC" ? true : sensitivity === "INTERNAL" ? allowExternal : false,
      allowedRoles: normalizedRoles,
      file,
    };
    setSubmitting(true);
    try {
      onCreated(await knowledgeService.create(input));
      toast.success("Đã tạo tài liệu ở trạng thái bản nháp.");
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  function toggleRole(role: KnowledgeRole) {
    setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  }

  return <Modal title="Tải tài liệu vào kho tri thức" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1"><span className="text-sm font-medium">Tiêu đề</span><Input required maxLength={240} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="block space-y-1"><span className="text-sm font-medium">Mô tả</span><textarea className="min-h-20 w-full rounded-lg border border-border bg-card p-3 text-sm" maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1"><span className="text-sm font-medium">Ngôn ngữ</span><select className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm" value={language} onChange={(event) => setLanguage(event.target.value as KnowledgeLanguage)}><option value="VI">Tiếng Việt</option><option value="EN">English</option><option value="MULTILINGUAL">Song ngữ</option></select></label><label className="space-y-1"><span className="text-sm font-medium">Phân loại</span><select className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm" value={sensitivity} onChange={(event) => { const next = event.target.value as KnowledgeSensitivity; setSensitivity(next); if (next === "PUBLIC") setRoles([]); }}><option value="PUBLIC">PUBLIC</option><option value="INTERNAL">INTERNAL</option><option value="RESTRICTED">RESTRICTED</option></select></label></div>
      {sensitivity !== "PUBLIC" && <fieldset><legend className="mb-2 text-sm font-medium">Vai trò được truy cập</legend><div className="grid grid-cols-2 gap-2">{roleOptions.map((role) => <label key={role.value} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"><input type="checkbox" checked={roles.includes(role.value)} onChange={() => toggleRole(role.value)} />{role.label}</label>)}</div></fieldset>}
      {sensitivity === "INTERNAL" && <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" className="mt-1" checked={allowExternal} onChange={(event) => setAllowExternal(event.target.checked)} /><span>Cho phép gửi tài liệu nội bộ này sang Gemini Embedding để lập chỉ mục (tắt nếu chỉ dùng local embedding).</span></label>}
      {sensitivity === "RESTRICTED" && <div className="flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><ShieldAlert className="mt-0.5 shrink-0" size={17} /><span>Tài liệu hạn chế sẽ không bao giờ được gửi đến Gemini; yêu cầu cấu hình local embedding trước khi xuất bản.</span></div>}
      <label className="block space-y-1"><span className="text-sm font-medium">Tệp tài liệu · tối đa 6 MB</span><Input required type="file" accept=".pdf,.docx,.txt" onChange={(event) => setFile(event.target.files?.[0])} /></label>
      <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Hủy</Button><Button type="submit" loading={submitting}><Upload size={16} />Tạo bản nháp</Button></div>
    </form>
  </Modal>;
}

function VersionModal({ document, onClose, onSaved }: { document: KnowledgeDocument; onClose: () => void; onSaved: (document: KnowledgeDocument) => void }) {
  const [file, setFile] = useState<File>();
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setSubmitting(true);
    try {
      onSaved(await knowledgeService.addVersion(document.id, file));
      toast.success("Đã tải phiên bản tài liệu mới.");
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }
  return <Modal title={`Phiên bản mới · ${document.title}`} onClose={onClose}><form onSubmit={submit} className="space-y-4"><p className="text-sm text-stone-600">Phiên bản đang xuất bản vẫn phục vụ người dùng. Phiên bản mới phải được gửi duyệt và phê duyệt trước khi lập chỉ mục.</p><Input required type="file" accept=".pdf,.docx,.txt" onChange={(event) => setFile(event.target.files?.[0])} /><div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Hủy</Button><Button type="submit" loading={submitting}><FilePlus2 size={16} />Tải phiên bản</Button></div></form></Modal>;
}

function EditKnowledgeModal({ document, onClose, onSaved }: { document: KnowledgeDocument; onClose: () => void; onSaved: (document: KnowledgeDocument) => void }) {
  const [title, setTitle] = useState(document.title);
  const [description, setDescription] = useState(document.description ?? "");
  const [language, setLanguage] = useState<KnowledgeLanguage>(document.language);
  const [sensitivity, setSensitivity] = useState<KnowledgeSensitivity>(document.sensitivity);
  const [allowExternal, setAllowExternal] = useState<boolean>(document.allowExternalProcessing);
  const [roles, setRoles] = useState<KnowledgeRole[]>(document.allowedRoles);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sensitivity !== "PUBLIC" && roles.length === 0) {
      return toast.error("Tài liệu nội bộ hoặc hạn chế phải có ít nhất một vai trò được phép.");
    }
    const input: UpdateKnowledgeDocumentInput = {
      title,
      description,
      language,
      sensitivity,
      allowExternalProcessing: sensitivity === "PUBLIC" ? true : sensitivity === "INTERNAL" ? allowExternal : false,
      allowedRoles: sensitivity === "PUBLIC" ? [] : roles,
    };
    setSubmitting(true);
    try {
      onSaved(await knowledgeService.update(document.id, input));
      toast.success("Đã cập nhật thông tin và phân quyền tài liệu.");
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  function toggleRole(role: KnowledgeRole) {
    setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  }

  return <Modal title="Chỉnh sửa tài liệu & phân quyền" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1"><span className="text-sm font-medium">Tiêu đề</span><Input required maxLength={240} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="block space-y-1"><span className="text-sm font-medium">Mô tả</span><textarea className="min-h-20 w-full rounded-lg border border-border bg-card p-3 text-sm" maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1"><span className="text-sm font-medium">Ngôn ngữ</span><select className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm" value={language} onChange={(event) => setLanguage(event.target.value as KnowledgeLanguage)}><option value="VI">Tiếng Việt</option><option value="EN">English</option><option value="MULTILINGUAL">Song ngữ</option></select></label>
        <label className="space-y-1"><span className="text-sm font-medium">Phân loại</span><select className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm" value={sensitivity} onChange={(event) => { const next = event.target.value as KnowledgeSensitivity; setSensitivity(next); if (next === "PUBLIC") setRoles([]); }}><option value="PUBLIC">PUBLIC</option><option value="INTERNAL">INTERNAL</option><option value="RESTRICTED">RESTRICTED</option></select></label>
      </div>
      {sensitivity !== "PUBLIC" && <fieldset><legend className="mb-2 text-sm font-medium">Vai trò được truy cập</legend><div className="grid grid-cols-2 gap-2">{roleOptions.map((role) => <label key={role.value} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"><input type="checkbox" checked={roles.includes(role.value)} onChange={() => toggleRole(role.value)} />{role.label}</label>)}</div></fieldset>}
      {sensitivity === "INTERNAL" && <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><input type="checkbox" className="mt-1" checked={allowExternal} onChange={(event) => setAllowExternal(event.target.checked)} /><span>Cho phép gửi tài liệu nội bộ này sang Gemini Embedding để lập chỉ mục.</span></label>}
      {sensitivity === "RESTRICTED" && <div className="flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><ShieldAlert className="mt-0.5 shrink-0" size={17} /><span>Tài liệu hạn chế sẽ không được gửi sang Gemini khi chưa có local embedding.</span></div>}
      <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Hủy</Button><Button type="submit" loading={submitting}><Pencil size={15} />Lưu thay đổi</Button></div>
    </form>
  </Modal>;
}

function DocumentDetailModal({
  document,
  onClose,
  onDownload,
}: {
  document: KnowledgeDocument;
  onClose: () => void;
  onDownload: (documentId: string, version: KnowledgeVersion) => Promise<void>;
}) {
  const initialVersion = document.versions.find((v) => v.id === document.currentVersionId) ?? document.versions[0];
  const [selectedVersionId, setSelectedVersionId] = useState<string | undefined>(initialVersion?.id);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [extractedPreview, setExtractedPreview] = useState<KnowledgePreview>();
  const [previewTab, setPreviewTab] = useState<"text" | "chunks">("text");
  const [previewError, setPreviewError] = useState<string>();

  const selectedVersion = document.versions.find((v) => v.id === selectedVersionId) ?? initialVersion;

  useEffect(() => {
    if (!selectedVersionId) return;
    let cancelled = false;
    setExtractedPreview(undefined);
    setPreviewError(undefined);
    setLoadingPreview(true);
    knowledgeService
      .preview(document.id, selectedVersionId)
      .then((data) => {
        if (!cancelled) setExtractedPreview(data);
      })
      .catch((cause) => {
        if (!cancelled) setPreviewError(getApiErrorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [document.id, selectedVersionId]);

  return <Modal title={`Chi tiết & xem trước · ${document.title}`} onClose={onClose}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={statusTones[document.status]}>{statusLabels[document.status]}</Badge>
        <Badge tone={document.sensitivity === "RESTRICTED" ? "danger" : document.sensitivity === "INTERNAL" ? "warning" : "success"}>{document.sensitivity}</Badge>
        <Badge tone="neutral">{document.language}</Badge>
        {document.allowedRoles.length === 0 ? <Badge tone="success">Mọi người</Badge> : document.allowedRoles.map((role) => <Badge key={role} tone="neutral">{role}</Badge>)}
      </div>

      <div>
        <h3 className="mb-2 text-xs font-bold uppercase text-stone-500">Lịch sử phiên bản ({document.versions.length})</h3>
        <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
          {document.versions.map((version) => {
            const active = version.id === selectedVersion?.id;
            return <div key={version.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-xs ${active ? "border-primary bg-emerald-50/50" : "border-border bg-card"}`}>
              <button type="button" onClick={() => setSelectedVersionId(version.id)} className="min-w-0 flex-1 text-left">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#16261E]">
                  <span>v{version.versionNumber} · {version.originalFilename}</span>
                  {version.id === document.currentVersionId && <Badge tone="primary">Hiện tại</Badge>}
                   <Badge tone={version.reviewStatus === "APPROVED" ? "success" : version.reviewStatus === "REJECTED" ? "danger" : version.reviewStatus === "IN_REVIEW" ? "warning" : "neutral"}>{version.reviewStatus}</Badge>
                  <Badge tone="neutral">{version.indexingStatus}</Badge>
                </div>
                <p className="mt-0.5 truncate text-stone-500">{formatBytes(version.byteSize)} · {formatDate(version.createdAt)} · SHA-256: {version.sha256.slice(0, 12)}…</p>
                {version.indexingError && <p className="mt-1 text-rose-700">Lỗi lập chỉ mục: {version.indexingError}</p>}
                 {version.reviewNote && <p className="mt-1 text-amber-800">Ghi chú duyệt: {version.reviewNote}</p>}
              </button>
              <Button size="sm" variant="secondary" onClick={() => void onDownload(document.id, version)}><Download size={14} /></Button>
            </div>;
          })}
        </div>
      </div>

      {selectedVersion && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase text-stone-500">
              Xem trước trích xuất (v{selectedVersion.versionNumber})
              {extractedPreview && ` · ${extractedPreview.totalChunks} đoạn`}
            </h3>
            {extractedPreview && !extractedPreview.ocrRequired && (
              <div className="flex gap-1 text-xs">
                <button type="button" onClick={() => setPreviewTab("text")} className={`rounded-md px-2 py-1 ${previewTab === "text" ? "bg-primary text-white" : "bg-stone-100 text-stone-700"}`}>Văn bản</button>
                <button type="button" onClick={() => setPreviewTab("chunks")} className={`rounded-md px-2 py-1 ${previewTab === "chunks" ? "bg-primary text-white" : "bg-stone-100 text-stone-700"}`}>Chunks ({extractedPreview.totalChunks})</button>
              </div>
            )}
          </div>
          {loadingPreview && <p className="rounded-xl border border-border p-4 text-sm text-stone-500">Đang trích xuất văn bản &amp; phân đoạn…</p>}
          {previewError && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{previewError}</p>}
          {!loadingPreview && !previewError && extractedPreview?.ocrRequired && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              Tệp không trích xuất được văn bản (có thể là PDF dạng ảnh quét — trạng thái <strong>OCR_REQUIRED</strong>, không hỗ trợ lập chỉ mục trong Phase 1).
            </div>
          )}
          {!loadingPreview && !previewError && extractedPreview && !extractedPreview.ocrRequired && previewTab === "text" && (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-stone-50 p-3 font-mono text-xs text-stone-800">{extractedPreview.extractedText}</pre>
          )}
          {!loadingPreview && !previewError && extractedPreview && !extractedPreview.ocrRequired && previewTab === "chunks" && (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {extractedPreview.chunks.map((chunk) => (
                <div key={chunk.sequenceNumber} className="rounded-xl border border-border bg-stone-50 p-3 text-xs">
                  <div className="mb-1 flex flex-wrap items-center gap-2 font-semibold text-[#16261E]">
                    <span>#{chunk.sequenceNumber + 1}</span>
                    {chunk.headingPath && <span className="text-emerald-800">{chunk.headingPath}</span>}
                    {chunk.pageNumber != null && <Badge tone="neutral">Trang {chunk.pageNumber}</Badge>}
                    <Badge tone="neutral">~{chunk.tokenCount} tokens</Badge>
                  </div>
                  <p className="whitespace-pre-wrap text-stone-700">{chunk.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Đóng</Button></div>
    </div>
  </Modal>;
}
