"""
Module: exporter
Description: Handles output formatting for CSV, Excel (XLSX), text log compilation, 
             and segregation of failed and review-required records.
"""
import os
import csv
import pandas as pd
from typing import List, Dict, Any

class DataExporter:
    def __init__(self, output_dir: str = "ocr_output"):
        self.output_dir = output_dir
        os.makedirs(self.output_dir, exist_ok=True)
        
        # Paths
        self.approved_csv_path = os.path.join(self.output_dir, "output.csv")
        self.approved_xlsx_path = os.path.join(self.output_dir, "output.xlsx")
        self.failed_csv_path = os.path.join(self.output_dir, "failed_records.csv")
        self.review_csv_path = os.path.join(self.output_dir, "review_required.csv")
        self.audit_log_path = os.path.join(self.output_dir, "processing_log.txt")

    def append_log(self, message: str) -> None:
        """Writes an audit message to processing_log.txt."""
        from datetime import datetime
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        try:
            with open(self.audit_log_path, 'a', encoding='utf-8') as f:
                f.write(f"[{timestamp}] {message}\n")
        except Exception as e:
            print(f"Log write error: {e}")

    def save_approved_records(self, records: List[Dict[str, Any]]) -> None:
        """Saves approved records to both final CSV and Excel worksheets."""
        if not records:
            return
            
        df = pd.DataFrame(records)
        # Standard columns ordering
        cols_order = [
            "id", "studentName", "phone", "parentName", "district", 
            "remarks", "confidence"
        ]
        # Filter existing columns
        cols = [c for c in cols_order if c in df.columns]
        df = df[cols]
        
        # Rename to capital headers for professional delivery
        friendly_names = {
            "id": "ID",
            "studentName": "Student Name",
            "phone": "Phone Number",
            "parentName": "Parent Name",
            "district": "District",
            "remarks": "Handwritten Remarks",
            "confidence": "OCR Confidence"
        }
        df_friendly = df.rename(columns=friendly_names)
        
        try:
            # Save CSV
            df_friendly.to_csv(self.approved_csv_path, index=False, encoding='utf-8')
            
            # Save Excel
            with pd.ExcelWriter(self.approved_xlsx_path, engine='openpyxl') as writer:
                df_friendly.to_excel(writer, sheet_name="Approved Students", index=False)
                
                # Apply custom styles to column headers using openpyxl directly
                workbook = writer.book
                worksheet = writer.sheets["Approved Students"]
                from openpyxl.styles import Font, PatternFill, Alignment
                
                header_font = Font(name="Segoe UI", size=11, bold=True, color="FFFFFF")
                header_fill = PatternFill(start_color="1F4E79", end_color="1F4E79", fill_type="solid")
                align_center = Alignment(horizontal="center", vertical="center")
                
                for col_idx in range(1, len(df_friendly.columns) + 1):
                    cell = worksheet.cell(row=1, column=col_idx)
                    cell.font = header_font
                    cell.fill = header_fill
                    cell.alignment = align_center
                
                # Auto-adjust column widths
                for col in worksheet.columns:
                    max_len = max(len(str(cell.value or '')) for cell in col)
                    col_letter = col[0].column_letter
                    worksheet.column_dimensions[col_letter].width = max(max_len + 3, 12)
                    
            self.append_log(f"Exported {len(records)} approved records to output files.")
        except Exception as e:
            self.append_log(f"Export execution failed: {e}")
            raise e

    def save_review_required_records(self, records: List[Dict[str, Any]]) -> None:
        """Saves records failing validation or with low confidence to review_required.csv."""
        if not records:
            # If no review required, empty/remove old file
            if os.path.exists(self.review_csv_path):
                try:
                    os.remove(self.review_csv_path)
                except:
                    pass
            return
            
        df = pd.DataFrame(records)
        df.to_csv(self.review_csv_path, index=False, encoding='utf-8')
        self.append_log(f"Logged {len(records)} records requiring human inspection to {self.review_csv_path}")

    def save_failed_files_log(self, failures: List[Dict[str, Any]]) -> None:
        """Saves broken images or corrupt PDF errors to failed_records.csv."""
        if not failures:
            if os.path.exists(self.failed_csv_path):
                try:
                    os.remove(self.failed_csv_path)
                except:
                    pass
            return
            
        df = pd.DataFrame(failures)
        df.to_csv(self.failed_csv_path, index=False, encoding='utf-8')
        self.append_log(f"Logged {len(failures)} processing file errors to {self.failed_csv_path}")
