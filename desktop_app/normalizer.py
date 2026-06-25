"""
Module: normalizer
Description: Text normalization engine to map variations of handwriting remarks into standardized classes.
"""
import re
from typing import Dict

class RemarksNormalizer:
    def __init__(self, normalization_rules: Dict[str, str] = None):
        # Default normalizations
        self.rules = normalization_rules or {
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

    def normalize(self, text: str) -> str:
        """
        Cleans and normalizes handwritten comment strings using matching standards.
        Supported conversions:
        - "Not Ans", "No Ans", "Not Answering" -> "Not Answering"
        - "Need Apply", "Need Apply cb", "Need Apply Later" -> "Need Apply"
        - "Busy", "Busy now" -> "Busy"
        - "After CBT", "CBT Cleared" -> "After CBT"
        """
        if not text:
            return ""
            
        cleaned = text.strip().lower()
        cleaned = re.sub(r'\s+', ' ', cleaned) # collapse spaces
        
        # Exact matching loop
        for pattern, replacement in self.rules.items():
            pattern_cleaned = pattern.lower()
            if cleaned == pattern_cleaned:
                return replacement
                
        # Regex fuzzy/prefix matching loops
        for pattern, replacement in self.rules.items():
            pattern_cleaned = pattern.lower()
            # If the text starts with or contains the normalized key phrase
            if pattern_cleaned in cleaned or cleaned.startswith(pattern_cleaned):
                return replacement
                
        # Return cleaned Title Case if no specific normalization rule triggers
        return text.strip().title()
