export interface OCRRecord {
  record_id: string;
  id: string;
  studentName: string;
  phone: string;
  parentName: string;
  district: string;
  remarks: string;
  confidence: number;
  source_file: string;
  page_number: number;
  validation_error?: string;
  is_approved?: boolean;
}

export interface NormalizationRules {
  [key: string]: string;
}

export interface OCREngineSettings {
  ocrEngine: string;
  gpuMode: boolean;
  confidenceThreshold: number;
  workerThreads: number;
  outputFormat: string;
  theme: string;
  normalizationRules: NormalizationRules;
  geminiModel?: string;
}

export interface ProcessingLog {
  id: string;
  timestamp: string;
  type: "info" | "success" | "warning" | "error";
  message: string;
}

export interface ScannedFile {
  id: string;
  name: string;
  size: string;
  type: string;
  content?: string; // base64 string
  pagesCount: number;
}
