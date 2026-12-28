import "dotenv/config";
import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: "25mb" }));

// Server-side Gemini clients (API key stays strictly on server)
const hasApiKey = () => Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
  },
});

function handleGeminiError(res: Response, err: unknown, fallbackMessage: string) {
  const message = err instanceof Error ? err.message : fallbackMessage;
  const lower = message.toLowerCase();
  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("403")) {
    res.status(403).json({
      error: "AI service key is missing or unauthorized. Check Settings > Secrets in your workspace.",
      code: "KEY_ERROR",
    });
    return;
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    res.status(429).json({
      error: "AI quota limit reached. Please wait a moment or switch to a billing-enabled key in Settings > Secrets.",
      code: "QUOTA_ERROR",
    });
    return;
  }
  res.status(500).json({ error: message || fallbackMessage, code: "AI_ERROR" });
}

app.get("/api/ai/status", (_req: Request, res: Response) => {
  res.json({
    configured: hasApiKey(),
    models: {
      text: "gemini-helium",
      transcribe: "gemini-3.5-transcribe",
      tts: "gemini-3.8-flash-lite-tts",
    },
  });
});

// 1. Real Audio Transcription -> Timed Subtitles
app.post("/api/ai/transcribe", async (req: Request, res: Response) => {
  if (!hasApiKey()) {
    res.status(403).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { audioBase64, mimeType, durationSec, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      durationSec?: number;
      language?: string;
    };

    if (!audioBase64 || typeof audioBase64 !== "string") {
      res.status(400).json({ error: "Missing audio payload." });
      return;
    }

    const allowedMime = ["audio/wav", "audio/mp3", "audio/mpeg", "audio/webm", "audio/ogg", "audio/m4a", "audio/mp4"];
    const safeMime = mimeType && allowedMime.includes(mimeType.toLowerCase()) ? mimeType.toLowerCase() : "audio/webm";
    const safeDuration = typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 15;
    const langHint = typeof language === "string" && language.trim() ? `Target language hint: ${language.trim()}.` : "";

    const transcribeRes = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: audioBase64,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: `Transcribe all spoken words accurately with natural punctuation. ${langHint}`,
        },
      ],
      store: false,
    });

    const transcript = (transcribeRes.output_text || "").trim();
    if (!transcript) {
      res.json({ transcript: "", segments: [] });
      return;
    }

    // Use gemini-helium to split the transcript into clean timed subtitle segments
    const segRes = await ai.interactions.create({
      model: "gemini-helium",
      input: `Split this transcript into short, readable video subtitle segments spanning 0 to ${safeDuration.toFixed(1)} seconds. Return JSON array only.\n\nTranscript:\n${transcript}`,
      system_instruction:
        "You are a professional subtitle editor. Keep each caption under 8 words for readability. Ensure start and end times are strictly monotonic and fit within the given duration.",
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "array",
          items: {
            type: "object",
            properties: {
              start: { type: "number" },
              end: { type: "number" },
              text: { type: "string" },
            },
            required: ["start", "end", "text"],
          },
        },
      },
      store: false,
    });

    const raw = (segRes.output_text || "[]").trim();
    const parsed = JSON.parse(raw) as Array<{ start: number; end: number; text: string }>;
    const segments = Array.isArray(parsed)
      ? parsed.slice(0, 120).map((s) => ({
          start: Math.max(0, Math.min(safeDuration, Number(s.start) || 0)),
          end: Math.max(0.2, Math.min(safeDuration, Number(s.end) || safeDuration)),
          text: String(s.text || "").trim(),
        }))
      : [];

    res.json({ transcript, segments });
  } catch (err) {
    handleGeminiError(res, err, "Audio transcription failed.");
  }
});

// 2. Subtitle Generation & Translation (supports Bengali, Hindi, Arabic, English, etc.)
app.post("/api/ai/translate", async (req: Request, res: Response) => {
  if (!hasApiKey()) {
    res.status(403).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { items, targetLanguage } = req.body as {
      items?: Array<{ id: string; text: string }>;
      targetLanguage?: string;
    };

    if (!Array.isArray(items) || items.length === 0 || typeof targetLanguage !== "string" || !targetLanguage.trim()) {
      res.status(400).json({ error: "Provide subtitle items and a target language." });
      return;
    }

    const sanitized = items.slice(0, 80).map((it) => ({
      id: String(it.id),
      text: String(it.text || "").slice(0, 400),
    }));

    const result = await ai.interactions.create({
      model: "gemini-helium",
      input: `Translate every subtitle text into ${targetLanguage.trim()}. Preserve natural phrasing suitable for short video captions and preserve exact id values.\n\n${JSON.stringify(sanitized)}`,
      system_instruction:
        "You are a fluent multilingual video caption translator. Return only translated text preserving emotional tone and concise timing.",
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              text: { type: "string" },
            },
            required: ["id", "text"],
          },
        },
      },
      store: false,
    });

    const translated = JSON.parse((result.output_text || "[]").trim());
    res.json({ items: translated });
  } catch (err) {
    handleGeminiError(res, err, "Subtitle translation failed.");
  }
});

// 3. AI Voiceover / Text-to-Speech (returns real WAV audio)
app.post("/api/ai/tts", async (req: Request, res: Response) => {
  if (!hasApiKey()) {
    res.status(403).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { text, voice, style, language } = req.body as {
      text?: string;
      voice?: string;
      style?: string;
      language?: string;
    };

    if (!text || typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "Enter text to generate speech." });
      return;
    }

    const allowedVoices = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"];
    const safeVoice = voice && allowedVoices.includes(voice) ? voice : "Kore";
    const safeText = text.trim().slice(0, 1200);
    const safeLang = typeof language === "string" && language.trim() ? language.trim() : "en-US";
    const safeStyle = typeof style === "string" && style.trim() ? style.trim().slice(0, 120) : "Clear, natural narrator";

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: safeText,
          annotations: [
            {
              type: "speech_metadata",
              style: safeStyle,
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: safeLang,
            voice: safeVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: "No audio bytes returned by the TTS service." });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || "audio/wav",
    });
  } catch (err) {
    handleGeminiError(res, err, "Voice generation failed.");
  }
});

// 4. AI Auto-Edit Director & Script/Caption Planner
app.post("/api/ai/edit-plan", async (req: Request, res: Response) => {
  if (!hasApiKey()) {
    res.status(403).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { goal, clipCount, totalDuration, language } = req.body as {
      goal?: string;
      clipCount?: number;
      totalDuration?: number;
      language?: string;
    };

    if (!goal || typeof goal !== "string" || !goal.trim()) {
      res.status(400).json({ error: "Describe the style or goal for your edit." });
      return;
    }

    const safeDuration = Math.max(4, Math.min(300, Number(totalDuration) || 15));
    const safeClips = Math.max(1, Math.min(20, Number(clipCount) || 3));
    const safeLang = typeof language === "string" && language.trim() ? language.trim() : "English";

    const result = await ai.interactions.create({
      model: "gemini-helium",
      input: `Create a concrete video editing plan for a ${safeDuration}s video with ${safeClips} clips. Goal: "${goal.trim().slice(0, 500)}". Write captions in ${safeLang}.`,
      system_instruction: `You are a film editor. Pick values ONLY from these valid presets:
filterId: "none" | "cinematic" | "kodak" | "vintage" | "noir" | "portrait" | "nature" | "night" | "golden" | "fuji" | "bleach" | "matte"
transitionId: "none" | "fade" | "zoomIn" | "zoomOut" | "slideLeft" | "slideRight" | "spin" | "flash" | "blur" | "glitch"
effectId: "none" | "glitch" | "blur" | "shake" | "flash" | "vhs" | "rgbSplit" | "neon" | "retro" | "grain" | "lightLeak" | "particles" | "glow"
captionAnimation: "none" | "fade" | "pop" | "slideUp" | "typewriter" | "karaoke"
Provide punchy, ready-to-use captions spread cleanly across the timeline.`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            filterId: { type: "string" },
            transitionId: { type: "string" },
            effectId: { type: "string" },
            effectIntensity: { type: "number" },
            brightness: { type: "number" },
            contrast: { type: "number" },
            saturation: { type: "number" },
            temperature: { type: "number" },
            summary: { type: "string" },
            captions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  start: { type: "number" },
                  duration: { type: "number" },
                  text: { type: "string" },
                  animation: { type: "string" },
                },
                required: ["start", "duration", "text", "animation"],
              },
            },
          },
          required: ["title", "filterId", "transitionId", "effectId", "summary", "captions"],
        },
      },
      store: false,
    });

    const plan = JSON.parse((result.output_text || "{}").trim());
    res.json({ plan });
  } catch (err) {
    handleGeminiError(res, err, "AI edit plan generation failed.");
  }
});

// 5. AI Script & Caption Writer
app.post("/api/ai/script", async (req: Request, res: Response) => {
  if (!hasApiKey()) {
    res.status(403).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { topic, tone, language, durationSec } = req.body as {
      topic?: string;
      tone?: string;
      language?: string;
      durationSec?: number;
    };
    if (!topic || typeof topic !== "string" || !topic.trim()) {
      res.status(400).json({ error: "Provide a topic for the voiceover script." });
      return;
    }
    const safeSec = Math.max(5, Math.min(180, Number(durationSec) || 20));
    const result = await ai.interactions.create({
      model: "gemini-helium",
      input: `Write a crisp ${safeSec}-second spoken video voiceover script in ${language || "English"} with a ${tone || "cinematic"} tone about: "${topic.trim().slice(0, 500)}". Return only the spoken words without stage directions.`,
      system_instruction: "Write compelling, natural spoken narration paced at ~2.5 words per second.",
      generation_config: { thinking_level: "low" },
      store: false,
    });
    res.json({ script: (result.output_text || "").trim() });
  } catch (err) {
    handleGeminiError(res, err, "Script generation failed.");
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname);
    const publicDir = fs.existsSync(path.join(distDir, "index.html")) ? distDir : path.resolve(__dirname, "dist");
    app.use(express.static(publicDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(publicDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Cap Cat Premium running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
