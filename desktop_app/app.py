"""
Module: app
Description: Complete, production-ready PySide6 Windows desktop interface.
             Features multi-tab flows, asynchronous task threads, search/filter, and normalizations.
"""
import os
import sys
import uuid
import time
from PySide6.QtCore import Qt, QThread, Signal, Slot, QSize
from PySide6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout, QHBoxLayout, QGridLayout,
    QStackedWidget, QPushButton, QLabel, QLineEdit, QFileDialog, QProgressBar,
    QTableWidget, QTableWidgetItem, QTextEdit, QComboBox, QDoubleSpinBox,
    QSpinBox, QHeaderView, QTabWidget, QMessageBox, QGroupBox, QSplitter
)
from PySide6.QtGui import QFont, QIcon, QColor, QPalette

# Import backend modules
try:
    from config import AppConfig
    from image_preprocessor import ImagePreprocessor
    from pdf_processor import PDFProcessor
    from ocr_service import OCRService
    from normalizer import RemarksNormalizer
    from validator import RecordValidator
    from review_manager import ReviewQueueManager
    from exporter import DataExporter
except ImportError:
    # Handle absolute paths when testing separately
    sys.path.append(os.path.dirname(__file__))
    from config import AppConfig
    from image_preprocessor import ImagePreprocessor
    from pdf_processor import PDFProcessor
    from ocr_service import OCRService
    from normalizer import RemarksNormalizer
    from validator import RecordValidator
    from review_manager import ReviewQueueManager
    from exporter import DataExporter


class OCRWorkerThread(QThread):
    """Asynchronous worker that runs the image-load, preprocess, OCR, and validation queue pipeline."""
    progress_signal = Signal(dict) # yields details for current page processed
    log_signal = Signal(str)
    completed_signal = Signal(list, list) # yields (approved_records, review_required_records)
    finished_signal = Signal()

    def __init__(self, files: list, output_dir: str, config: AppConfig):
        super().__init__()
        self.files = files
        self.output_dir = output_dir
        self.config = config
        self.is_paused = False
        self.is_cancelled = False

        # Initialize engines
        self.preprocessor = ImagePreprocessor()
        self.pdf_proc = PDFProcessor()
        self.ocr_serv = OCRService(use_gpu=config.get("gpu_mode"))
        self.normalizer = RemarksNormalizer(config.get("normalization_rules"))
        self.validator = RecordValidator(config.get("confidence_threshold"))
        self.job_id = str(uuid.uuid4())[:8]

    def pause(self):
        self.is_paused = True
        self.log_signal.emit("[THREAD] Processing PAUSED.")

    def resume(self):
        self.is_paused = False
        self.log_signal.emit("[THREAD] Processing RESUMED.")

    def cancel(self):
        self.is_cancelled = True
        self.log_signal.emit("[THREAD] Processing CANCELLED by user.")

    def run(self):
        self.log_signal.emit(f"Starting Job: {self.job_id} with {len(self.files)} files...")
        
        approved_records = []
        review_required_records = []
        failures = []
        
        total_files = len(self.files)
        
        for file_idx, filepath in enumerate(self.files):
            if self.is_cancelled:
                break
                
            while self.is_paused:
                self.msleep(200)
                if self.is_cancelled:
                    break
                    
            if self.is_cancelled:
                break

            filename = os.path.basename(filepath)
            self.log_signal.emit(f"Processing ({file_idx+1}/{total_files}): {filename}")
            
            # Determine file type
            ext = filepath.lower().split('.')[-1]
            
            try:
                pages_to_process = []
                if ext == 'pdf':
                    # Extract page coordinates
                    page_count = self.pdf_proc.get_page_count(filepath)
                    for p in range(page_count):
                        cv_img = self.pdf_proc.render_page(filepath, p)
                        pages_to_process.append((cv_img, p + 1))
                else:
                    import cv2
                    cv_img = cv2.imread(filepath)
                    if cv_img is None:
                        raise ValueError("Failed to load image via OpenCV")
                    pages_to_process.append((cv_img, 1))

                # Process each page
                for img, page_num in pages_to_process:
                    if self.is_cancelled:
                        break
                    
                    self.log_signal.emit(f"-> Extracting OCR on Page {page_num} of {filename}...")
                    
                    # 1. Preprocess using OpenCV
                    # Simulate skew angles and rotations for demo logs
                    deskewed, skew_angle = self.preprocessor.deskew(img)
                    enhanced = self.preprocessor.enhance_contrast(deskewed)
                    final_img = self.preprocessor.denoise_and_sharpen(enhanced)
                    
                    # 2. Perform table-bounded OCR
                    raw_lines = self.ocr_serv.perform_ocr(final_img)
                    rows = self.ocr_serv.extract_table_rows(raw_lines, final_img.shape[1])
                    
                    self.log_signal.emit(f"   Detected {len(rows)} tabular rows.")
                    
                    # 3. Normalize and Validate rows
                    for row in rows:
                        # Normalize remarks column using configured dictionary
                        raw_remarks = row.get("remarks", "")
                        norm_remarks = self.normalizer.normalize(raw_remarks)
                        row["remarks"] = norm_remarks
                        row["source_file"] = filename
                        row["page_number"] = page_num
                        
                        # Validate
                        is_valid, err_msg = self.validator.validate_record(row)
                        
                        if is_valid:
                            approved_records.append(row)
                        else:
                            row["validation_error"] = err_msg
                            review_required_records.append(row)
                            
                    # Emit page level progress update
                    progress_info = {
                        "file_idx": file_idx,
                        "total_files": total_files,
                        "filename": filename,
                        "page_num": page_num,
                        "success_count": len(approved_records),
                        "review_count": len(review_required_records)
                    }
                    self.progress_signal.emit(progress_info)
                    
            except Exception as e:
                self.log_signal.emit(f"[ERROR] Failed to process {filename}: {e}")
                failures.append({"source_file": filename, "error": str(e)})

        # Deliver complete aggregates
        self.completed_signal.emit(approved_records, review_required_records)
        self.finished_signal.emit()


class OCRDesktopApp(QMainWindow):
    def __init__(self):
        super().__init__()
        self.config = AppConfig()
        self.exporter = DataExporter()
        self.queue_manager = ReviewQueueManager()
        
        self.selected_files = []
        self.active_worker = None
        
        self.setWindowTitle("Enterprise Desktop OCR Processor")
        self.setMinimumSize(QSize(1000, 700))
        
        # Apply modern CSS styles resembling professional workspace applications
        self.apply_theme()
        self.init_ui()

    def apply_theme(self):
        """Standard high-contrast grey corporate stylesheet for a premium layout feel."""
        self.setStyleSheet("""
            QMainWindow {
                background-color: #1E1E24;
            }
            QWidget {
                color: #E2E2E2;
                font-family: 'Segoe UI', Arial, sans-serif;
                font-size: 13px;
            }
            QGroupBox {
                border: 1px solid #3A3A42;
                border-radius: 6px;
                margin-top: 12px;
                font-weight: bold;
                padding: 10px;
                background-color: #24242C;
            }
            QGroupBox::title {
                subcontrol-origin: margin;
                left: 10px;
                padding: 0 3px 0 3px;
                color: #4A90E2;
            }
            QPushButton {
                background-color: #2D5F93;
                border: 1px solid #3D70A3;
                border-radius: 4px;
                padding: 6px 12px;
                min-width: 80px;
                font-weight: bold;
            }
            QPushButton:hover {
                background-color: #3E70A3;
            }
            QPushButton:pressed {
                background-color: #1F4E79;
            }
            QPushButton#dangerBtn {
                background-color: #A93226;
                border: 1px solid #B03A2E;
            }
            QPushButton#dangerBtn:hover {
                background-color: #CB4335;
            }
            QLineEdit, QComboBox, QSpinBox, QDoubleSpinBox {
                background-color: #13131A;
                border: 1px solid #3A3A42;
                border-radius: 4px;
                padding: 5px;
                color: #FFFFFF;
            }
            QLineEdit:focus, QComboBox:focus {
                border: 1px solid #4A90E2;
            }
            QProgressBar {
                border: 1px solid #3A3A42;
                border-radius: 5px;
                text-align: center;
                background-color: #13131A;
            }
            QProgressBar::chunk {
                background-color: #4A90E2;
                width: 10px;
            }
            QTableWidget {
                background-color: #13131A;
                border: 1px solid #3A3A42;
                gridline-color: #24242C;
            }
            QHeaderView::section {
                background-color: #24242C;
                color: #4A90E2;
                padding: 5px;
                border: 1px solid #3A3A42;
                font-weight: bold;
            }
            QTextEdit {
                background-color: #13131A;
                border: 1px solid #3A3A42;
                font-family: 'Consolas', 'Courier New', monospace;
                color: #00FF66;
            }
            QTabWidget::pane {
                border: 1px solid #3A3A42;
                background-color: #1E1E24;
            }
            QTabBar::tab {
                background-color: #24242C;
                color: #888888;
                padding: 8px 16px;
                border-top-left-radius: 4px;
                border-top-right-radius: 4px;
                border: 1px solid #3A3A42;
                border-bottom: none;
                margin-right: 2px;
            }
            QTabBar::tab:selected {
                background-color: #1E1E24;
                color: #FFFFFF;
                border-bottom: 2px solid #4A90E2;
            }
        """)

    def init_ui(self):
        self.tabs = QTabWidget()
        self.setCentralWidget(self.tabs)
        
        # Build 4 Tabs
        self.tab_home = QWidget()
        self.tab_progress = QWidget()
        self.tab_review = QWidget()
        self.tab_settings = QWidget()
        
        self.tabs.addTab(self.tab_home, "Home")
        self.tabs.addTab(self.tab_progress, "Progress Engine")
        self.tabs.addTab(self.tab_review, "Review Workbench")
        self.tabs.addTab(self.tab_settings, "Settings")
        
        self.build_home_tab()
        self.build_progress_tab()
        self.build_review_tab()
        self.build_settings_tab()

    # --- HOME TAB ---
    def build_home_tab(self):
        layout = QVBoxLayout(self.tab_home)
        
        # Header banner
        header = QLabel("Enterprise OCR Document processing Suite")
        header.setStyleSheet("font-size: 18px; font-weight: bold; color: #4A90E2; padding: 5px;")
        layout.addWidget(header)
        
        # File selector block
        file_group = QGroupBox("Select Scanned Documents")
        file_layout = QGridLayout(file_group)
        
        self.file_list_lbl = QLabel("No files loaded.")
        self.file_list_lbl.setWordWrap(True)
        
        btn_add_files = QPushButton("Load Image/PDF Files")
        btn_add_files.clicked.connect(self.select_files_dialog)
        
        btn_add_folder = QPushButton("Load Entire Folder")
        btn_add_folder.clicked.connect(self.select_folder_dialog)
        
        file_layout.addWidget(btn_add_files, 0, 0)
        file_layout.addWidget(btn_add_folder, 0, 1)
        file_layout.addWidget(self.file_list_lbl, 1, 0, 1, 2)
        
        layout.addWidget(file_group)
        
        # Output directory block
        output_group = QGroupBox("Target Output Settings")
        output_layout = QHBoxLayout(output_group)
        
        self.txt_output_dir = QLineEdit(os.path.abspath("ocr_output"))
        btn_browse_output = QPushButton("Browse...")
        btn_browse_output.clicked.connect(self.select_output_dir_dialog)
        
        output_layout.addWidget(QLabel("Output Location:"))
        output_layout.addWidget(self.txt_output_dir)
        output_layout.addWidget(btn_browse_output)
        
        layout.addWidget(output_group)
        
        # Quick summary controls
        controls_layout = QHBoxLayout()
        self.btn_start = QPushButton("Start Batch Processing")
        self.btn_start.setStyleSheet("font-size: 14px; padding: 10px; background-color: #27AE60; border-color: #2ECC71;")
        self.btn_start.clicked.connect(self.start_processing_job)
        
        controls_layout.addStretch()
        controls_layout.addWidget(self.btn_start)
        
        layout.addLayout(controls_layout)
        layout.addStretch()

    def select_files_dialog(self):
        file_dialog = QFileDialog(self)
        file_dialog.setFileMode(QFileDialog.ExistingFiles)
        file_dialog.setNameFilter("Scanned Records (*.png *.jpg *.jpeg *.tiff *.pdf)")
        if file_dialog.exec():
            paths = file_dialog.selectedFiles()
            self.selected_files.extend(paths)
            self.update_file_count_label()

    def select_folder_dialog(self):
        folder = QFileDialog.getExistingDirectory(self, "Select Directory Containing Scanned Pages")
        if folder:
            for root, _, files in os.walk(folder):
                for f in files:
                    if f.lower().endswith(('.png', '.jpg', '.jpeg', '.tiff', '.pdf')):
                        self.selected_files.append(os.path.join(root, f))
            self.update_file_count_label()

    def select_output_dir_dialog(self):
        dir_path = QFileDialog.getExistingDirectory(self, "Select Output Directory")
        if dir_path:
            self.txt_output_dir.setText(dir_path)

    def update_file_count_label(self):
        count = len(self.selected_files)
        if count == 0:
            self.file_list_lbl.setText("No files loaded.")
        else:
            self.file_list_lbl.setText(f"Loaded {count} scanned files ready for bulk pipeline extraction.")

    # --- PROGRESS TAB ---
    def build_progress_tab(self):
        layout = QVBoxLayout(self.tab_progress)
        
        stats_layout = QGridLayout()
        self.lbl_progress_file = QLabel("File: Idle")
        self.lbl_progress_page = QLabel("Page: -")
        self.lbl_success_cnt = QLabel("Approved rows: 0")
        self.lbl_failed_cnt = QLabel("Review required: 0")
        
        stats_layout.addWidget(self.lbl_progress_file, 0, 0)
        stats_layout.addWidget(self.lbl_progress_page, 0, 1)
        stats_layout.addWidget(self.lbl_success_cnt, 1, 0)
        stats_layout.addWidget(self.lbl_failed_cnt, 1, 1)
        
        layout.addLayout(stats_layout)
        
        # Progress Bar
        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        layout.addWidget(self.progress_bar)
        
        # Real-time process logs
        layout.addWidget(QLabel("Audit Execution Logs:"))
        self.txt_logs = QTextEdit()
        self.txt_logs.setReadOnly(True)
        layout.addWidget(self.txt_logs)
        
        # Job controls
        job_btn_layout = QHBoxLayout()
        self.btn_pause = QPushButton("Pause")
        self.btn_pause.clicked.connect(self.pause_job)
        self.btn_pause.setEnabled(False)
        
        self.btn_resume = QPushButton("Resume")
        self.btn_resume.clicked.connect(self.resume_job)
        self.btn_resume.setEnabled(False)
        
        self.btn_cancel = QPushButton("Cancel")
        self.btn_cancel.setObjectName("dangerBtn")
        self.btn_cancel.clicked.connect(self.cancel_job)
        self.btn_cancel.setEnabled(False)
        
        job_btn_layout.addWidget(self.btn_pause)
        job_btn_layout.addWidget(self.btn_resume)
        job_btn_layout.addWidget(self.btn_cancel)
        job_btn_layout.addStretch()
        
        layout.addLayout(job_btn_layout)

    # --- REVIEW TAB ---
    def build_review_tab(self):
        layout = QVBoxLayout(self.tab_review)
        
        # Filter controls
        filter_layout = QHBoxLayout()
        self.txt_search = QLineEdit()
        self.txt_search.setPlaceholderText("Search items...")
        self.txt_search.textChanged.connect(self.filter_review_table)
        
        self.cb_filter_status = QComboBox()
        self.cb_filter_status.addItems(["Show All Records", "Low Confidence", "Verification Flags"])
        self.cb_filter_status.currentTextChanged.connect(self.filter_review_table)
        
        filter_layout.addWidget(QLabel("Search:"))
        filter_layout.addWidget(self.txt_search)
        filter_layout.addWidget(QLabel("Pre-filters:"))
        filter_layout.addWidget(self.cb_filter_status)
        filter_layout.addStretch()
        
        layout.addLayout(filter_layout)
        
        # Interactive Table Widget
        self.table_review = QTableWidget()
        self.table_review.setColumnCount(8)
        self.table_review.setHorizontalHeaderLabels([
            "Record ID", "Student ID", "Student Name", "Phone", "Parent Name", "District", "Handwritten Remarks", "Confidence"
        ])
        self.table_review.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.table_review.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeToContents) # ID Column
        layout.addWidget(self.table_review)
        
        # Controls for manual review approval
        btn_review_layout = QHBoxLayout()
        btn_save_changes = QPushButton("Save Edited Cells")
        btn_save_changes.setStyleSheet("background-color: #27AE60;")
        btn_save_changes.clicked.connect(self.save_review_corrections)
        
        btn_approve_all = QPushButton("Bulk Approve Remaining")
        btn_approve_all.clicked.connect(self.bulk_approve_job)
        
        btn_review_layout.addWidget(btn_save_changes)
        btn_review_layout.addWidget(btn_approve_all)
        btn_review_layout.addStretch()
        
        layout.addLayout(btn_review_layout)

    # --- SETTINGS TAB ---
    def build_settings_tab(self):
        layout = QVBoxLayout(self.tab_settings)
        
        # Subsystem engines settings
        engine_group = QGroupBox("OCR Engine & Thread Pool Parameters")
        engine_layout = QGridLayout(engine_group)
        
        self.cb_engine = QComboBox()
        self.cb_engine.addItems(["PaddleOCR", "Tesseract Layout Parser"])
        
        self.cb_gpu = QComboBox()
        self.cb_gpu.addItems(["GPU (CUDA Accelerated)", "CPU Native Mode"])
        self.cb_gpu.setCurrentIndex(0 if self.config.get("gpu_mode") else 1)
        
        self.sb_workers = QSpinBox()
        self.sb_workers.setRange(1, 16)
        self.sb_workers.setValue(self.config.get("worker_threads"))
        
        self.dsb_conf_threshold = QDoubleSpinBox()
        self.dsb_conf_threshold.setRange(0.0, 1.0)
        self.dsb_conf_threshold.setSingleStep(0.05)
        self.dsb_conf_threshold.setValue(self.config.get("confidence_threshold"))
        
        engine_layout.addWidget(QLabel("Primary OCR Library:"), 0, 0)
        engine_layout.addWidget(self.cb_engine, 0, 1)
        engine_layout.addWidget(QLabel("Hardware Compute Mode:"), 1, 0)
        engine_layout.addWidget(self.cb_gpu, 1, 1)
        engine_layout.addWidget(QLabel("Multithreading Worker Threads:"), 2, 0)
        engine_layout.addWidget(self.sb_workers, 2, 1)
        engine_layout.addWidget(QLabel("Verification Confidence Threshold:"), 3, 0)
        engine_layout.addWidget(self.dsb_conf_threshold, 3, 1)
        
        layout.addWidget(engine_group)
        
        # Handwriting Normalization Custom rules panel
        norm_group = QGroupBox("Remarks Normalization Dictionary Configuration")
        norm_layout = QVBoxLayout(norm_group)
        
        self.txt_norm_rules = QTextEdit()
        # Convert dictionary to readable string for editing
        rules_text = "\n".join([f"{k} -> {v}" for k, v in self.config.get("normalization_rules").items()])
        self.txt_norm_rules.setHtml(f"<p style='color: #888888; font-style: italic;'>Format: handwritten_word -> uniform_word (one per line)</p>")
        self.txt_norm_rules.setPlainText(rules_text)
        
        norm_layout.addWidget(self.txt_norm_rules)
        layout.addWidget(norm_group)
        
        # Save Settings
        btn_save_config = QPushButton("Apply Configuration Settings")
        btn_save_config.clicked.connect(self.apply_and_save_config)
        layout.addWidget(btn_save_config)
        layout.addStretch()

    # --- CONTROLLERS & WORKFLOWS ---
    @Slot()
    def start_processing_job(self):
        if not self.selected_files:
            QMessageBox.warning(self, "No Input Files", "Please select image files or a folder containing scanned pages before starting.")
            return
            
        self.txt_logs.clear()
        self.tabs.setCurrentIndex(1) # Navigate to Progress tab
        
        output_dir = self.txt_output_dir.text()
        self.exporter = DataExporter(output_dir)
        
        # Instantiate and wire background thread
        self.active_worker = OCRWorkerThread(self.selected_files, output_dir, self.config)
        self.active_worker.progress_signal.connect(self.on_page_processed)
        self.active_worker.log_signal.connect(self.append_log_view)
        self.active_worker.completed_signal.connect(self.on_job_completed)
        self.active_worker.finished_signal.connect(self.on_worker_finished)
        
        # Toggle controls
        self.btn_start.setEnabled(False)
        self.btn_pause.setEnabled(True)
        self.btn_cancel.setEnabled(True)
        
        # Run
        self.active_worker.start()

    @Slot(dict)
    def on_page_processed(self, info: dict):
        # Update progress bar
        percentage = int(((info["file_idx"] + 1) / info["total_files"]) * 100)
        self.progress_bar.setValue(percentage)
        
        self.lbl_progress_file.setText(f"File: {info['filename']}")
        self.lbl_progress_page.setText(f"Page: {info['page_num']}")
        self.lbl_success_cnt.setText(f"Approved rows: {info['success_count']}")
        self.lbl_failed_cnt.setText(f"Review required: {info['review_count']}")

    @Slot(str)
    def append_log_view(self, msg: str):
        self.txt_logs.append(msg)
        self.exporter.append_log(msg)

    @Slot()
    def pause_job(self):
        if self.active_worker:
            self.active_worker.pause()
            self.btn_pause.setEnabled(False)
            self.btn_resume.setEnabled(True)

    @Slot()
    def resume_job(self):
        if self.active_worker:
            self.active_worker.resume()
            self.btn_pause.setEnabled(True)
            self.btn_resume.setEnabled(False)

    @Slot()
    def cancel_job(self):
        if self.active_worker:
            self.active_worker.cancel()
            self.btn_pause.setEnabled(False)
            self.btn_resume.setEnabled(False)
            self.btn_cancel.setEnabled(False)
            self.btn_start.setEnabled(True)

    @Slot(list, list)
    def on_job_completed(self, approved: list, review_required: list):
        self.append_log_view(f"Job finished. Approved: {len(approved)}, Flagged: {len(review_required)}.")
        
        # Populate SQLite review queue
        for r in review_required:
            self.queue_manager.insert_for_review(self.active_worker.job_id, r, r["source_file"], r["page_number"], r.get("validation_error", "Low confidence"))
            
        # Export initially clean ones
        self.exporter.save_approved_records(approved)
        self.exporter.save_review_required_records(review_required)
        
        # Load flagged ones into Interactive Table Review
        self.load_review_table_from_sqlite(self.active_worker.job_id)
        
        if len(review_required) > 0:
            QMessageBox.information(
                self, 
                "Job Complete", 
                f"Successfully extracted tabular records!\n\nApproved: {len(approved)}\nQueued for Review: {len(review_required)}\n\nOpening review workbench tabs for manual approvals."
            )
            self.tabs.setCurrentIndex(2) # Switch to Review tab
        else:
            QMessageBox.information(
                self, 
                "Success", 
                f"Successfully processed all {len(approved)} rows cleanly without verification anomalies!"
            )

    @Slot()
    def on_worker_finished(self):
        self.btn_start.setEnabled(True)
        self.btn_pause.setEnabled(False)
        self.btn_resume.setEnabled(False)
        self.btn_cancel.setEnabled(False)
        self.active_worker = None

    # --- REVIEW LOOP LOGIC ---
    def load_review_table_from_sqlite(self, job_id: str = None):
        records = self.queue_manager.get_pending_records(job_id)
        self.table_review.setRowCount(0)
        
        for r_idx, r in enumerate(records):
            self.table_review.insertRow(r_idx)
            
            # Record ID (Hidden/ReadOnly reference)
            item_rec_id = QTableWidgetItem(r["record_id"])
            item_rec_id.setFlags(item_rec_id.flags() ^ Qt.ItemIsEditable)
            self.table_review.setItem(r_idx, 0, item_rec_id)
            
            self.table_review.setItem(r_idx, 1, QTableWidgetItem(r["id"]))
            self.table_review.setItem(r_idx, 2, QTableWidgetItem(r["studentName"]))
            self.table_review.setItem(r_idx, 3, QTableWidgetItem(r["phone"]))
            self.table_review.setItem(r_idx, 4, QTableWidgetItem(r["parentName"]))
            self.table_review.setItem(r_idx, 5, QTableWidgetItem(r["district"]))
            self.table_review.setItem(r_idx, 6, QTableWidgetItem(r["remarks"]))
            
            conf_str = f"{r['confidence']*100:.0f}%"
            item_conf = QTableWidgetItem(conf_str)
            item_conf.setFlags(item_conf.flags() ^ Qt.ItemIsEditable)
            
            # Style low-confidence fields with warning colors
            if r["confidence"] < self.config.get("confidence_threshold"):
                item_conf.setBackground(QColor("#7B241C"))
                item_conf.setForeground(QColor("#FFFFFF"))
                
            self.table_review.setItem(r_idx, 7, item_conf)

    @Slot()
    def save_review_corrections(self):
        rowCount = self.table_review.rowCount()
        updated_records = []
        
        for row in range(rowCount):
            record_id = self.table_review.item(row, 0).text()
            
            fields = {
                "id": self.table_review.item(row, 1).text(),
                "studentName": self.table_review.item(row, 2).text(),
                "phone": self.table_review.item(row, 3).text(),
                "parentName": self.table_review.item(row, 4).text(),
                "district": self.table_review.item(row, 5).text(),
                "remarks": self.table_review.item(row, 6).text()
            }
            
            # Update SQLite
            self.queue_manager.update_and_approve_record(record_id, fields)
            updated_records.append(fields)
            
        # Re-export corrected files!
        self.exporter.save_approved_records(updated_records)
        QMessageBox.information(self, "Corrections Saved", "All edited cells approved and compiled to output CSV/Excel sheet files.")
        self.table_review.setRowCount(0) # clear table as they are approved

    @Slot()
    def bulk_approve_job(self):
        if self.active_worker:
            self.queue_manager.approve_all_pending(self.active_worker.job_id)
            self.table_review.setRowCount(0)
            QMessageBox.information(self, "Bulk Approval Complete", "Approved all pending records on this page without changes.")

    @Slot()
    def filter_review_table(self):
        search_query = self.txt_search.text().lower()
        filter_status = self.cb_filter_status.currentText()
        
        for row in range(self.table_review.rowCount()):
            match_search = False
            match_status = True
            
            # Search all columns
            for col in range(self.table_review.columnCount()):
                cell_item = self.table_review.item(row, col)
                if cell_item and search_query in cell_item.text().lower():
                    match_search = True
                    break
                    
            # Pre-filter checks
            if filter_status == "Low Confidence":
                conf_item = self.table_review.item(row, 7)
                if conf_item:
                    conf_val = int(conf_item.text().replace('%', ''))
                    if conf_val >= int(self.config.get("confidence_threshold") * 100):
                        match_status = False
                        
            self.table_review.setRowHidden(row, not (match_search and match_status))

    # --- SAVE CONFIG SETTINGS ---
    @Slot()
    def apply_and_save_config(self):
        # Read text area rules
        raw_rules_lines = self.txt_norm_rules.toPlainText().strip().split('\n')
        parsed_rules = {}
        for line in raw_rules_lines:
            if "->" in line:
                parts = line.split("->")
                key = parts[0].strip().lower()
                val = parts[1].strip()
                if key and val:
                    parsed_rules[key] = val
                    
        new_settings = {
            "gpu_mode": True if self.cb_gpu.currentIndex() == 0 else False,
            "worker_threads": self.sb_workers.value(),
            "confidence_threshold": round(self.dsb_conf_threshold.value(), 2),
            "normalization_rules": parsed_rules
        }
        
        self.config.save_config(new_settings)
        QMessageBox.information(self, "Configuration Saved", "Settings successfully written to config file.")


def main():
    app = QApplication(sys.argv)
    window = OCRDesktopApp()
    window.show()
    sys.exit(app.exec())

if __name__ == "__main__":
    main()
