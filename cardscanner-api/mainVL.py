import os
import re
import json
import logging
import requests
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

load_dotenv()

OLLAMA_API_URL = os.getenv("OLLAMA_API_URL", "http://localhost:11434/api/generate")
OLLAMA_MODEL = os.getenv("OLLAMA_VL_MODEL", "qwen3-vl:4b") # Now using the Vision model!

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s", datefmt="%H:%M:%S")
logger = logging.getLogger(__name__)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], 
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ImageRequest(BaseModel):
    image_base64: str

@app.post("/extract")
def extract_info(request: ImageRequest):
    logger.info("="*40)
    logger.info(f"NEW IMAGE RECEIVED FOR VISION MODEL EXTRACTION")
    
    try:
        # 1. Strip the HTML header (Ollama just wants the raw base64 string)
        encoded_image_data = request.image_base64.split(',')[1]

        # 2. Update the prompt to tell the AI to look at the image
        prompt = f"""
        Look at the attached image of a business card. Extract the contact details and return ONLY a valid JSON object. 
        Do not include markdown blocks or explanations.

        CRITICAL JSON SCHEMA TO FOLLOW:
        {{
            "name": "string",
            "title": "string",
            "company": "string",
            "phones": ["string", "string"], 
            "emails": ["string", "string"]
        }}
        
        RULES:
        1. "phones" and "emails" MUST be JSON lists of strings. 
        2. Do NOT put multiple numbers in a single string. Separate them into individual list items.
        3. If a field is missing, use an empty string "" or an empty list [].
        """

        # 3. Send Prompt AND Image to Ollama
        logger.info(f"Calling Ollama Vision model ({OLLAMA_MODEL}) at {OLLAMA_API_URL}...")
        response = requests.post(OLLAMA_API_URL, json={
            "model": OLLAMA_MODEL,
            "prompt": prompt,
            "images": [encoded_image_data], # <--- THIS IS THE MAGIC LINE
            "format": "json", 
            "stream": False
        })
        
        response.raise_for_status()
        data = response.json()
        raw_response = data.get('response', '').strip()
        
        # 4. Failsafe Markdown Stripper
        if raw_response.startswith('```'):
            raw_response = re.sub(r'^```[a-zA-Z]*\n', '', raw_response)
            raw_response = re.sub(r'\n```$', '', raw_response)
            
        clean_json = json.loads(raw_response)
        
        logger.info(f"FINAL PAYLOAD: {json.dumps(clean_json, indent=2)}")
        return clean_json
        
    except Exception as e:
        logger.error(f"ERROR: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))