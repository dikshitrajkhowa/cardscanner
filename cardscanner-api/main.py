import os
import base64
import numpy as np
import cv2
import pytesseract
import re
import json
import logging
import requests
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

OLLAMA_API_URL = os.getenv("OLLAMA_API_URL", "http://localhost:11434/api/generate")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b")

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s", datefmt="%H:%M:%S")
logger = logging.getLogger(__name__)

app = FastAPI()

# Allow frontend to communicate with backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Update this to your frontend domain in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ImageRequest(BaseModel):
    image_base64: str

@app.post("/extract")
def extract_info(request: ImageRequest):
    logger.info("="*40)
    logger.info("NEW IMAGE RECEIVED FOR OCR & EXTRACTION")
    
    try:
        # 1. Decode the Base64 image
        encoded_data = request.image_base64.split(',')[1]
        nparr = np.frombuffer(base64.b64decode(encoded_data), np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        # 2. OpenCV Preprocessing (Optimized for Dark Backgrounds)
        logger.info("Preprocessing image with OpenCV...")
        
        # Convert to grayscale
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

        # Scale image up 2x to make tiny numbers highly readable
        gray = cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
        
        # Apply Otsu's thresholding to force pure black & white
        _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)

        # Auto-Invert Dark Backgrounds
        # Tesseract strictly requires dark text on a light background.
        # If there are more black pixels than white, we invert the entire image.
        white_pixels = np.sum(thresh == 255)
        black_pixels = np.sum(thresh == 0)
        
        if black_pixels > white_pixels:
            thresh = cv2.bitwise_not(thresh)
            logger.info("Dark background detected. Image colors inverted.")

        # 3. Run OCR on the highly cleaned image (using Page Segmentation Mode 4)
        logger.info("Running Tesseract OCR...")
        ocr_text = pytesseract.image_to_string(thresh, config='--psm 4')
        
        text_preview = ocr_text[:100].replace('\n', ' ')
        logger.info(f"Cleaned OCR Text: '{text_preview}...'")

        if not ocr_text.strip():
            raise HTTPException(status_code=400, detail="No text could be found in the image.")

        # 4. One-Shot Prompt for Qwen 1.5B
        prompt = f"""
        Extract contact details from the OCR text. Return ONLY a valid JSON object. Do not include markdown blocks or explanations.

        --- EXAMPLE INPUT ---
        Diksh
        CTO
        TCY Consulting Pvt Ltd
        Office: 0120-456-7890
        Cell: +91 98765 43210
        diksh@tcyconsulting.com
        --- EXAMPLE OUTPUT ---
        {{
            "name": "Diksh",
            "title": "CTO",
            "company": "TCY Consulting Pvt Ltd",
            "phones": ["0120-456-7890", "+91 98765 43210"],
            "emails": ["diksh@tcyconsulting.com"]
        }}

        --- REAL INPUT ---
        {ocr_text}
        """

        logger.info(f"Calling Ollama model ({OLLAMA_MODEL}) at {OLLAMA_API_URL}...")
        response = requests.post(OLLAMA_API_URL, json={
            "model": OLLAMA_MODEL,
            "prompt": prompt,
            "format": "json", 
            "stream": False
        })
        
        response.raise_for_status()
        data = response.json()
        raw_response = data.get('response', '').strip()
        
        # 5. Failsafe Markdown Stripper
        if raw_response.startswith('```'):
            raw_response = re.sub(r'^```[a-zA-Z]*\n', '', raw_response)
            raw_response = re.sub(r'\n```$', '', raw_response)
            
        clean_json = json.loads(raw_response)
        
        logger.info(f"FINAL PAYLOAD: {json.dumps(clean_json, indent=2)}")
        return clean_json
        
    except Exception as e:
        logger.error(f"ERROR: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))