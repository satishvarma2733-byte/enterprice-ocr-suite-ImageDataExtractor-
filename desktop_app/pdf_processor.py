"""
Module: pdf_processor
Description: PDF processing subsystem using PyMuPDF (fitz) to load, rasterize and extract meta-info 
             from multipage documents.
"""
import os
import fitz  # PyMuPDF
from PIL import Image
import numpy as np
from typing import List, Generator, Tuple

class PDFProcessor:
    def __init__(self, dpi: int = 200):
        self.dpi = dpi

    def get_page_count(self, pdf_path: str) -> int:
        """Returns the total number of pages in the PDF file."""
        try:
            with fitz.open(pdf_path) as doc:
                return len(doc)
        except Exception as e:
            print(f"Error reading page count from {pdf_path}: {e}")
            return 0

    def render_page(self, pdf_path: str, page_num: int) -> np.ndarray:
        """
        Renders a specific page of a PDF document at specified DPI and returns an OpenCV image (numpy array).
        page_num is 0-indexed.
        """
        try:
            with fitz.open(pdf_path) as doc:
                if page_num < 0 or page_num >= len(doc):
                    raise IndexError(f"Page index {page_num} out of bounds for PDF with {len(doc)} pages.")
                
                page = doc[page_num]
                # Matrix for scaling resolution based on desired DPI
                zoom = self.dpi / 72  # 72 is PDF default DPI
                mat = fitz.Matrix(zoom, zoom)
                pix = page.get_pixmap(matrix=mat, alpha=False)
                
                # Convert fitz pixmap to PIL Image, then to numpy array (RGB to BGR for OpenCV)
                img_data = pix.samples
                pil_img = Image.frombytes("RGB", [pix.width, pix.height], img_data)
                cv_img = np.array(pil_img)
                import cv2
                cv_img = cv2.cvtColor(cv_img, cv2.COLOR_RGB2BGR)
                return cv_img
        except Exception as e:
            raise RuntimeError(f"Failed to rasterize page {page_num + 1} of PDF '{pdf_path}': {e}")

    def stream_pages(self, pdf_path: str) -> Generator[Tuple[np.ndarray, int], None, None]:
        """Generator that rasterizes and yields each PDF page consecutively."""
        total_pages = self.get_page_count(pdf_path)
        for i in range(total_pages):
            yield self.render_page(pdf_path, i), i + 1
