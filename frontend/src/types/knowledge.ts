export type KnowledgeDocumentStatus =
  | "DRAFT"
  | "IN_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "PUBLISHED"
  | "ARCHIVED";

export type KnowledgeSensitivity = "PUBLIC" | "INTERNAL" | "RESTRICTED";
export type KnowledgeLanguage = "VI" | "EN" | "MULTILINGUAL";
export type KnowledgeRole = "ADMIN" | "USER" | "FARMER" | "WAREHOUSE" | "DISTRIBUTOR" | "CUSTOMER";
export type KnowledgeVersionReviewStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "REJECTED";

export interface KnowledgeVersion {
  id: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  indexingStatus: "UPLOADED" | "PENDING" | "INDEXING" | "INDEXED" | "FAILED" | "OCR_REQUIRED";
  indexingError?: string;
  reviewStatus: KnowledgeVersionReviewStatus;
  reviewedBy?: string;
  reviewNote?: string;
  reviewedAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface KnowledgeDocument {
  id: string;
  title: string;
  description?: string;
  sourceType: "UPLOAD" | "REPOSITORY" | "SYSTEM";
  status: KnowledgeDocumentStatus;
  sensitivity: KnowledgeSensitivity;
  allowExternalProcessing: boolean;
  language: KnowledgeLanguage;
  currentVersionId?: string;
  allowedRoles: KnowledgeRole[];
  createdBy: string;
  reviewedBy?: string;
  reviewNote?: string;
  submittedAt?: string;
  reviewedAt?: string;
  publishedAt?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  versions: KnowledgeVersion[];
}

export interface CreateKnowledgeDocumentInput {
  title: string;
  description?: string;
  language: KnowledgeLanguage;
  sensitivity: KnowledgeSensitivity;
  allowExternalProcessing?: boolean;
  allowedRoles: KnowledgeRole[];
  file: File;
}

export interface UpdateKnowledgeDocumentInput {
  title: string;
  description?: string;
  language: KnowledgeLanguage;
  sensitivity: KnowledgeSensitivity;
  allowExternalProcessing?: boolean;
  allowedRoles: KnowledgeRole[];
}

export interface KnowledgeChunkPreview {
  sequenceNumber: number;
  headingPath?: string;
  pageNumber?: number;
  tokenCount: number;
  content: string;
}

export interface KnowledgePreview {
  documentId: string;
  versionId: string;
  versionNumber: number;
  originalFilename: string;
  parserVersion: string;
  ocrRequired: boolean;
  extractedText: string;
  totalChunks: number;
  chunks: KnowledgeChunkPreview[];
}

export interface KnowledgeSyncJob {
  id: string;
  documentId: string;
  versionId: string;
  jobType: string;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  attempts: number;
  errorDetail?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface KnowledgeSyncSummary {
  checkedFiles: number;
  queuedJobs: number;
  skippedUnchanged: number;
  details: string[];
}
