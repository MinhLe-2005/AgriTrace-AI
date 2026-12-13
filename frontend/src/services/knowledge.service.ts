import { api, unpack } from "@/lib/api";
import type { ApiResponse } from "@/types/api";
import type {
  CreateKnowledgeDocumentInput,
  KnowledgeDocument,
  KnowledgeDocumentStatus,
  KnowledgePreview,
  KnowledgeSyncJob,
  KnowledgeSyncSummary,
  UpdateKnowledgeDocumentInput,
} from "@/types/knowledge";

const ROOT = "/admin/knowledge/documents";

function formDataFor(input: CreateKnowledgeDocumentInput) {
  const form = new FormData();
  form.append("title", input.title);
  if (input.description) form.append("description", input.description);
  form.append("language", input.language);
  form.append("sensitivity", input.sensitivity);
  if (input.allowExternalProcessing !== undefined) {
    form.append("allowExternalProcessing", String(input.allowExternalProcessing));
  }
  input.allowedRoles.forEach((role) => form.append("allowedRoles", role));
  form.append("file", input.file);
  return form;
}

export const knowledgeService = {
  async list(status?: KnowledgeDocumentStatus) {
    const response = await api.get<ApiResponse<KnowledgeDocument[]>>(ROOT, {
      params: status ? { status } : undefined,
    });
    return unpack(response.data);
  },

  async create(input: CreateKnowledgeDocumentInput) {
    const response = await api.post<ApiResponse<KnowledgeDocument>>(ROOT, formDataFor(input), {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return unpack(response.data);
  },

  async addVersion(documentId: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    const response = await api.post<ApiResponse<KnowledgeDocument>>(`${ROOT}/${documentId}/versions`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return unpack(response.data);
  },

  async update(id: string, input: UpdateKnowledgeDocumentInput) {
    const response = await api.put<ApiResponse<KnowledgeDocument>>(`${ROOT}/${id}`, {
      title: input.title,
      description: input.description || null,
      language: input.language,
      sensitivity: input.sensitivity,
      allowExternalProcessing: input.allowExternalProcessing,
      allowedRoles: input.sensitivity === "PUBLIC" ? [] : input.allowedRoles,
    });
    return unpack(response.data);
  },

  async submitReview(id: string, versionId: string) {
    const response = await api.post<ApiResponse<KnowledgeDocument>>(`${ROOT}/${id}/submit-review`, undefined, {
      params: { versionId },
    });
    return unpack(response.data);
  },

  async approve(id: string, versionId: string, note?: string) {
    const response = await api.post<ApiResponse<KnowledgeDocument>>(
      `${ROOT}/${id}/approve`,
      { note: note || null },
      { params: { versionId } }
    );
    return unpack(response.data);
  },

  async reject(id: string, versionId: string, note: string) {
    const response = await api.post<ApiResponse<KnowledgeDocument>>(
      `${ROOT}/${id}/reject`,
      { note },
      { params: { versionId } }
    );
    return unpack(response.data);
  },

  async archive(id: string) {
    const response = await api.post<ApiResponse<KnowledgeDocument>>(`${ROOT}/${id}/archive`);
    return unpack(response.data);
  },

  async publish(id: string, versionId?: string) {
    const response = await api.post<ApiResponse<KnowledgeSyncJob>>(`${ROOT}/${id}/publish`, undefined, {
      params: versionId ? { versionId } : undefined,
    });
    return unpack(response.data);
  },

  async listJobs(id: string) {
    const response = await api.get<ApiResponse<KnowledgeSyncJob[]>>(`${ROOT}/${id}/jobs`);
    return unpack(response.data);
  },

  async preview(documentId: string, versionId: string) {
    const response = await api.get<ApiResponse<KnowledgePreview>>(
      `${ROOT}/${documentId}/versions/${versionId}/preview`
    );
    return unpack(response.data);
  },

  async syncRepository() {
    const response = await api.post<ApiResponse<KnowledgeSyncSummary>>(`${ROOT}/sync/repository`);
    return unpack(response.data);
  },

  async syncSystem() {
    const response = await api.post<ApiResponse<KnowledgeSyncSummary>>(`${ROOT}/sync/system`);
    return unpack(response.data);
  },

  async fetchFileBlob(documentId: string, versionId: string) {
    const response = await api.get<Blob>(`${ROOT}/${documentId}/versions/${versionId}/download`, {
      responseType: "blob",
    });
    return response.data;
  },

  async download(documentId: string, versionId: string, filename: string) {
    const blob = await this.fetchFileBlob(documentId, versionId);
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};
