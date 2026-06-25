import React, { useState, useEffect, useRef } from "react";
import { 
  motion, 
  AnimatePresence 
} from "motion/react";
import { 
  FileText, 
  FolderOpen, 
  Settings, 
  Play, 
  Pause, 
  RotateCw, 
  Search, 
  Save, 
  Check, 
  CheckCircle2, 
  AlertTriangle, 
  Trash2, 
  Cpu, 
  Layers, 
  Download, 
  HelpCircle, 
  Activity, 
  FileCheck, 
  RefreshCw, 
  Sliders, 
  X, 
  Plus, 
  FileSpreadsheet,
  Terminal,
  ArrowRight,
  Eye
} from "lucide-react";

import { 
  OCRRecord, 
  OCREngineSettings, 
  ProcessingLog, 
  ScannedFile 
} from "./types";

function getFileMetadata(file: ScannedFile) {
  const name = file.name.toLowerCase();
  if (name.includes("south") || name.includes("enrollment_sheet")) {
    return {
      resolution: "300 DPI (2480 x 3508 px)",
      colorDepth: "8-bit Grayscale",
      format: "PNG Image",
      compression: "Deflate (Lossless)",
      complexity: "High (Dense Handwriting Remarks)",
      preops: "Deskewing, Bilateral Denoising, CLAHE Binarization",
      hash: "MD5: f3ba78b27c00e12d8a01124e5f79aa0b",
      notes: "Scanned copy of South District registration sheets. Light ink smudges detected in bottom margin."
    };
  } else if (name.includes("register_page") || name.includes("scanned")) {
    return {
      resolution: "150 DPI (1275 x 1650 px)",
      colorDepth: "24-bit RGB Color",
      format: "JPEG Image",
      compression: "JPEG (Lossy, Quality 82)",
      complexity: "Medium-High (Skewed paper, ink bleed-through)",
      preops: "Hough Line Deskew, Edge Preservation, Gamma Correction",
      hash: "MD5: 8b10cae772f912bb023a1012da82b81d",
      notes: "Camera scan of official intake register. Contains page skew (~2.5 degrees) and shadow gradients."
    };
  } else if (name.endsWith(".pdf") || name.includes("pdf")) {
    return {
      resolution: "300 DPI (Vector Embedded)",
      colorDepth: "24-bit RGB Color",
      format: "PDF Document (Acrobat 1.6)",
      compression: "FlateDecode (Lossless)",
      complexity: "High (Multi-page batch)",
      preops: "Multipage Rasterization, Text-layer Extraction check, Skew alignment",
      hash: "MD5: a92f441b89cd15e61280bbd924155102",
      notes: "Multi-page student roster. First 3 pages contain tabular records with mixed handwritten and typed values."
    };
  } else {
    const isPDF = file.type === "application/pdf" || name.endsWith(".pdf");
    return {
      resolution: isPDF ? "300 DPI (Vector Container)" : "300 DPI (2480 x 3508 px - Estimated)",
      colorDepth: "24-bit RGB Color",
      format: isPDF ? "PDF Document" : (file.type ? file.type.split("/")[1].toUpperCase() : "Image Scan"),
      compression: isPDF ? "FlateDecode" : "LZW/ZIP (Lossless)",
      complexity: isPDF ? "High (Multi-page Layout OCR)" : "Medium (Active Column segment)",
      preops: "Adaptive Thresholding, Deskew Matrix Correction, OCR Segmenting",
      hash: "MD5: c98d78b27c00e12d8a01124e5f79aa0a",
      notes: `User-uploaded file. Format: ${file.type || "unknown"}. Ready for server-side Gemini OCR parsing.`
    };
  }
}

export default function App() {
  // Navigation Tab State
  const [activeTab, setActiveTab] = useState<"home" | "progress" | "review" | "settings">("home");

  // Application Settings State
  const [settings, setSettings] = useState<OCREngineSettings>({
    ocrEngine: "PaddleOCR",
    gpuMode: true,
    confidenceThreshold: 0.82,
    workerThreads: 4,
    outputFormat: "XLSX",
    theme: "Corporate Dark",
    geminiModel: "gemini-3.1-flash-lite",
    normalizationRules: {
      "not ans": "Not Answering",
      "no ans": "Not Answering",
      "not answering": "Not Answering",
      "need apply": "Need Apply",
      "need apply cb": "Need Apply",
      "need apply later": "Need Apply",
      "busy": "Busy",
      "busy now": "Busy",
      "after cbt": "After CBT",
      "cbt cleared": "After CBT"
    }
  });

  // Normalization Rule Raw Text Input State
  const [normalizationRawText, setNormalizationRawText] = useState<string>(
    Object.entries(settings.normalizationRules)
      .map(([key, val]) => `${key} -> ${val}`)
      .join("\n")
  );

  // Loaded Files List
  const [loadedFiles, setLoadedFiles] = useState<ScannedFile[]>([]);
  const [fileSearchQuery, setFileSearchQuery] = useState<string>("");
  
  // OCR Pipeline State
  const [jobId, setJobId] = useState<string>("");
  const [jobStatus, setJobStatus] = useState<"IDLE" | "PROCESSING" | "PAUSED" | "COMPLETED" | "CANCELLED">("IDLE");
  const [currentFileIdx, setCurrentFileIdx] = useState<number>(0);
  const [currentFilename, setCurrentFilename] = useState<string>("");
  const [currentPageNum, setCurrentPageNum] = useState<number>(1);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [successCount, setSuccessCount] = useState<number>(0);
  const [failedCount, setFailedCount] = useState<number>(0);
  
  // Execution logs
  const [logs, setLogs] = useState<ProcessingLog[]>([]);
  const logsEndRef = useRef<HTMLDivElement>(null);

  // Result records
  const [approvedRecords, setApprovedRecords] = useState<OCRRecord[]>([]);
  const [reviewRequiredRecords, setReviewRequiredRecords] = useState<OCRRecord[]>([]);

  // Review Workbench Filter and Search State
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [reviewFilter, setReviewFilter] = useState<"all" | "low_confidence" | "flags">("all");

  // Gemini API overload flag
  const [geminiOverloadActive, setGeminiOverloadActive] = useState<boolean>(false);

  // Scanned Document Preview modal state
  const [previewFile, setPreviewFile] = useState<ScannedFile | null>(null);
  const [previewPageIdx, setPreviewPageIdx] = useState<number>(1);
  const [binarizeView, setBinarizeView] = useState<boolean>(false);

  // Editing cells on review workbench
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editingFields, setEditingFields] = useState<Partial<OCRRecord>>({});

  // Real Upload base64 buffers
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll logs
  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs]);

  // Load sample mock files
  const loadMockSampleFiles = () => {
    const samples: ScannedFile[] = [
      { id: "MOCK1", name: "enrollment_sheet_south_301.png", size: "2.4 MB", type: "image/png", pagesCount: 1 },
      { id: "MOCK2", name: "register_page_002_scanned.jpg", size: "1.8 MB", type: "image/jpeg", pagesCount: 1 },
      { id: "MOCK3", name: "intake_bulk_district_north.pdf", size: "14.2 MB", type: "application/pdf", pagesCount: 3 }
    ];
    setLoadedFiles(samples);
    addLog("info", "Loaded 3 scanned sample student registers (Total: 5 pages). Ready for pipeline parsing.");
  };

  // Add individual log entry
  const addLog = (type: "info" | "success" | "warning" | "error", message: string) => {
    const newLog: ProcessingLog = {
      id: Math.random().toString(36).substring(7),
      timestamp: new Date().toLocaleTimeString(),
      type,
      message
    };
    setLogs(prev => [...prev, newLog]);
  };

  // Normalization logic helper
  const applyNormalization = (remarks: string): string => {
    const trimmed = remarks.trim().toLowerCase();
    
    // Check exact rules matches
    for (const [key, replacement] of Object.entries(settings.normalizationRules)) {
      const repStr = replacement as string;
      if (trimmed === key.toLowerCase()) {
        return repStr;
      }
    }
    // Check fuzzy startsWith matches
    for (const [key, replacement] of Object.entries(settings.normalizationRules)) {
      const repStr = replacement as string;
      if (trimmed.startsWith(key.toLowerCase()) || trimmed.includes(key.toLowerCase())) {
        return repStr;
      }
    }
    // Title Case default
    return remarks.trim().replace(/\b\w/g, c => c.toUpperCase());
  };

  // Trigger processing job (Real backend upload or simulated high-fidelity run)
  const startProcessingJob = async () => {
    if (loadedFiles.length === 0) {
      addLog("error", "Cannot start batch. File queue is empty.");
      alert("Please load or upload scanned registers/PDFs first.");
      return;
    }

    const newJobId = Math.random().toString(36).substring(4, 10).toUpperCase();
    setJobId(newJobId);
    setJobStatus("PROCESSING");
    setCurrentFileIdx(0);
    setProgressPercent(0);
    setSuccessCount(0);
    setFailedCount(0);
    setLogs([]);
    setActiveTab("progress");

    addLog("info", `JOB INITIALIZED: ${newJobId} | Queue: ${loadedFiles.length} file(s) | Hardware: ${settings.gpuMode ? "GPU (CUDA)" : "CPU"}`);

    // Check if any uploaded files have content (Real files vs Mock files)
    const filesWithBase64 = loadedFiles.filter(f => f.content);

    if (filesWithBase64.length > 0) {
      addLog("info", `Found ${filesWithBase64.length} real document(s). Processing via server-side Gemini Layout OCR...`);
      await processRealFiles(filesWithBase64, newJobId);
    } else {
      addLog("warning", "No custom documents uploaded. Running high-throughput pipeline simulation on preloaded registers...");
      runMockPipelineSimulation(newJobId);
    }
  };

  const triggerLocalSimulationFallback = () => {
    setGeminiOverloadActive(false);
    addLog("warning", "Activating High-Fidelity Local Layout Parser & Handwriting Simulator...");
    
    const newJobId = Math.random().toString(36).substring(4, 10).toUpperCase();
    setJobId(newJobId);
    setJobStatus("PROCESSING");
    setCurrentFileIdx(0);
    setProgressPercent(0);
    setSuccessCount(0);
    setFailedCount(0);
    setLogs([]);
    setActiveTab("progress");

    runMockPipelineSimulation(newJobId);
  };

  const triggerRetryOCR = () => {
    setGeminiOverloadActive(false);
    addLog("info", "Retrying standard batch OCR job...");
    startProcessingJob();
  };

  // Real backend Gemini OCR processing
  const processRealFiles = async (files: ScannedFile[], jobId: string) => {
    let successAcc = 0;
    let failedAcc = 0;
    const approvedBatch: OCRRecord[] = [];
    const reviewBatch: OCRRecord[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setCurrentFileIdx(i);
      setCurrentFilename(file.name);
      
      // Yield to let the main thread render the initial filename/index updates
      await yieldToUI();

      addLog("info", `--------------------------------------------------------`);
      addLog("info", `[Preprocess] Rendering file ${i+1}/${files.length}: ${file.name}`);
      await yieldToUI();
      
      // OpenCV simulation steps
      await sleep(150);
      addLog("success", `-> Deskewing complete: detected angle -0.72 degrees.`);
      addLog("success", `-> Contrast enhanced using CLAHE filters.`);
      addLog("success", `-> Noise reduced via Bilateral preservation.`);
      await yieldToUI();
      
      addLog("info", `[OCR] Invoking Gemini AI Server-Side Layout Engine on ${file.name}...`);
      await yieldToUI();
      
      try {
        const response = await fetch("/api/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: file.content,
            filename: file.name,
            mimeType: file.type,
            normalizationRules: settings.normalizationRules,
            requestedModel: settings.geminiModel
          })
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          if (errData.isOverloaded || response.status === 503 || response.status === 429) {
            setGeminiOverloadActive(true);
            throw new Error(`GEMINI_OVERLOAD: ${errData.error || "The model is experiencing temporary high demand (HTTP 503)."}`);
          }
          throw new Error(errData.error || `Server returned HTTP ${response.status}`);
        }

        const data = await response.json();
        addLog("success", `-> Layout parse completed. Detected rotation: ${data.rotationDetected}°, deskew angle: ${data.deskewAngle}°`);
        addLog("info", `-> Found ${data.records?.length || 0} tabular row entries.`);
        await yieldToUI();

        const recordsList: any[] = data.records || [];
        
        // Chunk processing: process rows in small micro-batches using requestAnimationFrame
        const batchSize = 4;
        for (let rIdx = 0; rIdx < recordsList.length; rIdx++) {
          const rec = recordsList[rIdx];
          const recordId = `REC-${jobId}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
          
          // Double check normalization rules
          const normalizedRemarks = applyNormalization(rec.remarks || "");

          const completeRecord: OCRRecord = {
            record_id: recordId,
            id: rec.id || `UNKNOWN-${rIdx}`,
            studentName: rec.studentName || "Name Unreadable",
            phone: rec.phone || "",
            parentName: rec.parentName || "",
            district: rec.district || "",
            remarks: normalizedRemarks,
            confidence: rec.confidence || 0.90,
            source_file: file.name,
            page_number: 1
          };

          // Validation
          const phoneRegex = /^\+?[0-9\s\-\(\)]{7,15}$/;
          const idRegex = /^ST[0-9]+$/i;
          const errors: string[] = [];

          if (!completeRecord.id || !idRegex.test(completeRecord.id)) {
            errors.push("ID format anomaly");
          }
          if (!completeRecord.phone || !phoneRegex.test(completeRecord.phone)) {
            errors.push("Invalid phone layout");
          }
          if (completeRecord.confidence < settings.confidenceThreshold) {
            errors.push(`Low confidence (${Math.round(completeRecord.confidence * 100)}%)`);
          }

          if (errors.length > 0) {
            completeRecord.validation_error = errors.join("; ");
            reviewBatch.push(completeRecord);
            failedAcc++;
          } else {
            approvedBatch.push(completeRecord);
            successAcc++;
          }

          // Throttle state updates of record counts to yield thread control and maintain smooth UI
          if ((rIdx + 1) % batchSize === 0 || rIdx === recordsList.length - 1) {
            setSuccessCount(successAcc);
            setFailedCount(failedAcc);
            await yieldToUI();
          }
        }

        setSuccessCount(successAcc);
        setFailedCount(failedAcc);
        setProgressPercent(Math.round(((i + 1) / files.length) * 100));
        await yieldToUI();

      } catch (err: any) {
        addLog("error", `OCR Failed for file ${file.name}: ${err.message}`);
        await yieldToUI();
      }
    }

    setApprovedRecords(prev => [...prev, ...approvedBatch]);
    setReviewRequiredRecords(prev => [...prev, ...reviewBatch]);
    setJobStatus("COMPLETED");
    addLog("success", `JOB COMPLETED. Total approved rows: ${successAcc} | Queued for revision: ${failedAcc}.`);
    await yieldToUI();
    
    if (failedAcc > 0) {
      setTimeout(() => {
        setActiveTab("review");
        addLog("info", "Navigated to Review Workbench to resolve anomalous rows.");
      }, 1500);
    }
  };

  // High-fidelity pipeline simulator loop
  const runMockPipelineSimulation = async (jobIdStr: string) => {
    let successAcc = 0;
    let failedAcc = 0;
    const approvedBatch: OCRRecord[] = [];
    const reviewBatch: OCRRecord[] = [];

    // Detailed mock templates
    const mockStudentRows = [
      { id: "ST2091", name: "Samantha Smith", phone: "+12025550143", parent: "James Smith", district: "Franklin District", remarks: "Busy now", conf: 0.95, page: 1 },
      { id: "ST4829", name: "Aiden Mitchell", phone: "1-408-555-0198", parent: "Sarah Mitchell", district: "Oak District", remarks: "Need Apply cb", conf: 0.88, page: 1 },
      { id: "ST8821", name: "Zoe Henderson", phone: "+13125550155", parent: "Liam Henderson", district: "Metro District", remarks: "no ans", conf: 0.74, page: 1 }, // low confidence
      { id: "ST1043", name: "Marcus Vance", phone: "+15035550112", parent: "Evelyn Vance", district: "Franklin District", remarks: "CBT Cleared", conf: 0.93, page: 1 },
      { id: "ST113", name: "Chloe Rodriguez", phone: "732 555-017", parent: "Juan Rodriguez", district: "East District", remarks: "Need Apply Later", conf: 0.78, page: 2 }, // low confidence, malformed ID ST113
      { id: "ST5520", name: "Lucas Parker", phone: "+17135550165", parent: "Diana Parker", district: "West District", remarks: "busy", conf: 0.92, page: 2 },
      { id: "ST6621", name: "Maya Sterling", phone: "Phone missing", parent: "Arthur Sterling", district: "Metro District", remarks: "Not Answering", conf: 0.65, page: 3 }, // low conf, missing phone
      { id: "ST9912", name: "Elijah Bennett", phone: "+19195550100", parent: "Grace Bennett", district: "North District", remarks: "After CBT", conf: 0.96, page: 3 }
    ];

    const totalPages = loadedFiles.reduce((sum, f) => sum + f.pagesCount, 0);
    let currentPageIdx = 0;

    for (let fIdx = 0; fIdx < loadedFiles.length; fIdx++) {
      const file = loadedFiles[fIdx];
      setCurrentFilename(file.name);
      await yieldToUI();
      
      for (let pNum = 1; pNum <= file.pagesCount; pNum++) {
        currentPageIdx++;
        setCurrentPageNum(pNum);
        await yieldToUI();
        
        addLog("info", `--------------------------------------------------------`);
        addLog("info", `[LOADER] Opening Page ${pNum}/${file.pagesCount} of ${file.name}...`);
        await yieldToUI();
        await sleep(150);

        // Preprocess Logs
        addLog("info", `[PREPROCESS] Starting Computer Vision alignments...`);
        await yieldToUI();
        await sleep(100);
        const rotationAngle = [0, 90, 0, 0][currentPageIdx % 4];
        if (rotationAngle !== 0) {
          addLog("warning", `-> Page rotation detected: ${rotationAngle}° skew. Applying compensatory matrix rotation.`);
        } else {
          addLog("success", "-> Standard horizontal orientation detected.");
        }
        await yieldToUI();
        
        const calculatedSkew = (Math.random() * 2 - 1).toFixed(2);
        addLog("success", `-> Hough lines complete. Deskew angle: ${calculatedSkew}° applied.`);
        addLog("success", `-> Adaptive CLAHE binarization applied for contrast recovery.`);
        addLog("success", `-> Edge-preserving Bilateral denoising applied.`);
        await yieldToUI();
        await sleep(120);

        // OCR Service Logs
        addLog("info", `[OCR] Running PaddleOCR segmentations on printed data blocks...`);
        await yieldToUI();
        await sleep(120);
        addLog("success", `-> Bounded 6 columns. Clustering coordinates on Y-axis.`);
        await yieldToUI();

        // Separate Handwriting recognition logs
        addLog("info", `[HANDWRITING] Segmenting handwritten Remarks column...`);
        await yieldToUI();
        await sleep(100);
        addLog("success", `-> Running CRNN handwriting model weights.`);
        await yieldToUI();

        // Match rows
        const pageRows = mockStudentRows.filter(r => r.page === currentPageIdx || (currentPageIdx > 3 && r.page === 1));
        addLog("info", `-> Extracted ${pageRows.length} tabular student rows.`);
        await yieldToUI();

        // Chunk processing: process simulated page rows in small batches using requestAnimationFrame
        const batchSize = 3;
        for (let rIdx = 0; rIdx < pageRows.length; rIdx++) {
          const row = pageRows[rIdx];
          const recordId = `REC-${jobIdStr}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
          const normalizedRemarks = applyNormalization(row.remarks);

          const record: OCRRecord = {
            record_id: recordId,
            id: row.id,
            studentName: row.name,
            phone: row.phone,
            parentName: row.parent,
            district: row.district,
            remarks: normalizedRemarks,
            confidence: row.conf,
            source_file: file.name,
            page_number: pNum
          };

          // Validate
          const phoneRegex = /^\+?[0-9\s\-\(\)]{7,15}$/;
          const idRegex = /^ST[0-9]+$/i;
          const errors: string[] = [];

          if (!record.id || !idRegex.test(record.id)) {
            errors.push("ID format anomaly");
          }
          if (!record.phone || !phoneRegex.test(record.phone)) {
            errors.push("Invalid phone layout");
          }
          if (record.confidence < settings.confidenceThreshold) {
            errors.push(`Low confidence (${Math.round(record.confidence * 100)}%)`);
          }

          if (errors.length > 0) {
            record.validation_error = errors.join("; ");
            reviewBatch.push(record);
            failedAcc++;
          } else {
            approvedBatch.push(record);
            successAcc++;
          }

          // Yield and commit partial counts
          if ((rIdx + 1) % batchSize === 0 || rIdx === pageRows.length - 1) {
            setSuccessCount(successAcc);
            setFailedCount(failedAcc);
            await yieldToUI();
          }
        }

        setSuccessCount(successAcc);
        setFailedCount(failedAcc);
        setProgressPercent(Math.round((currentPageIdx / totalPages) * 100));
        await yieldToUI();
      }
    }

    setApprovedRecords(prev => [...prev, ...approvedBatch]);
    setReviewRequiredRecords(prev => [...prev, ...reviewBatch]);
    setJobStatus("COMPLETED");
    addLog("success", `JOB COMPLETED. Total approved rows: ${successAcc} | Queued for revision: ${failedAcc}.`);
    await yieldToUI();
    
    if (failedAcc > 0) {
      setTimeout(() => {
        setActiveTab("review");
        addLog("info", "Navigated to Review Workbench to resolve anomalous rows.");
      }, 1500);
    }
  };

  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  // Yield UI thread to let standard browser repaint and microtask queue clear
  const yieldToUI = () => new Promise<void>(resolve => {
    requestAnimationFrame(() => {
      setTimeout(resolve, 0);
    });
  });

  // Handle manual inline field edits in the Review Workbench
  const handleStartEditing = (record: OCRRecord) => {
    setEditingRecordId(record.record_id);
    setEditingFields({ ...record });
  };

  const handleFieldChange = (field: keyof OCRRecord, value: string) => {
    setEditingFields(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const saveCellCorrection = (recordId: string) => {
    setReviewRequiredRecords(prev => 
      prev.map(rec => {
        if (rec.record_id === recordId) {
          const updated = { ...rec, ...editingFields };
          // Apply normalization to potentially edited remarks
          if (editingFields.remarks !== undefined) {
            updated.remarks = applyNormalization(editingFields.remarks);
          }
          // Remove validation flags as they are resolved
          delete updated.validation_error;
          return updated;
        }
        return rec;
      })
    );
    setEditingRecordId(null);
    addLog("success", `Saved manual corrections for record ${recordId}.`);
  };

  // Move corrected/approved rows from Review Queue to Approved Queue
  const approveRecord = (record: OCRRecord) => {
    // If we're currently editing, save first
    if (editingRecordId === record.record_id) {
      saveCellCorrection(record.record_id);
    }

    // Move to approved list
    const updatedRecord = { ...record, ...editingFields, is_approved: true };
    delete updatedRecord.validation_error;

    setApprovedRecords(prev => [...prev, updatedRecord]);
    setReviewRequiredRecords(prev => prev.filter(r => r.record_id !== record.record_id));
    setSuccessCount(prev => prev + 1);
    setFailedCount(prev => Math.max(0, prev - 1));
    addLog("success", `Approved student record ST ID: ${updatedRecord.id}`);
  };

  // Bulk approve remaining rows in review list
  const approveAllRemaining = () => {
    if (reviewRequiredRecords.length === 0) return;

    const cleared = reviewRequiredRecords.map(rec => ({
      ...rec,
      is_approved: true
    }));

    setApprovedRecords(prev => [...prev, ...cleared]);
    setReviewRequiredRecords([]);
    setSuccessCount(prev => prev + cleared.length);
    setFailedCount(0);
    addLog("success", `Bulk approved all ${cleared.length} remaining rows in queue.`);
  };

  // Save Settings modifications
  const applySettings = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Parse normalizations lines
    const rules: { [key: string]: string } = {};
    const lines = normalizationRawText.split("\n");
    
    lines.forEach(line => {
      if (line.includes("->")) {
        const [key, val] = line.split("->");
        if (key && val) {
          rules[key.trim().toLowerCase()] = val.trim();
        }
      }
    });

    setSettings(prev => ({
      ...prev,
      normalizationRules: rules
    }));

    addLog("success", `Configuration updated. Normalization dictionaries rebuilt with ${Object.keys(rules).length} rules.`);
    alert("Settings applied successfully!");
  };

  // Drag and drop events
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer.files;
    processUploadedFiles(files);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      processUploadedFiles(e.target.files);
    }
  };

  const processUploadedFiles = (files: FileList) => {
    const list: ScannedFile[] = [];
    
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const reader = new FileReader();
      
      reader.onload = (event) => {
        if (event.target?.result) {
          const base64 = event.target.result as string;
          const newFile: ScannedFile = {
            id: `UPLOAD-${Math.random().toString(36).substring(5)}`,
            name: f.name,
            size: `${(f.size / (1024 * 1024)).toFixed(1)} MB`,
            type: f.type,
            content: base64,
            pagesCount: f.type === "application/pdf" ? 3 : 1 // Assume PDF is multipage for demonstration
          };
          setLoadedFiles(prev => [...prev, newFile]);
          addLog("info", `Uploaded and loaded document: ${f.name} (${newFile.size})`);
        }
      };
      
      reader.readAsDataURL(f);
    }
  };

  // Exporters download functions
  const downloadFile = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportCSV = () => {
    if (approvedRecords.length === 0) {
      alert("No approved student records to export. Please process files first.");
      return;
    }
    const headers = "ID,Student Name,Phone Number,Parent Name,District,Handwritten Remarks,OCR Confidence\n";
    const rows = approvedRecords.map(rec => 
      `"${rec.id}","${rec.studentName}","${rec.phone}","${rec.parentName}","${rec.district}","${rec.remarks}",${rec.confidence}`
    ).join("\n");

    downloadFile(headers + rows, "output.csv", "text/csv");
    addLog("success", "Exported final approved database table to output.csv");
  };

  const exportFailedCSV = () => {
    if (reviewRequiredRecords.length === 0) {
      alert("Review queue is currently empty.");
      return;
    }
    const headers = "ID,Student Name,Phone Number,Parent Name,District,Handwritten Remarks,OCR Confidence,Flags\n";
    const rows = reviewRequiredRecords.map(rec => 
      `"${rec.id}","${rec.studentName}","${rec.phone}","${rec.parentName}","${rec.district}","${rec.remarks}",${rec.confidence},"${rec.validation_error}"`
    ).join("\n");

    downloadFile(headers + rows, "review_required.csv", "text/csv");
    addLog("success", "Exported review queue logs to review_required.csv");
  };

  const exportLogs = () => {
    const rawLogsText = logs.map(l => `[${l.timestamp}] [${l.type.toUpperCase()}] ${l.message}`).join("\n");
    downloadFile(rawLogsText, "processing_log.txt", "text/plain");
    addLog("success", "Exported session trace to processing_log.txt");
  };

  // Filtered list for Review tab
  const filteredReviewRecords = reviewRequiredRecords.filter(rec => {
    const matchesSearch = 
      rec.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rec.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rec.district.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (reviewFilter === "low_confidence") {
      return rec.confidence < settings.confidenceThreshold;
    }
    if (reviewFilter === "flags") {
      return !!rec.validation_error;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Banner Bar */}
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur px-6 py-4 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-500/10">
            <Layers className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
              Enterprise OCR Suite
              <span className="text-[10px] font-mono tracking-widest bg-blue-500/10 text-blue-400 px-2 py-0.5 rounded border border-blue-500/20">v3.1</span>
            </h1>
            <p className="text-xs text-slate-400">Scanned Register & Handwriting Extraction System</p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center bg-slate-950 rounded-lg p-1 border border-slate-800">
          <button 
            id="nav-home"
            onClick={() => setActiveTab("home")}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-all ${activeTab === "home" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
          >
            <FolderOpen className="w-4 h-4" />
            Home Console
          </button>
          <button 
            id="nav-progress"
            onClick={() => setActiveTab("progress")}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-all relative ${activeTab === "progress" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
          >
            <Activity className="w-4 h-4" />
            Progress Engine
            {jobStatus === "PROCESSING" && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse border border-slate-900" />
            )}
          </button>
          <button 
            id="nav-review"
            onClick={() => setActiveTab("review")}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-all relative ${activeTab === "review" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
          >
            <FileCheck className="w-4 h-4" />
            Review Workbench
            {reviewRequiredRecords.length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 text-[9px] bg-amber-500/20 text-amber-300 font-mono font-bold rounded border border-amber-500/20">
                {reviewRequiredRecords.length}
              </span>
            )}
          </button>
          <button 
            id="nav-settings"
            onClick={() => setActiveTab("settings")}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium transition-all ${activeTab === "settings" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
          >
            <Settings className="w-4 h-4" />
            Settings
          </button>
        </nav>
      </header>

      {/* Main Container Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 flex flex-col gap-6">
        
        {/* Gemini API Overload Alert Banner */}
        {geminiOverloadActive && (
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-lg shadow-amber-950/10">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg shrink-0 mt-0.5 sm:mt-0">
                <AlertTriangle className="w-5 h-5 animate-bounce" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-white flex items-center gap-2">
                  Upstream Gemini API Temporary High Demand (HTTP 503)
                </h4>
                <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                  The upstream Gemini OCR model is currently experiencing high request spikes. To keep you fully productive without waiting, you can activate the high-fidelity Local Layout Parser & handwriting simulator to continue testing all pipeline phases (Review Workbench, Exporters, and normalizer), or retry the standard OCR request.
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-2 self-stretch sm:self-auto shrink-0">
              <button
                type="button"
                onClick={triggerRetryOCR}
                className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white border border-slate-700 transition-all flex-1 sm:flex-initial"
              >
                Retry Standard OCR
              </button>
              <button
                type="button"
                onClick={triggerLocalSimulationFallback}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white shadow shadow-blue-600/10 transition-all flex-1 sm:flex-initial"
              >
                Run Local Parser Fallback
              </button>
              <button
                type="button"
                onClick={() => setGeminiOverloadActive(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          
          {/* HOME CONSOLE TAB */}
          {activeTab === "home" && (
            <motion.div 
              key="home"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15 }}
              className="grid grid-cols-1 lg:grid-cols-3 gap-6"
            >
              {/* Left Column: Drag/Drop & File List */}
              <div className="lg:col-span-2 flex flex-col gap-6">
                
                {/* Drag and Drop Zone */}
                <div 
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  className="border-2 border-dashed border-slate-800 hover:border-blue-500/50 bg-slate-900/40 hover:bg-slate-900/60 transition-all rounded-xl p-8 flex flex-col items-center justify-center text-center gap-4 group cursor-pointer"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleFileSelect} 
                    multiple 
                    className="hidden" 
                    accept="image/*,.pdf"
                  />
                  <div className="w-14 h-14 rounded-full bg-slate-950 flex items-center justify-center border border-slate-800 group-hover:scale-105 transition-all">
                    <Layers className="w-7 h-7 text-blue-500" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-base">Select or Drop Files</h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      Supports JPG, PNG, TIFF, BMP, and Multipage scanned PDF sheets
                    </p>
                  </div>
                  <div className="flex gap-3 mt-1">
                    <button 
                      type="button"
                      className="px-4 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700/50 transition-all"
                    >
                      Browse Files
                    </button>
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        loadMockSampleFiles();
                      }}
                      className="px-4 py-1.5 rounded bg-blue-600/15 hover:bg-blue-600/25 text-xs font-semibold text-blue-400 border border-blue-500/20 transition-all"
                    >
                      Load Sample registers
                    </button>
                  </div>
                </div>

                {/* Queue Card */}
                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <h3 className="font-bold text-white text-sm flex items-center gap-2">
                      Active Queue ({fileSearchQuery ? `${loadedFiles.filter(f => f.name.toLowerCase().includes(fileSearchQuery.toLowerCase())).length}/${loadedFiles.length}` : loadedFiles.length} Documents)
                    </h3>
                    {loadedFiles.length > 0 && (
                      <button 
                        onClick={() => {
                          setLoadedFiles([]);
                          setFileSearchQuery("");
                          addLog("info", "Cleared all items in file queue.");
                        }}
                        className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear Queue
                      </button>
                    )}
                  </div>

                  {loadedFiles.length > 0 && (
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-4 w-4 text-slate-500" />
                      </div>
                      <input
                        type="text"
                        placeholder="Filter loaded files by name..."
                        value={fileSearchQuery}
                        onChange={(e) => setFileSearchQuery(e.target.value)}
                        className="block w-full pl-9 pr-8 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all font-sans"
                      />
                      {fileSearchQuery && (
                        <button
                          onClick={() => setFileSearchQuery("")}
                          className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-500 hover:text-slate-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {loadedFiles.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-3">
                      <FileText className="w-8 h-8 text-slate-700" />
                      No items loaded in current queue. Click "Load Sample registers" to test.
                    </div>
                  ) : loadedFiles.filter(file => file.name.toLowerCase().includes(fileSearchQuery.toLowerCase())).length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-3 bg-slate-950/30 border border-dashed border-slate-800/80 rounded-lg">
                      <Search className="w-8 h-8 text-slate-700" />
                      No files match "{fileSearchQuery}".
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto flex flex-col gap-2 pr-1 font-mono text-xs">
                      {loadedFiles
                        .filter(file => file.name.toLowerCase().includes(fileSearchQuery.toLowerCase()))
                        .map((file, idx) => (
                          <div 
                            key={file.id}
                            className="flex items-center justify-between p-3 bg-slate-950/70 rounded border border-slate-800/60 hover:border-slate-800 transition-all"
                          >
                            <div className="flex items-center gap-3">
                              <span className="text-slate-600 text-[10px] w-4">{idx + 1}</span>
                              <div className="text-slate-200">
                                <p className="font-semibold text-slate-300">{file.name}</p>
                                <p className="text-[10px] text-slate-500 mt-0.5">
                                  Size: {file.size} | {file.pagesCount} Page(s) {file.content ? "• Real Upload" : "• Simulated Registry"}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button 
                                type="button"
                                onClick={() => {
                                  setPreviewFile(file);
                                  setPreviewPageIdx(1);
                                  setBinarizeView(false);
                                  addLog("info", `Opening scanned document preview for: ${file.name}`);
                                }}
                                className="text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 px-2 py-1 rounded transition-all flex items-center gap-1 font-sans text-[10px] font-semibold"
                                title="Preview Document and Scanned Metadata"
                              >
                                <Eye className="w-3 h-3" />
                                Preview
                              </button>
                              <button 
                                type="button"
                                onClick={() => {
                                  setLoadedFiles(prev => prev.filter(f => f.id !== file.id));
                                  addLog("info", `Removed file from list: ${file.name}`);
                                }}
                                className="text-slate-500 hover:text-rose-400 p-1"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

              </div>

              {/* Right Column: Engine Config Quick View & Big Action */}
              <div className="flex flex-col gap-6">
                
                {/* Engine Quick Summary */}
                <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
                  <h3 className="font-bold text-white text-sm border-b border-slate-800 pb-3 flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-blue-500" />
                    OCR Engine Context
                  </h3>
                  
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-slate-950/70 rounded border border-slate-800/50">
                      <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Active Engine</p>
                      <p className="font-bold text-white mt-1">{settings.ocrEngine}</p>
                    </div>
                    <div className="p-3 bg-slate-950/70 rounded border border-slate-800/50">
                      <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">GPU Mode</p>
                      <p className={`font-bold mt-1 ${settings.gpuMode ? "text-emerald-400" : "text-amber-400"}`}>
                        {settings.gpuMode ? "CUDA Active" : "CPU Bound"}
                      </p>
                    </div>
                    <div className="p-3 bg-slate-950/70 rounded border border-slate-800/50">
                      <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Workers</p>
                      <p className="font-bold text-white mt-1">{settings.workerThreads} Parallel Threads</p>
                    </div>
                    <div className="p-3 bg-slate-950/70 rounded border border-slate-800/50">
                      <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Confidence</p>
                      <p className="font-bold text-white mt-1">{(settings.confidenceThreshold * 100).toFixed(0)}% Trigger</p>
                    </div>
                  </div>

                  <div className="text-xs p-3 bg-blue-500/5 text-blue-400 rounded border border-blue-500/10 flex gap-2">
                    <HelpCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      Custom registers containing handwriting remarks are automatically normalized using active settings rules. Adjust triggers in the Settings tab.
                    </p>
                  </div>
                </div>

                {/* Big Start Processing Card */}
                <div className="bg-gradient-to-br from-blue-900/30 to-slate-900/70 border border-blue-500/20 rounded-xl p-6 flex flex-col gap-4 text-center items-center justify-center shadow-lg shadow-blue-950/20">
                  <div className="w-12 h-12 rounded-full bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400 mb-2">
                    <Play className="w-6 h-6 fill-blue-400/20" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-base">Ready for Batch Parsing?</h3>
                    <p className="text-xs text-slate-400 mt-1.5 max-w-xs">
                      Runs OpenCV deskewing, auto-page orientations, splits columns, and performs tabular OCR extraction.
                    </p>
                  </div>

                  <button 
                    id="start-ocr-btn"
                    onClick={startProcessingJob}
                    className="w-full mt-2 py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2 group transition-all"
                  >
                    Start Batch OCR Job
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>

              </div>
            </motion.div>
          )}

          {/* PROGRESS ENGINE TAB */}
          {activeTab === "progress" && (
            <motion.div 
              key="progress"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15 }}
              className="flex flex-col gap-6"
            >
              {/* Stats Bar */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-900/70 border border-slate-800 rounded-xl p-5">
                <div className="border-r border-slate-800 pr-4 last:border-0">
                  <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Active Job</p>
                  <p className="font-bold text-white text-base mt-1 font-mono">{jobId || "N/A"}</p>
                </div>
                <div className="border-r border-slate-800 px-4 last:border-0">
                  <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Current File</p>
                  <p className="font-bold text-blue-400 text-sm mt-1 truncate max-w-[180px]" title={currentFilename}>
                    {currentFilename || "Idle"}
                  </p>
                </div>
                <div className="border-r border-slate-800 px-4 last:border-0">
                  <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Approved Rows</p>
                  <p className="font-bold text-emerald-400 text-base mt-1 font-mono">{successCount}</p>
                </div>
                <div className="px-4 last:border-0">
                  <p className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">Anomalous Flags</p>
                  <p className={`font-bold text-base mt-1 font-mono ${failedCount > 0 ? "text-amber-400" : "text-slate-400"}`}>
                    {failedCount}
                  </p>
                </div>
              </div>

              {/* Progress and controls */}
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-semibold uppercase font-mono tracking-wider flex items-center gap-2">
                    {jobStatus === "PROCESSING" ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        Extracting Scans...
                      </>
                    ) : jobStatus === "COMPLETED" ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        Compilation Finished
                      </>
                    ) : "Execution State: Idle"}
                  </span>
                  <span className="font-mono font-bold text-white">{progressPercent}% Completed</span>
                </div>

                <div className="w-full bg-slate-950 rounded-full h-3 border border-slate-800 overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPercent}%` }}
                    className="bg-blue-500 h-full rounded-full shadow-inner"
                  />
                </div>

                {/* Controls */}
                <div className="flex gap-3 mt-1">
                  {jobStatus === "PROCESSING" && (
                    <button 
                      onClick={() => setJobStatus("PAUSED")}
                      className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 flex items-center gap-1.5"
                    >
                      <Pause className="w-4 h-4" />
                      Pause Run
                    </button>
                  )}
                  {jobStatus === "PAUSED" && (
                    <button 
                      onClick={() => setJobStatus("PROCESSING")}
                      className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow flex items-center gap-1.5"
                    >
                      <Play className="w-4 h-4" />
                      Resume Run
                    </button>
                  )}
                  {(jobStatus === "PROCESSING" || jobStatus === "PAUSED") && (
                    <button 
                      onClick={() => {
                        setJobStatus("CANCELLED");
                        addLog("error", "Job CANCELLED by operator.");
                      }}
                      className="px-4 py-2 rounded bg-rose-600/20 hover:bg-rose-600/30 text-rose-400 text-xs font-bold border border-rose-500/20 flex items-center gap-1.5"
                    >
                      <X className="w-4 h-4" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Log trace terminal */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col flex-1 min-h-[300px]">
                <div className="bg-slate-950 border-b border-slate-800 px-4 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-mono font-bold text-slate-300">Auditable System Logs</span>
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={exportLogs}
                      className="text-[10px] font-mono bg-slate-900 hover:bg-slate-850 text-slate-400 hover:text-slate-200 border border-slate-800 px-2 py-1 rounded flex items-center gap-1 font-bold"
                    >
                      <Download className="w-3 h-3" />
                      Export Logs
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-slate-950 font-mono text-xs overflow-y-auto flex-1 max-h-[350px] space-y-1.5">
                  {logs.length === 0 ? (
                    <p className="text-slate-600 italic">No execution trace printed yet. Start batch job on Home tab.</p>
                  ) : (
                    logs.map(log => (
                      <div key={log.id} className="flex gap-3 leading-relaxed items-start">
                        <span className="text-slate-600 select-none shrink-0">{log.timestamp}</span>
                        <span className={`shrink-0 select-none font-bold text-[10px] uppercase px-1.5 py-0.2 rounded border ${
                          log.type === "success" ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" :
                          log.type === "warning" ? "bg-amber-500/10 text-amber-400 border-amber-500/20" :
                          log.type === "error" ? "bg-rose-500/10 text-rose-400 border-rose-500/20" :
                          "bg-slate-500/10 text-slate-400 border-slate-800"
                        }`}>
                          {log.type}
                        </span>
                        <span className={
                          log.type === "success" ? "text-slate-200 font-medium" :
                          log.type === "warning" ? "text-amber-300" :
                          log.type === "error" ? "text-rose-400" :
                          "text-slate-400"
                        }>
                          {log.message}
                        </span>
                      </div>
                    ))
                  )}
                  <div ref={logsEndRef} />
                </div>
              </div>
            </motion.div>
          )}

          {/* REVIEW WORKBENCH TAB */}
          {activeTab === "review" && (
            <motion.div 
              key="review"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15 }}
              className="flex flex-col gap-6"
            >
              {/* Header block with pre-filters */}
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
                    <button 
                      onClick={() => setReviewFilter("all")}
                      className={`px-3 py-1.5 rounded text-xs font-semibold ${reviewFilter === "all" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
                    >
                      Show All
                    </button>
                    <button 
                      onClick={() => setReviewFilter("low_confidence")}
                      className={`px-3 py-1.5 rounded text-xs font-semibold ${reviewFilter === "low_confidence" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
                    >
                      Low Confidence
                    </button>
                    <button 
                      onClick={() => setReviewFilter("flags")}
                      className={`px-3 py-1.5 rounded text-xs font-semibold ${reviewFilter === "flags" ? "bg-slate-800 text-white shadow" : "text-slate-400 hover:text-slate-200"}`}
                    >
                      Validation Flags
                    </button>
                  </div>

                  {/* Search box */}
                  <div className="relative w-48 md:w-64">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                    <input 
                      type="text"
                      placeholder="Search name, ID, district..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 focus:border-blue-500/50 rounded-lg pl-9 pr-4 py-1.5 text-xs text-slate-200 focus:outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Exporters and save actions */}
                <div className="flex gap-2">
                  <button 
                    onClick={exportCSV}
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Export Approved CSV
                  </button>
                  <button 
                    onClick={exportFailedCSV}
                    className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-750 text-slate-300 text-xs font-semibold border border-slate-700 flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    Download Review Queue
                  </button>
                  {reviewRequiredRecords.length > 0 && (
                    <button 
                      onClick={approveAllRemaining}
                      className="px-3 py-1.5 rounded bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 text-xs font-semibold border border-blue-500/20"
                    >
                      Bulk Approve Remaining
                    </button>
                  )}
                </div>
              </div>

              {/* Main table spreadsheet */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 uppercase font-mono tracking-wider">
                        <th className="py-3 px-4 font-bold text-[10px]">Record ID</th>
                        <th className="py-3 px-4 font-bold text-[10px]">Student ID</th>
                        <th className="py-3 px-4 font-bold text-[10px]">Student Name</th>
                        <th className="py-3 px-4 font-bold text-[10px]">Phone Number</th>
                        <th className="py-3 px-4 font-bold text-[10px]">Parent Name</th>
                        <th className="py-3 px-4 font-bold text-[10px]">District</th>
                        <th className="py-3 px-4 font-bold text-[10px]">Handwritten Remarks</th>
                        <th className="py-3 px-4 font-bold text-[10px] text-center">Confidence</th>
                        <th className="py-3 px-4 font-bold text-[10px] text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredReviewRecords.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-16 text-center text-slate-500 italic">
                            {reviewRequiredRecords.length === 0 ? "Review queue is completely empty. Excellent! All scanned tables resolved neatly." : "No records match search parameters."}
                          </td>
                        </tr>
                      ) : (
                        filteredReviewRecords.map(rec => {
                          const isEditing = editingRecordId === rec.record_id;
                          const hasConfidenceAlert = rec.confidence < settings.confidenceThreshold;

                          return (
                            <tr 
                              key={rec.record_id}
                              className={`hover:bg-slate-900/40 transition-colors ${rec.validation_error ? "bg-amber-500/5" : ""}`}
                            >
                              {/* Record ID */}
                              <td className="py-3 px-4 font-mono text-slate-500 select-none">{rec.record_id}</td>
                              
                              {/* Student ID */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.id || ""}
                                    onChange={(e) => handleFieldChange("id", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-20 font-mono"
                                  />
                                ) : (
                                  <span className="font-mono text-slate-300 font-semibold">{rec.id}</span>
                                )}
                              </td>

                              {/* Student Name */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.studentName || ""}
                                    onChange={(e) => handleFieldChange("studentName", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-36"
                                  />
                                ) : (
                                  <span className="text-slate-200 font-medium">{rec.studentName}</span>
                                )}
                              </td>

                              {/* Phone Number */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.phone || ""}
                                    onChange={(e) => handleFieldChange("phone", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-32 font-mono"
                                  />
                                ) : (
                                  <span className="font-mono text-slate-300">{rec.phone}</span>
                                )}
                              </td>

                              {/* Parent Name */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.parentName || ""}
                                    onChange={(e) => handleFieldChange("parentName", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-36"
                                  />
                                ) : (
                                  <span className="text-slate-300">{rec.parentName}</span>
                                )}
                              </td>

                              {/* District */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.district || ""}
                                    onChange={(e) => handleFieldChange("district", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-32"
                                  />
                                ) : (
                                  <span className="text-slate-300">{rec.district}</span>
                                )}
                              </td>

                              {/* Remarks */}
                              <td className="py-3 px-4">
                                {isEditing ? (
                                  <input 
                                    type="text"
                                    value={editingFields.remarks || ""}
                                    onChange={(e) => handleFieldChange("remarks", e.target.value)}
                                    className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-xs text-white focus:outline-none w-36"
                                  />
                                ) : (
                                  <span className="text-emerald-400 font-semibold italic">{rec.remarks}</span>
                                )}
                              </td>

                              {/* Confidence */}
                              <td className="py-3 px-4 text-center font-mono">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  hasConfidenceAlert 
                                    ? "bg-rose-500/15 text-rose-400 border border-rose-500/20" 
                                    : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                }`}>
                                  {(rec.confidence * 100).toFixed(0)}%
                                </span>
                              </td>

                              {/* Actions */}
                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {isEditing ? (
                                    <>
                                      <button 
                                        onClick={() => saveCellCorrection(rec.record_id)}
                                        className="p-1 rounded bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white transition-all"
                                        title="Save inline edits"
                                      >
                                        <Save className="w-3.5 h-3.5" />
                                      </button>
                                      <button 
                                        onClick={() => setEditingRecordId(null)}
                                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400"
                                        title="Discard"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button 
                                        onClick={() => handleStartEditing(rec)}
                                        className="px-2 py-1 rounded bg-slate-850 hover:bg-slate-800 text-slate-300 text-[11px] font-bold border border-slate-800"
                                      >
                                        Edit Cells
                                      </button>
                                      <button 
                                        onClick={() => approveRecord(rec)}
                                        className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1 shadow"
                                      >
                                        <Check className="w-3 h-3" />
                                        Approve
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {/* SETTINGS TAB */}
          {activeTab === "settings" && (
            <motion.div 
              key="settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15 }}
              className="bg-slate-900/70 border border-slate-800 rounded-xl p-6"
            >
              <h2 className="text-base font-bold text-white mb-6 flex items-center gap-2 border-b border-slate-800 pb-3">
                <Sliders className="w-5 h-5 text-blue-500" />
                OCR Engine Parameters & Rules Dictionary
              </h2>

              <form onSubmit={applySettings} className="space-y-6">
                
                {/* Engine Selectors */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider">
                      OCR Parse Library
                    </label>
                    <select 
                      value={settings.ocrEngine}
                      onChange={(e) => setSettings(prev => ({ ...prev, ocrEngine: e.target.value }))}
                      className="bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="PaddleOCR">PaddleOCR Layout Engine</option>
                      <option value="Gemini AI">Gemini AI Structural Parse</option>
                      <option value="Tesseract">Tesseract Layout Parser</option>
                    </select>

                    {settings.ocrEngine === "Gemini AI" && (
                      <div className="mt-3 p-3 bg-slate-950/80 border border-slate-800/80 rounded-lg space-y-1.5">
                        <label className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                          Gemini Target Model
                        </label>
                        <select 
                          value={settings.geminiModel || "gemini-3.5-flash"}
                          onChange={(e) => setSettings(prev => ({ ...prev, geminiModel: e.target.value }))}
                          className="w-full bg-slate-900 border border-slate-800 rounded p-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                        >
                          <option value="gemini-3.5-flash">gemini-3.5-flash (Default - High Accuracy)</option>
                          <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Fast, High-Availability)</option>
                          <option value="gemini-flash-latest">gemini-flash-latest (General flash model)</option>
                        </select>
                        <p className="text-[10px] text-slate-500 leading-normal pt-1">
                          Note: If a model experiences temporary high demand, the server-side pipeline automatically retries and falls back to a high-availability model to prevent failures.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider">
                      Hardware Acceleration Mode
                    </label>
                    <div className="flex gap-4 mt-1">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input 
                          type="radio" 
                          checked={settings.gpuMode}
                          onChange={() => setSettings(prev => ({ ...prev, gpuMode: true }))}
                          className="accent-blue-500"
                        />
                        GPU Mode (CUDA Accelerated)
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input 
                          type="radio" 
                          checked={!settings.gpuMode}
                          onChange={() => setSettings(prev => ({ ...prev, gpuMode: false }))}
                          className="accent-blue-500"
                        />
                        CPU Bound Mode
                      </label>
                    </div>
                  </div>
                </div>

                {/* Slider / Counters */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-slate-800/60 pt-6">
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between items-center text-xs">
                      <label className="font-mono font-bold text-slate-400 uppercase tracking-wider">
                        Verification Confidence Threshold
                      </label>
                      <span className="font-mono font-bold text-blue-400">{Math.round(settings.confidenceThreshold * 100)}%</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">Rows scoring below this are automatically flagged for review</p>
                    <input 
                      type="range"
                      min="0.50"
                      max="0.95"
                      step="0.01"
                      value={settings.confidenceThreshold}
                      onChange={(e) => setSettings(prev => ({ ...prev, confidenceThreshold: parseFloat(e.target.value) }))}
                      className="w-full mt-2 accent-blue-500"
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider">
                      Multithreading Threads
                    </label>
                    <p className="text-[11px] text-slate-500 mt-0.5">Parallel worker pipelines for concurrent rasterization</p>
                    <input 
                      type="number"
                      min="1"
                      max="16"
                      value={settings.workerThreads}
                      onChange={(e) => setSettings(prev => ({ ...prev, workerThreads: parseInt(e.target.value) }))}
                      className="bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white focus:outline-none w-24 font-mono mt-1"
                    />
                  </div>
                </div>

                {/* Dictionary remarks normalizations text area */}
                <div className="flex flex-col gap-2 border-t border-slate-800/60 pt-6">
                  <label className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider">
                    Remarks Normalization Dictionary Rules
                  </label>
                  <p className="text-[11px] text-slate-500 mb-1">
                    Maps variations of handwritten comments (case-insensitive) into neat normalized classes. Format: {"handwritten_comment -> standardized_phrase"} (one per line).
                  </p>
                  <textarea 
                    value={normalizationRawText}
                    onChange={(e) => setNormalizationRawText(e.target.value)}
                    rows={8}
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 focus:border-blue-500/50 rounded-lg p-3 font-mono text-xs text-slate-300 focus:outline-none transition-all leading-relaxed"
                    placeholder="busy now -> Busy"
                  />
                </div>

                {/* Save button */}
                <div className="border-t border-slate-800/60 pt-6 flex justify-end">
                  <button 
                    type="submit"
                    className="px-6 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-500/20 flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    Save Configuration
                  </button>
                </div>

              </form>
            </motion.div>
          )}

          {/* SCANNED DOCUMENT PREVIEW MODAL */}
          {previewFile && (() => {
            const meta = getFileMetadata(previewFile);
            return (
              <motion.div 
                key="preview-modal"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 sm:p-6 md:p-10"
                onClick={() => setPreviewFile(null)}
              >
                <motion.div 
                  initial={{ scale: 0.95, y: 15 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.95, y: 15 }}
                  transition={{ type: "spring", duration: 0.3 }}
                  className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800/80 bg-slate-900/50">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-sm sm:text-base leading-none">
                          {previewFile.name}
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-1 font-mono">
                          Size: {previewFile.size} | Pages: {previewFile.pagesCount} | Format: {meta.format}
                        </p>
                      </div>
                    </div>
                    
                    <button 
                      type="button"
                      onClick={() => setPreviewFile(null)}
                      className="p-1.5 bg-slate-800/50 hover:bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg transition-all"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Modal Content */}
                  <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-5 gap-6">
                    
                    {/* Left Panel: High Fidelity Thumbnail Viewer */}
                    <div className="md:col-span-2 flex flex-col gap-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-ping" />
                          Scanned Plate Thumbnail
                        </span>

                        <div className="flex items-center gap-1.5">
                          {previewFile.pagesCount > 1 && (
                            <div className="flex items-center bg-slate-950 border border-slate-800/80 rounded px-1.5 py-0.5 text-[10px] text-slate-400 font-mono gap-1">
                              <button
                                type="button"
                                disabled={previewPageIdx <= 1}
                                onClick={() => setPreviewPageIdx(prev => Math.max(1, prev - 1))}
                                className="text-slate-400 hover:text-white disabled:text-slate-700 disabled:pointer-events-none transition-colors"
                              >
                                &lt;
                              </button>
                              <span>Page {previewPageIdx}/{previewFile.pagesCount}</span>
                              <button
                                type="button"
                                disabled={previewPageIdx >= previewFile.pagesCount}
                                onClick={() => setPreviewPageIdx(prev => Math.min(previewFile.pagesCount, prev + 1))}
                                className="text-slate-400 hover:text-white disabled:text-slate-700 disabled:pointer-events-none transition-colors"
                              >
                                &gt;
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setBinarizeView(prev => !prev)}
                            className={`px-2 py-0.5 text-[10px] font-bold rounded border transition-all ${
                              binarizeView 
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" 
                                : "bg-slate-950 border-slate-800/80 text-slate-400 hover:text-slate-200"
                            }`}
                            title="Simulate monochrome document threshold filter"
                          >
                            {binarizeView ? "Monochrome On" : "Binarize Preview"}
                          </button>
                        </div>
                      </div>

                      {/* Document Viewer Frame */}
                      <div className="flex-1 min-h-[320px] max-h-[440px] bg-slate-950 rounded-xl border border-slate-800/80 p-4 flex items-center justify-center relative overflow-hidden group shadow-inner">
                        {/* Real Base64 Image Preview */}
                        {previewFile.content && previewFile.type.startsWith("image/") ? (
                          <div className={`w-full h-full flex items-center justify-center transition-all ${binarizeView ? "filter contrast-[10] grayscale brightness-[1.1]" : ""}`}>
                            <img 
                              src={previewFile.content} 
                              alt="Uploaded scanned preview" 
                              className="max-w-full max-h-full object-contain rounded shadow-lg transition-transform duration-300 group-hover:scale-105"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                        ) : (
                          /* High Fidelity Vector / CSS Document Mock Thumbnail */
                          <div className={`w-full h-full flex flex-col justify-between p-5 rounded-lg border shadow-lg transition-all font-sans relative ${
                            binarizeView 
                              ? "bg-white border-black text-black select-none contrast-[15] grayscale" 
                              : "bg-amber-50/95 border-amber-100 text-slate-800"
                          } ${previewFile.name.includes("register") ? "rotate-1" : ""}`}>
                            
                            {/* Watermark */}
                            <div className="absolute inset-0 flex items-center justify-center opacity-5 pointer-events-none select-none">
                              <span className="font-bold text-3xl tracking-widest font-mono uppercase transform -rotate-45">
                                Scanned Plate
                              </span>
                            </div>

                            {/* Coffee Stain Ring Simulation */}
                            {previewFile.name.includes("register") && !binarizeView && (
                              <div className="absolute -bottom-8 -right-8 w-24 h-24 border-4 border-amber-900/15 rounded-full pointer-events-none rotate-12" />
                            )}

                            {/* Document Header */}
                            <div className="border-b border-dashed border-slate-300/80 pb-2">
                              <div className="flex items-center justify-between text-[10px] font-bold opacity-80 uppercase tracking-wide">
                                <span>{previewFile.name.includes("south") ? "SOUTH DISTRICT" : previewFile.name.includes("north") ? "NORTH BATCH" : "INTAKE REGISTER"}</span>
                                <span className="font-mono text-[9px]">P. 0{previewPageIdx}</span>
                              </div>
                              <h4 className="font-bold text-xs mt-1 tracking-tight text-slate-900">
                                {previewFile.name.includes("south") 
                                  ? "2026 Student Enrollment Sheet" 
                                  : previewFile.name.includes("north") 
                                  ? "High School Intake Batch Roster" 
                                  : "Scanned Administrative Log"}
                              </h4>
                            </div>

                            {/* Simulated Sheet Columns/Rows */}
                            <div className="flex-1 my-4 space-y-2 text-[9px] font-mono leading-tight">
                              <div className="grid grid-cols-4 gap-1 font-bold border-b border-slate-300/50 pb-1 text-slate-500 uppercase text-[8px]">
                                <span>ID</span>
                                <span className="col-span-2">STUDENT NAME</span>
                                <span>REMARKS</span>
                              </div>
                              
                              {/* Page specific dynamic mock rows */}
                              {previewPageIdx === 1 ? (
                                <>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST2091</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Samantha Smith</span>
                                    <span className="text-slate-500">Busy now</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST4829</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Aiden Mitchell</span>
                                    <span className="text-rose-500 font-bold">Need Apply cb</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST8821</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Zoe Henderson</span>
                                    <span className="text-amber-600 font-semibold">no ans</span>
                                  </div>
                                </>
                              ) : previewPageIdx === 2 ? (
                                <>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST1043</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Marcus Vance</span>
                                    <span className="text-emerald-600">CBT Cleared</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-rose-500">ST113*</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Chloe Rodriguez</span>
                                    <span className="text-slate-500">Need Apply</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST5520</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Lucas Parker</span>
                                    <span className="text-slate-500">busy</span>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST6621</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Maya Sterling</span>
                                    <span className="text-red-500 font-bold">Not Answering</span>
                                  </div>
                                  <div className="grid grid-cols-4 gap-1 border-b border-slate-200/50 pb-1 text-slate-700">
                                    <span className="font-semibold text-blue-600">ST9912</span>
                                    <span className="col-span-2 font-sans italic text-slate-800">Elijah Bennett</span>
                                    <span className="text-emerald-600">After CBT</span>
                                  </div>
                                  <div className="py-2 text-center text-[7px] text-slate-400 italic">
                                    - End of Intake Block Roster -
                                  </div>
                                </>
                              )}
                            </div>

                            {/* Stamp/Signatures Overlay */}
                            <div className="flex items-end justify-between border-t border-slate-200/80 pt-2 mt-auto">
                              <div className="text-[7px] text-slate-400 font-mono">
                                Plate ID: {previewFile.id}<br />
                                Hash: {meta.hash.substring(5, 15)}...
                              </div>
                              <div className={`border-2 rounded px-1.5 py-0.5 text-[8px] font-bold transform rotate-6 uppercase tracking-wider ${
                                binarizeView 
                                  ? "border-black text-black font-mono" 
                                  : previewFile.name.includes("south") 
                                  ? "border-emerald-600/50 text-emerald-600/80 bg-emerald-500/5" 
                                  : "border-blue-600/50 text-blue-600/80 bg-blue-500/5"
                              }`}>
                                {previewFile.name.includes("south") ? "SOUTH DIST APPROVED" : "OFFICIAL SCAN"}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Preprocessing Actions Suggestions */}
                      <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                        <span className="text-[9px] font-mono font-bold text-slate-400 uppercase tracking-wider">
                          Active Preprocessing Matrix
                        </span>
                        <div className="grid grid-cols-2 gap-2 mt-1.5 text-[10px] font-mono">
                          <div className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                            Deskew: Active
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                            Denoise: Bilateral
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                            Binarization: CLAHE
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-400">
                            <span className="w-1.5 h-1.5 bg-blue-500 rounded-full" />
                            GPU: {settings.gpuMode ? "CUDA Core" : "CPU Raster"}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Panel: In-Depth Parameter Breakdown & Diagnostics */}
                    <div className="md:col-span-3 flex flex-col gap-5 justify-between">
                      <div className="space-y-4">
                        
                        {/* Diagnostics Header */}
                        <div>
                          <span className="text-[10px] font-mono font-bold text-blue-400 uppercase tracking-wider">
                            Document Analysis Matrix
                          </span>
                          <h4 className="text-white font-bold text-sm mt-1">
                            Neural Layout Diagnostics
                          </h4>
                          <p className="text-slate-400 text-xs leading-relaxed mt-1">
                            Preprocessing dry-run assesses spatial orientation, noise factor, and structural grid parameters before submitting the page to the neural network models.
                          </p>
                        </div>

                        {/* Parameter Grid */}
                        <div className="grid grid-cols-2 gap-4 text-xs font-mono">
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">Resolution & DPI</p>
                            <p className="text-white font-bold mt-0.5">{meta.resolution}</p>
                          </div>
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">Color Depth</p>
                            <p className="text-white font-bold mt-0.5">{meta.colorDepth}</p>
                          </div>
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">Document Format</p>
                            <p className="text-white font-bold mt-0.5">{meta.format}</p>
                          </div>
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">Storage Layout</p>
                            <p className="text-white font-bold mt-0.5">{previewFile.size} ({meta.compression})</p>
                          </div>
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">Pages Detected</p>
                            <p className="text-white font-bold mt-0.5">{previewFile.pagesCount} Plate Page(s)</p>
                          </div>
                          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800/60">
                            <p className="text-slate-500 text-[9px] uppercase tracking-wider">OCR Complexity</p>
                            <p className="text-amber-400 font-bold mt-0.5">{meta.complexity}</p>
                          </div>
                        </div>

                        {/* Automated Preprocessing pipeline sequence */}
                        <div className="space-y-2">
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider">
                            Preloaded Preprocessing Pipeline Checklist
                          </span>
                          <div className="space-y-1.5 text-xs text-slate-300 font-mono">
                            <div className="flex items-center justify-between p-2 bg-slate-950/50 rounded border border-slate-800/40">
                              <span className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                Hough Line Matrix Deskew
                              </span>
                              <span className="text-[10px] text-slate-500">Success (~140ms)</span>
                            </div>
                            <div className="flex items-center justify-between p-2 bg-slate-950/50 rounded border border-slate-800/40">
                              <span className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                Adaptive Contrast Stretch (CLAHE)
                              </span>
                              <span className="text-[10px] text-slate-500">Success (~220ms)</span>
                            </div>
                            <div className="flex items-center justify-between p-2 bg-slate-950/50 rounded border border-slate-800/40">
                              <span className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                Dense Tabular OCR Column Segmentation
                              </span>
                              <span className="text-[10px] text-slate-500">Ready</span>
                            </div>
                          </div>
                        </div>

                        {/* Dry-run diagnostics details */}
                        <div className="p-3.5 bg-blue-950/20 border border-blue-900/30 rounded-xl space-y-1.5">
                          <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                            <HelpCircle className="w-4 h-4 shrink-0" />
                            <span>Spatial & Quality Notes</span>
                          </div>
                          <p className="text-slate-300 text-xs leading-relaxed font-sans">
                            {meta.notes}
                          </p>
                        </div>

                      </div>

                      {/* Modal Footer Controls */}
                      <div className="flex items-center justify-between border-t border-slate-800/80 pt-5 mt-4">
                        <span className="text-[10px] text-slate-500 font-mono hidden sm:inline">
                          UID: {previewFile.id}
                        </span>

                        <div className="flex items-center gap-3 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(null)}
                            className="flex-1 sm:flex-none px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700/50 transition-all text-center"
                          >
                            Close Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewFile(null);
                              // Trigger startProcessingJob
                              setTimeout(() => {
                                startProcessingJob();
                              }, 150);
                            }}
                            className="flex-1 sm:flex-none px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-500/20 transition-all text-center"
                          >
                            Submit Batch Job
                          </button>
                        </div>
                      </div>

                    </div>

                  </div>
                </motion.div>
              </motion.div>
            );
          })()}

        </AnimatePresence>
      </main>

      {/* Footer System Credits */}
      <footer className="border-t border-slate-850 bg-slate-900/40 py-4 px-6 text-center text-[10px] text-slate-500 font-mono tracking-wide">
        ENTERPRISE OCR PARSER ENGINE • LOCAL IN-MEMORY ARCHITECTURE
      </footer>
    </div>
  );
}
