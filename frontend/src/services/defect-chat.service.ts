import { api } from "@/lib/api";

export type DefectChatSenderRole = "WAREHOUSE" | "FARMER" | "ADMIN";

export interface DefectChatMessage {
  id: string;
  lotCode: string;
  warehouseId?: string | null;
  senderRole: DefectChatSenderRole;
  senderName: string;
  message?: string | null;
  imageUrls: string[];
  createdAt: string;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export const defectChatService = {
  async listMessages(lotCode: string): Promise<DefectChatMessage[]> {
    const res = await api.get<ApiResponse<DefectChatMessage[]>>(
      `/api/v1/defect-chat/${encodeURIComponent(lotCode.trim())}/messages`
    );
    return res.data?.data ?? [];
  },

  async sendMessage(
    lotCode: string,
    payload: { message?: string; imageUrls?: string[]; warehouseId?: string }
  ): Promise<DefectChatMessage> {
    const res = await api.post<ApiResponse<DefectChatMessage>>(
      `/api/v1/defect-chat/${encodeURIComponent(lotCode.trim())}/messages`,
      payload
    );
    return res.data.data;
  },

  async uploadImage(file: File): Promise<{ url: string; fileName: string }> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await api.post<
      ApiResponse<{ url: string; fileName: string; contentType: string; sizeBytes: number }>
    >("/api/v1/defect-chat/upload-image", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return {
      url: res.data.data.url,
      fileName: res.data.data.fileName,
    };
  },
};
