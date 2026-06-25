"""
Module: config
Description: Enterprise configuration manager, normalization rules, and job tracking setup.
"""
import os
import json
import sqlite3
from typing import Dict, Any

class AppConfig:
    def __init__(self, config_path: str = "ocr_config.json"):
        self.config_path = config_path
        self.db_path = "ocr_history.db"
        
        # Default configuration
        self.defaults = {
            "ocr_engine": "PaddleOCR",
            "gpu_mode": True,
            "confidence_threshold": 0.82,
            "worker_threads": 4,
            "output_format": "XLSX",
            "theme": "Corporate Dark",
            "normalization_rules": {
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
        }
        self.settings = self.load_config()
        self.init_db()

    def load_config(self) -> Dict[str, Any]:
        if os.path.exists(self.config_path):
            try:
                with open(self.config_path, 'r', encoding='utf-8') as f:
                    user_settings = json.load(f)
                    # Merge with defaults
                    merged = self.defaults.copy()
                    merged.update(user_settings)
                    return merged
            except Exception as e:
                print(f"Error loading config file: {e}. Using defaults.")
        return self.defaults.copy()

    def save_config(self, settings: Dict[str, Any] = None) -> None:
        if settings:
            self.settings.update(settings)
        try:
            with open(self.config_path, 'w', encoding='utf-8') as f:
                json.dump(self.settings, f, indent=4, ensure_safe_to_write=True)
        except Exception as e:
            print(f"Failed to save configuration: {e}")

    def init_db(self) -> None:
        """Initializes an SQLite database for job history, resume logs, and cache persistence."""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        
        # Table to track jobs
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS jobs (
                job_id TEXT PRIMARY KEY,
                started_at TEXT,
                completed_at TEXT,
                total_files INTEGER,
                success_count INTEGER,
                failed_count INTEGER,
                status TEXT
            )
        ''')
        
        # Table to track file processing statuses (for resume-on-interruption capability)
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS processed_files (
                job_id TEXT,
                file_path TEXT,
                page_number INTEGER,
                status TEXT,
                processed_at TEXT,
                PRIMARY KEY (job_id, file_path, page_number)
            )
        ''')
        
        # Table for storing temporary extracted records prior to final review approval
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS extracted_records (
                record_id TEXT PRIMARY KEY,
                job_id TEXT,
                student_id TEXT,
                student_name TEXT,
                phone TEXT,
                parent_name TEXT,
                district TEXT,
                remarks TEXT,
                confidence REAL,
                source_file TEXT,
                page_number INTEGER,
                review_status TEXT DEFAULT 'PENDING'
            )
        ''')
        
        conn.commit()
        conn.close()

    def get(self, key: str) -> Any:
        return self.settings.get(key, self.defaults.get(key))
