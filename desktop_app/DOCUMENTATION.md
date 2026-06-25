# Enterprise Bulk OCR Processor: Technical Documentation Suite

This document serves as the comprehensive engineering handbook for the **Enterprise Bulk OCR Document Processing System**. It incorporates all 10 specifications required for modern enterprise-grade deployments.

---

## 1. SOFTWARE REQUIREMENTS SPECIFICATION (SRS)

### 1.1 Introduction & Goals
The objective of this application is to process, pre-process, extract, normalize, and approve tabular data from thousands of low-quality, skewed, printed, and handwritten documents (such as student intake forms, census lists, and registers).

### 1.2 Functional Scope
*   **Multi-Format Loader**: Supports `JPG`, `JPEG`, `PNG`, `TIFF`, `BMP`, and multi-page/single-page `PDF`.
*   **Computer Vision Pipeline**: Real-time OpenCV orientation correction (0/90/180/270), text-line deskewing (-45° to +45°), CLAHE contrast equalization, and bilateral noise filtration.
*   **Tabular OCR Segmentation**: Structural column grouping based on horizontal bounding coordinates, matching printed student identifiers with corresponding handwritten remarks columns.
*   **Editable Review Queues**: Local SQLite cache stores records flagged as low-confidence or format-anomalous, providing an interactive, searchable workbench for human verification.
*   **Configurable Normalization Rules**: Regex and case-insensitive maps to standardize handwritten comment loops (e.g., "no ans" -> "Not Answering").
*   **Dual-Format Exporters**: Automated output generation to Microsoft Excel (`.xlsx`) with stylized headers and column widths, clean `.csv`, error logs, and verification reports.

### 1.3 Non-Functional Requirements
*   **Throughput**: Multithreaded execution capable of processing 5,000+ pages consecutively in a headless queue.
*   **Robustness**: Silent failure recoveries. Corrupted pages or missing cells are recorded in a separate `failed_records.csv` file; processing of subsequent files in the queue continues uninterrupted.
*   **Offline Security**: No external network requirement; OpenCV, PaddleOCR, and SQLite execute purely in-memory on local hosts to prevent student identity data leakage.

---

## 2. HIGH-LEVEL DESIGN (HLD)

### 2.1 System Context
The desktop application acts as a standalone client running locally on the operator's Windows PC.

```
+-------------------------------------------------------------+
|                     Windows Desktop Client                   |
|                                                             |
|   +------------------+                   +--------------+   |
|   |   PySide6 UI     | <===============> |  Background  |   |
|   |  (Qt main loop)  |   Signals/Slots   |  Worker QThread|   |
|   +------------------+                   +--------------+   |
|            ^                                     |          |
|            | CRUD                                | Writes   |
|            v                                     v          |
|   +------------------+                   +--------------+   |
|   | Local SQLite Cache|                  | Final Excel  |   |
|   | (ocr_history.db) |                  | & CSV Output |   |
|   +------------------+                   +--------------+   |
+-------------------------------------------------------------+
```

### 2.2 Component Architecture
The system consists of three distinct modules:
1.  **Frontend Interface (PySide6)**: Houses the multi-tab layout (Home, Progress Engine, Review Workbench, Settings).
2.  **OCR Processing Engine**: Handles coordinate rasterization, OpenCV image manipulation, and text alignment coordinates.
3.  **Data Management Layer**: Holds SQLite state engines, normalization translators, formatting exporters, and audit files.

---

## 3. LOW-LEVEL DESIGN (LLD)

### 3.1 Layout Extraction & Horizontal Column Segmentation
The core table parser maps OCR text bounding coordinates (`[x_min, y_min, x_max, y_max]`) into standard database columns:
1.  **Row Clustering**: Text coordinates are sorted vertically. Boxes within a $30\text{px}$ threshold on the Y-axis are grouped into a single tabular row.
2.  **Horizontal Projection**: Grouped text segments are sorted horizontally and classified using horizontal percentages of the total image width:
    *   **Student ID** ($0\% \rightarrow 15\%$ width)
    *   **Student Name** ($15\% \rightarrow 35\%$ width)
    *   **Phone Number** ($35\% \rightarrow 50\%$ width)
    *   **Parent Name** ($50\% \rightarrow 70\%$ width)
    *   **District** ($70\% \rightarrow 85\%$ width)
    *   **Handwritten Remarks** ($85\% \rightarrow 100\%$ width)

---

## 4. DATABASE/SCHEMA DESIGN

The system uses a lightweight local SQLite database (`ocr_history.db`) to log history and buffer records awaiting manual verification.

### 4.1 Table: `jobs`
Tracks individual batch processing sessions.
*   `job_id` (TEXT PRIMARY KEY): Unique run ID.
*   `started_at` (TEXT): Timestamp of start.
*   `completed_at` (TEXT): Timestamp of completion.
*   `total_files` (INTEGER): Total count in queue.
*   `success_count` (INTEGER): Cleanly exported rows.
*   `failed_count` (INTEGER): Rows routed to Review Workbench.
*   `status` (TEXT): 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'.

### 4.2 Table: `extracted_records`
Holds row data flagged for manual verification before exporting.
*   `record_id` (TEXT PRIMARY KEY): UUID.
*   `job_id` (TEXT): Foreign key referencing `jobs.job_id`.
*   `student_id` (TEXT): Extracted ID.
*   `student_name` (TEXT): Extracted name.
*   `phone` (TEXT): Extracted phone.
*   `parent_name` (TEXT): Extracted parent name.
*   `district` (TEXT): Extracted district.
*   `remarks` (TEXT): Extracted and normalized handwriting remark.
*   `confidence` (REAL): Calculated row confidence.
*   `source_file` (TEXT): Filename.
*   `page_number` (INTEGER): Page number.
*   `review_status` (TEXT): 'PENDING', 'APPROVED'.

---

## 5. API / MODULE DOCUMENTATION

| Module | Core Classes | Key Methods | Description |
| :--- | :--- | :--- | :--- |
| **`config`** | `AppConfig` | `load_config()`, `save_config()`, `init_db()` | Manages configuration files, database setup, and user settings. |
| **`image_preprocessor`** | `ImagePreprocessor` | `deskew()`, `enhance_contrast()`, `preprocess_pipeline()` | Performs OpenCV operations like rotation, deskewing, and noise reduction. |
| **`pdf_processor`** | `PDFProcessor` | `render_page()`, `stream_pages()` | Converts PDF pages into images using PyMuPDF (fitz). |
| **`ocr_service`** | `OCRService` | `perform_ocr()`, `extract_table_rows()` | Interface for PaddleOCR; groups text coordinates into rows. |
| **`normalizer`** | `RemarksNormalizer` | `normalize()` | Maps handwritten comments to standardized phrases. |
| **`validator`** | `RecordValidator` | `validate_record()` | Validates fields and flags records for manual review. |
| **`review_manager`** | `ReviewQueueManager` | `insert_for_review()`, `get_pending_records()` | Manages SQLite transactions for flagged records. |
| **`exporter`** | `DataExporter` | `save_approved_records()`, `append_log()` | Exports records to styled Excel, CSV, and logs. |

---

## 6. SEQUENCE DIAGRAM

This diagram shows the flow of data when an operator triggers a batch OCR job.

```mermaid
sequenceDiagram
    autonumber
    actor User as Operator (UI)
    participant WT as Background Worker Thread
    participant IP as Image Preprocessor
    participant OCR as OCR Service (PaddleOCR)
    participant VAL as Validator
    participant RM as SQLite Cache (ReviewManager)
    participant EXP as Exporter

    User->>WT: Click "Start Batch Processing"
    activate WT
    loop For each File in Batch
        WT->>IP: Load & Run OpenCV preprocessors
        IP-->>WT: Return deskewed and enhanced image
        WT->>OCR: Run page OCR & row layout clustering
        OCR-->>WT: Return grouped table rows
        loop For each Row in Page
            WT->>VAL: Validate fields and confidence
            alt Row is Valid (High Confidence)
                VAL-->>WT: Return Valid
                WT->>EXP: Save to Approved Buffer
            else Row is Flagged (Low Confidence or Format Anomaly)
                VAL-->>WT: Return Invalid (Error Message)
                WT->>RM: Cache in SQLite (review_status = 'PENDING')
            end
        end
        WT-->>User: Emit progress percentage, success, and review counts
    end
    WT->>EXP: Write output.xlsx & output.csv
    WT-->>User: Trigger Completed Signal (Open Review Workbench Tab)
    deactivate WT
```

---

## 7. CLASS DIAGRAM

```mermaid
classDiagram
    class AppConfig {
        +dict settings
        +str db_path
        +load_config() Dict
        +save_config(settings) None
        +init_db() None
    }

    class ImagePreprocessor {
        +correct_orientation(image) tuple
        +deskew(image) tuple
        +enhance_contrast(image) ndarray
        +denoise_and_sharpen(image) ndarray
        +preprocess_pipeline(path) tuple
    }

    class PDFProcessor {
        +int dpi
        +get_page_count(path) int
        +render_page(path, num) ndarray
        +stream_pages(path) generator
    }

    class OCRService {
        +bool use_gpu
        +str lang
        +init_engine() None
        +perform_ocr(image) list
        +extract_table_rows(results, width) list
    }

    class RemarksNormalizer {
        +dict rules
        +normalize(text) str
    }

    class RecordValidator {
        +float confidence_threshold
        +validate_record(record) tuple
    }

    class ReviewQueueManager {
        +str db_path
        +insert_for_review(job_id, record, file, page, reason) None
        +get_pending_records(job_id) list
        +update_and_approve_record(rec_id, fields) None
    }

    class DataExporter {
        +str output_dir
        +save_approved_records(records) None
        +save_review_required_records(records) None
        +append_log(message) None
    }

    OCRDesktopApp --> AppConfig
    OCRDesktopApp --> DataExporter
    OCRDesktopApp --> ReviewQueueManager
    OCRWorkerThread --> ImagePreprocessor
    OCRWorkerThread --> PDFProcessor
    OCRWorkerThread --> OCRService
    OCRWorkerThread --> RemarksNormalizer
    OCRWorkerThread --> RecordValidator
```

---

## 8. END-TO-END WORKFLOW

1.  **File Loading**: The operator loads folder/scanned images. The app checks file permissions.
2.  **Queueing**: Files are queued in an asynchronous thread.
3.  **Preprocessing**: Page orientations and skews are corrected using OpenCV.
4.  **OCR**: Tabular text and handwritten remarks are extracted and mapped to database columns.
5.  **Validation**: High-confidence, valid rows are exported directly to output files. Low-confidence or invalid rows are cached in SQLite.
6.  **Review**: The operator edits and approves flagged records in the review tab.
7.  **Final Export**: Approved records are written to styled Excel sheets, CSV, and logs.

---

## 9. PRODUCTION DEPLOYMENT GUIDE

### 9.1 Prerequisites
*   Windows 10 / 11 (64-bit)
*   Python 3.12 (64-bit)
*   (Optional) NVIDIA CUDA Toolkit 11.8 & cuDNN if hardware GPU acceleration is required.

### 9.2 Installing Dependencies
Open a Command Prompt or PowerShell in the codebase directory and install dependencies:
```cmd
pip install PySide6 opencv-python paddlepaddle-gpu paddleocr pymupdf pandas openpyxl pyinstaller
```

### 9.3 Compiling via PyInstaller
To compile the Python files into a single, standalone Windows `.exe` executable:
```cmd
pyinstaller --noconfirm --onedir --windowed --add-data "ocr_config.json;." --name "BulkOCRProcessor" app.py
```
This produces a standalone executable under `/dist/BulkOCRProcessor/BulkOCRProcessor.exe`.

---

## 10. MAINTENANCE GUIDE

### 10.1 Troubleshooting Guide
*   **Failed to import paddleocr / C++ Redistributable Error**: Install the [Visual C++ Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe) package.
*   **GPU not utilized**: Run `import paddle; paddle.utils.run_check()` to check CUDA/cuDNN configuration.
*   **Database locked**: Close any active database browser windows on `ocr_history.db`.

### 10.2 Retraining the Handwriting Model
To improve OCR accuracy for handwritten remarks, you can retrain the model with custom datasets:
1.  Use the [PaddleOCR Annotation Tool](https://github.com/PaddlePaddle/PaddleOCR) to label handwritten text.
2.  Export the labels to fine-tune the MobileNetV3 handwriting recognition model.
3.  Replace the default weights in the application with your fine-tuned model file paths.
