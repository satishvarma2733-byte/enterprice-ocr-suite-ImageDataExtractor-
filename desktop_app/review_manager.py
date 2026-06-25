"""
Module: review_manager
Description: Controls SQLite transaction states for records queued in human review loops.
"""
import uuid
import sqlite3
from typing import List, Dict, Any

class ReviewQueueManager:
    def __init__(self, db_path: str = "ocr_history.db"):
        self.db_path = db_path

    def insert_for_review(self, job_id: str, record: Dict[str, Any], source_file: str, page_num: int, reason: str) -> None:
        """Inserts a flagged record into SQLite database with PENDING status."""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        
        record_id = str(uuid.uuid4())
        cursor.execute('''
            INSERT INTO extracted_records (
                record_id, job_id, student_id, student_name, phone, 
                parent_name, district, remarks, confidence, source_file, 
                page_number, review_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            record_id, job_id, record.get("id"), record.get("studentName"), record.get("phone"),
            record.get("parentName"), record.get("district"), record.get("remarks"), 
            record.get("confidence"), source_file, page_num, 'PENDING'
        ))
        conn.commit()
        conn.close()

    def get_pending_records(self, job_id: str = None) -> List[Dict[str, Any]]:
        """Retrieves all pending records requiring manual revision."""
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        
        if job_id:
            cursor.execute('''
                SELECT * FROM extracted_records 
                WHERE review_status = 'PENDING' AND job_id = ?
            ''', (job_id,))
        else:
            cursor.execute('''
                SELECT * FROM extracted_records 
                WHERE review_status = 'PENDING'
            ''')
            
        rows = cursor.fetchall()
        conn.close()
        
        records = []
        for r in rows:
            records.append({
                "record_id": r["record_id"],
                "id": r["student_id"],
                "studentName": r["student_name"],
                "phone": r["phone"],
                "parentName": r["parent_name"],
                "district": r["district"],
                "remarks": r["remarks"],
                "confidence": r["confidence"],
                "source_file": r["source_file"],
                "page_number": r["page_number"]
            })
        return records

    def update_and_approve_record(self, record_id: str, updated_fields: Dict[str, Any]) -> None:
        """Updates edited text values and changes review status to APPROVED in SQLite."""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        
        cursor.execute('''
            UPDATE extracted_records
            SET student_id = ?,
                student_name = ?,
                phone = ?,
                parent_name = ?,
                district = ?,
                remarks = ?,
                review_status = 'APPROVED'
            WHERE record_id = ?
        ''', (
            updated_fields.get("id"),
            updated_fields.get("studentName"),
            updated_fields.get("phone"),
            updated_fields.get("parentName"),
            updated_fields.get("district"),
            updated_fields.get("remarks"),
            record_id
        ))
        conn.commit()
        conn.close()

    def approve_all_pending(self, job_id: str) -> None:
        """Helper to bulk approve all remaining pending records in a job."""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        cursor.execute('''
            UPDATE extracted_records
            SET review_status = 'APPROVED'
            WHERE job_id = ? AND review_status = 'PENDING'
        ''', (job_id,))
        conn.commit()
        conn.close()
