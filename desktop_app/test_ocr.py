"""
Test Suite: test_ocr.py
Description: Exhaustive Unit and Integration tests for the OCR document processing pipeline.
             Covers normalization, skew calculations, validation anomalies, and file structures.
"""
import os
import unittest
import numpy as np

# Import desktop modules
from config import AppConfig
from normalizer import RemarksNormalizer
from validator import RecordValidator
from image_preprocessor import ImagePreprocessor
from exporter import DataExporter

class TestOCRNormalization(unittest.TestCase):
    def setUp(self):
        self.config = AppConfig()
        self.normalizer = RemarksNormalizer(self.config.get("normalization_rules"))

    def test_not_answering_rules(self):
        """Verifies that various handwritten remarks map correctly to 'Not Answering'."""
        self.assertEqual(self.normalizer.normalize("Not Ans"), "Not Answering")
        self.assertEqual(self.normalizer.normalize("no ans"), "Not Answering")
        self.assertEqual(self.normalizer.normalize("not answering"), "Not Answering")

    def test_need_apply_rules(self):
        """Verifies that variations of 'Need Apply' are properly normalized."""
        self.assertEqual(self.normalizer.normalize("Need Apply"), "Need Apply")
        self.assertEqual(self.normalizer.normalize("Need Apply cb"), "Need Apply")
        self.assertEqual(self.normalizer.normalize("Need Apply Later"), "Need Apply")

    def test_busy_rules(self):
        """Verifies that busy remarks resolve neatly."""
        self.assertEqual(self.normalizer.normalize("busy"), "Busy")
        self.assertEqual(self.normalizer.normalize("Busy now"), "Busy")

    def test_cbt_rules(self):
        """Verifies that CBT (Computer Based Test) statuses normalize perfectly."""
        self.assertEqual(self.normalizer.normalize("After CBT"), "After CBT")
        self.assertEqual(self.normalizer.normalize("CBT Cleared"), "After CBT")

    def test_fallback_capitalization(self):
        """Checks that non-matching custom remarks fallback to cleaned Title Case."""
        self.assertEqual(self.normalizer.normalize("called parent twice"), "Called Parent Twice")


class TestRecordValidator(unittest.TestCase):
    def setUp(self):
        self.validator = RecordValidator(confidence_threshold=0.82)

    def test_valid_record(self):
        """Tests logical checking on a perfectly formatted tabular row."""
        record = {
            "id": "ST1029",
            "studentName": "Alex Peterson",
            "phone": "+14085550198",
            "parentName": "John Peterson",
            "district": "West District",
            "remarks": "Busy",
            "confidence": 0.95
        }
        is_valid, err_msg = self.validator.validate_record(record)
        self.assertTrue(is_valid)
        self.assertEqual(err_msg, "Valid")

    def test_low_confidence_flagging(self):
        """Verifies that rows under the confidence threshold trigger validation warnings."""
        record = {
            "id": "ST1029",
            "studentName": "Alex Peterson",
            "phone": "+14085550198",
            "parentName": "John Peterson",
            "district": "West District",
            "remarks": "Busy",
            "confidence": 0.75  # Under 0.82 threshold
        }
        is_valid, err_msg = self.validator.validate_record(record)
        self.assertFalse(is_valid)
        self.assertIn("Low OCR confidence", err_msg)

    def test_malformed_phone(self):
        """Ensures that invalid alphabetic or truncated phone patterns get flagged."""
        record = {
            "id": "ST1029",
            "studentName": "Alex Peterson",
            "phone": "N/A - Busy",  # Non-numeric format anomaly
            "parentName": "John Peterson",
            "district": "West District",
            "remarks": "Busy",
            "confidence": 0.90
        }
        is_valid, err_msg = self.validator.validate_record(record)
        self.assertFalse(is_valid)
        self.assertIn("Invalid phone format", err_msg)


class TestImagePreprocessor(unittest.TestCase):
    def setUp(self):
        self.preprocessor = ImagePreprocessor()

    def test_deskew_zero_matrix(self):
        """Verifies deskewing returns gracefully on blank simulated matrices."""
        blank_img = np.zeros((300, 300, 3), dtype=np.uint8)
        rotated_img, angle = self.preprocessor.deskew(blank_img)
        self.assertEqual(angle, 0.0)
        self.assertEqual(rotated_img.shape, blank_img.shape)


class TestExporter(unittest.TestCase):
    def setUp(self):
        self.exporter = DataExporter("test_ocr_output")

    def test_audit_logs_creation(self):
        """Ensures auditing logs write correctly on active transactions."""
        test_msg = "UNIT TEST AUDIT LINE EXECUTED"
        self.exporter.append_log(test_msg)
        self.assertTrue(os.path.exists(self.exporter.audit_log_path))
        
        with open(self.exporter.audit_log_path, 'r', encoding='utf-8') as f:
            content = f.read()
            self.assertIn(test_msg, content)

    def tearDown(self):
        # Cleanup temporary test files
        try:
            if os.path.exists(self.exporter.audit_log_path):
                os.remove(self.exporter.audit_log_path)
            os.rmdir("test_ocr_output")
        except:
            pass

if __name__ == "__main__":
    unittest.main()
