"""
Module: validator
Description: Checks the integrity of extracted records against logical schemas.
             Identifies empty fields, invalid phone formats, and tags records for review.
"""
import re
from typing import Dict, Any, Tuple

class RecordValidator:
    def __init__(self, confidence_threshold: float = 0.82):
        self.confidence_threshold = confidence_threshold
        # Regex for matching standard phone characters (allows digits, spaces, plus, dashes, parentheses)
        self.phone_regex = re.compile(r'^\+?[0-9\s\-\(\)]{7,15}$')
        self.id_regex = re.compile(r'^ST[0-9]+$', re.IGNORECASE)

    def validate_record(self, record: Dict[str, Any]) -> Tuple[bool, str]:
        """
        Validates structure of extracted student records.
        Returns: (is_valid, validation_error_message)
        """
        errors = []
        
        # Check for empty essential fields
        if not record.get("id"):
            errors.append("Student ID is empty")
        elif not self.id_regex.match(record["id"]):
            errors.append(f"Format anomaly in ID: '{record['id']}'")
            
        if not record.get("studentName"):
            errors.append("Student Name is empty")
            
        # Validate phone
        phone_val = record.get("phone", "")
        if not phone_val:
            errors.append("Phone Number is empty")
        elif not self.phone_regex.match(phone_val):
            errors.append(f"Invalid phone format: '{phone_val}'")
            
        if not record.get("parentName"):
            errors.append("Parent Name is empty")
            
        if not record.get("district"):
            errors.append("District is empty")
            
        # OCR Confidence limit check
        conf = record.get("confidence", 1.0)
        if conf < self.confidence_threshold:
            errors.append(f"Low OCR confidence: {conf*100:.0f}% (Threshold: {self.confidence_threshold*100:.0f}%)")
            
        if errors:
            return False, "; ".join(errors)
            
        return True, "Valid"
