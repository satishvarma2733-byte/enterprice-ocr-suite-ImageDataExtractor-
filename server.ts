import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const app = express();
const PORT = 3000;

// Increase payload limit to handle base64 images and PDFs
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Initialize Google GenAI client
const apiKey = process.env.GEMINI_API_KEY;
const ai = new GoogleGenAI({
  apiKey: apiKey,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Robust retry wrapper with exponential backoff and automatic model fallback for transient Gemini API errors (e.g., 503 high demand, 429 rate limit spikes)
async function generateContentWithRetry(params: any, retries = 6, delay = 2500) {
  let attempt = 0;
  const originalModel = params.model;
  const fallbackModels = ["gemini-3.1-flash-lite", "gemini-flash-latest"];

  while (attempt < retries) {
    try {
      // Switch to a fallback model if the primary model is experiencing severe high demand
      if (attempt >= 2) {
        const fallbackIndex = (attempt - 2) % fallbackModels.length;
        params.model = fallbackModels[fallbackIndex];
        console.warn(`Attempt ${attempt + 1}: Switching to fallback model "${params.model}" due to high demand on "${originalModel}"`);
      } else {
        params.model = originalModel;
      }
      return await ai.models.generateContent(params);
    } catch (err: any) {
      attempt++;
      const isTransient = err.status === 503 || 
                          err.message?.includes("503") || 
                          err.message?.includes("high demand") || 
                          err.message?.includes("temporary") ||
                          err.status === 429 ||
                          err.message?.includes("429") ||
                          err.message?.includes("RESOURCE_EXHAUSTED") ||
                          err.status === 504 ||
                          err.message?.includes("504") ||
                          err.message?.includes("Gateway Timeout");
      
      if (isTransient && attempt < retries) {
        // Exponential backoff: 2500 * 2^(attempt-1) with jitter
        const backoff = delay * Math.pow(2, attempt - 1) + Math.random() * 1000;
        console.log(`[Gemini Retry] Transient status detected (attempt ${attempt}/${retries}). Retrying in ${Math.round(backoff)}ms...`);
        await new Promise(resolve => setTimeout(resolve, backoff));
      } else {
        throw err;
      }
    }
  }
  throw new Error("Failed after maximum retries");
}

// Server-side OCR API Endpoint
app.post("/api/ocr", async (req, res) => {
  try {
    const { file, filename, mimeType, normalizationRules, requestedModel } = req.body;

    if (!file) {
      return res.status(400).json({ error: "No file content provided" });
    }

    if (!apiKey) {
      return res.status(500).json({
        error: "GEMINI_API_KEY is not configured on the server. Please check your Secrets panel in Settings.",
      });
    }

    // Extract base64 data (strip prefix if present)
    const base64Data = file.includes("base64,") ? file.split("base64,")[1] : file;

    // Define the prompt and instruction
    const systemInstruction = `You are an expert enterprise OCR processor. Your task is to extract data from tabular scanned documents.
The document contains table rows with columns:
- ID (often Student ID)
- Student Name
- Phone Number
- Parent Name
- District Name
- Handwritten Remarks (a remarks or comments column that is handwritten)

Perform the following steps:
1. Detect document orientation and rotation (0, 90, 180, 270 degrees).
2. Read all printed tabular data and handwritten remarks correctly, preserving row associations.
3. If columns are partially empty, missing, or distorted, extract what is visible.
4. Estimate an average extraction confidence score (0.0 to 1.0) for each row.
5. Apply handwriting normalization to the Remarks column based on these standards:
   - "Not Ans", "No Ans", "Not Answering" -> "Not Answering"
   - "Need Apply", "Need Apply cb", "Need Apply Later" -> "Need Apply"
   - "Busy", "Busy now" -> "Busy"
   - "After CBT", "CBT Cleared" -> "After CBT"
   Use any additional custom normalization mapping rules provided in the request.

Return the response in a structured JSON schema representing the extracted pages and rows.`;

    const promptText = `Extract all student details from this scanned document "${filename}". Return page level parameters and an array of student record objects. 
Custom Normalization Rules to apply: ${JSON.stringify(normalizationRules || {})}`;

    // Invoke Gemini model with our retry logic
    const response = await generateContentWithRetry({
      model: requestedModel || "gemini-3.5-flash",
      contents: [
        {
          inlineData: {
            mimeType: mimeType || "image/png",
            data: base64Data,
          },
        },
        {
          text: promptText,
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rotationDetected: {
              type: Type.INTEGER,
              description: "Orientation rotation detected in degrees (e.g. 0, 90, 180, 270)",
            },
            deskewAngle: {
              type: Type.NUMBER,
              description: "Deskew correction angle calculated in degrees (e.g. 0.5, -1.2)",
            },
            records: {
              type: Type.ARRAY,
              description: "Extracted tabular student records",
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING, description: "Student ID" },
                  studentName: { type: Type.STRING, description: "Student Name" },
                  phone: { type: Type.STRING, description: "Phone Number" },
                  parentName: { type: Type.STRING, description: "Parent Name" },
                  district: { type: Type.STRING, description: "District Name" },
                  remarks: { type: Type.STRING, description: "Extracted Handwritten Remarks (normalized)" },
                  confidence: { type: Type.NUMBER, description: "OCR confidence score between 0.0 and 1.0" },
                },
                required: ["id", "studentName", "phone", "parentName", "district", "remarks", "confidence"],
              },
            },
          },
          required: ["rotationDetected", "deskewAngle", "records"],
        },
      },
    });

    const resultText = response.text;
    if (!resultText) {
      throw new Error("Empty response from OCR model.");
    }

    const ocrData = JSON.parse(resultText);
    res.json(ocrData);
  } catch (err: any) {
    console.error("OCR API error:", err);
    const isOverloaded = err.status === 503 || 
                          err.message?.includes("503") || 
                          err.message?.includes("high demand") || 
                          err.message?.includes("temporary") ||
                          err.status === 429 ||
                          err.message?.includes("429");
    
    res.status(isOverloaded ? 503 : 500).json({ 
      error: err.message || "Failed to process OCR via Gemini",
      isOverloaded: isOverloaded
    });
  }
});

async function startServer() {
  // Vite dev server middleware integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
});
