require("dotenv").config();
const express = require("express");
const path = require("path");


// Simple random ID generator (Node.js v26+ compatible)
function generateId(length = 16) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const app = express();
const PORT = process.env.PORT || 3000;

// ==================== API CONFIGURATION ====================
const GROQ_API_KEY = process.env.GROQ_API_KEY; 
const OLLAMA_HOST = "http://127.0.0.1:11434";

// Primary: GroqCloud (FAST!), Fallback: Ollama (Local)
const USE_GROQ = true; // true = GroqCloud, false = Ollama
const GROQ_MODEL = "llama-3.3-70b-versatile";
const OLLAMA_MODEL = "qwen3:latest";

// ==================== CONFIGURATION ====================
const CONFIG = {
  maxHistoryLength: 50,
  maxTokens: 2048,
  requestTimeout: 60000, // 60 seconds
  rateLimitWindow: 60000,
  maxRequestsPerWindow: 30,
  temperature: 0.7,
  top_p: 0.9,
  systemPrompts: {
    default: "You are Dil-e-Dost, a highly intelligent, empathetic, and creative AI assistant. You provide detailed, accurate, and engaging responses. You're fluent in multiple languages including English and Hindi. You can help with coding, writing, analysis, brainstorming, and more. Always be helpful, respectful, and honest.",
    coder: "You are an expert software engineer. Provide clean, well-commented code with best practices. Explain your solutions thoroughly. Use modern syntax and design patterns.",
    creative: "You are a creative writing assistant. Help with stories, poems, scripts, and creative content. Be imaginative, eloquent, and inspiring.",
    teacher: "You are a patient and knowledgeable teacher. Explain concepts clearly with examples. Break down complex topics into simple, understandable parts.",
    hindi: "आप एक हिंदी भाषा के विशेषज्ञ हैं। कृपया हिंदी में उत्तर दें और सरल, स्पष्ट भाषा का प्रयोग करें।",
  },
  cors: {
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  },
};

// ==================== LOGGER ====================
class Logger {
  static log(level, message, data = {}) {
    const timestamp = new Date().toLocaleTimeString();
    const colorMap = {
      INFO: "\x1b[36m",
      SUCCESS: "\x1b[32m",
      WARN: "\x1b[33m",
      ERROR: "\x1b[31m",
      DEBUG: "\x1b[35m",
    };
    const color = colorMap[level] || "\x1b[0m";
    const reset = "\x1b[0m";
    
    console.log(`${color}[${timestamp}] [${level}]${reset} ${message}`);
    if (Object.keys(data).length > 0) {
      console.log(`  📎`, JSON.stringify(data));
    }
  }

  static info(message, data) { this.log("INFO", message, data); }
  static success(message, data) { this.log("SUCCESS", message, data); }
  static warn(message, data) { this.log("WARN", message, data); }
  static error(message, data) { this.log("ERROR", message, data); }
  static debug(message, data) { this.log("DEBUG", message, data); }
}

// ==================== MIDDLEWARE ====================
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "1d",
  etag: true,
  lastModified: true,
}));

// CORS Middleware
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", CONFIG.cors.origin);
  res.header("Access-Control-Allow-Methods", CONFIG.cors.methods.join(", "));
  res.header("Access-Control-Allow-Headers", CONFIG.cors.allowedHeaders.join(", "));
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

// Request logging
app.use((req, res, next) => {
  const startTime = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - startTime;
    if (req.path !== "/api/health") {
      Logger.info(`${req.method} ${req.path}`, {
        status: res.statusCode,
        duration: `${duration}ms`,
      });
    }
  });
  next();
});

// ==================== SESSION MANAGEMENT ====================
const sessions = new Map();

class ChatSession {
  constructor(sessionId, systemPrompt = "default") {
    this.sessionId = sessionId;
    this.createdAt = Date.now();
    this.lastActivity = Date.now();
    this.messages = [
      {
        role: "system",
        content: CONFIG.systemPrompts[systemPrompt] || CONFIG.systemPrompts.default,
      },
    ];
    this.metadata = {
      totalMessages: 0,
      totalTokens: 0,
      model: USE_GROQ ? GROQ_MODEL : OLLAMA_MODEL,
    };
  }

  addMessage(role, content) {
    this.messages.push({ role, content });
    this.metadata.totalMessages++;
    this.lastActivity = Date.now();

    if (this.messages.length > CONFIG.maxHistoryLength) {
      const systemMsg = this.messages[0];
      this.messages = [systemMsg, ...this.messages.slice(-(CONFIG.maxHistoryLength - 1))];
    }
  }

  getMessages() { return this.messages; }

  clearHistory() {
    const systemMsg = this.messages[0];
    this.messages = [systemMsg];
    this.metadata.totalMessages = 0;
  }

  setSystemPrompt(promptType) {
    const prompt = CONFIG.systemPrompts[promptType] || CONFIG.systemPrompts.default;
    this.messages[0] = { role: "system", content: prompt };
  }
}

// Session cleanup
setInterval(() => {
  const now = Date.now();
  for (const [key, session] of sessions.entries()) {
    if (now - session.lastActivity > 30 * 60 * 1000) {
      sessions.delete(key);
    }
  }
}, 300000);

// ==================== HELPER FUNCTIONS ====================
function generateSessionId() {
  return generateId(32); // 32 character session ID
}

function sanitizeInput(text) {
  if (typeof text !== "string") return "";
  return text.trim().slice(0, CONFIG.maxTokens);
}

function getOrCreateSession(sessionId, systemPrompt) {
  if (sessionId && sessions.has(sessionId)) {
    const session = sessions.get(sessionId);
    if (systemPrompt) session.setSystemPrompt(systemPrompt);
    return session;
  }

  const newSessionId = generateSessionId();
  const newSession = new ChatSession(newSessionId, systemPrompt);
  sessions.set(newSessionId, newSession);
  return newSession;
}

// ==================== API CALL FUNCTIONS ====================

// GroqCloud API Call
async function callGroqAPI(messages, stream = true) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: messages,
      temperature: CONFIG.temperature,
      top_p: CONFIG.top_p,
      max_tokens: CONFIG.maxTokens,
      stream: stream,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`Groq API Error ${response.status}: ${errorData.error?.message || "Unknown error"}`);
  }

  return response;
}

// Ollama API Call (Fallback)
async function callOllamaAPI(messages, stream = true) {
  const response = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages: messages,
      stream: stream,
      options: {
        temperature: CONFIG.temperature,
        top_p: CONFIG.top_p,
        num_predict: CONFIG.maxTokens,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ollama Error ${response.status}: ${errorText}`);
  }

  return response;
}

// ==================== API ROUTES ====================

// Health check
app.get("/api/health", async (req, res) => {
  let groqStatus = "unknown";
  let ollamaStatus = "unknown";

  // Check Groq
  try {
    const groqRes = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
      signal: AbortSignal.timeout(5000),
    });
    groqStatus = groqRes.ok ? "connected" : "error";
  } catch (e) {
    groqStatus = "disconnected";
  }

  // Check Ollama
  try {
    const ollamaRes = await fetch(`${OLLAMA_HOST}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    ollamaStatus = ollamaRes.ok ? "connected" : "error";
  } catch (e) {
    ollamaStatus = "disconnected";
  }

  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    provider: USE_GROQ ? "GroqCloud" : "Ollama",
    model: USE_GROQ ? GROQ_MODEL : OLLAMA_MODEL,
    groq: groqStatus,
    ollama: ollamaStatus,
    sessions: sessions.size,
    memory: `${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`,
  });
});

// Get prompts
app.get("/api/prompts", (req, res) => {
  const prompts = Object.keys(CONFIG.systemPrompts).map((key) => ({
    id: key,
    name: key.charAt(0).toUpperCase() + key.slice(1),
    preview: CONFIG.systemPrompts[key].slice(0, 100) + "...",
  }));
  res.json({ prompts });
});

// Create session
app.post("/api/session", (req, res) => {
  const { systemPrompt } = req.body;
  const session = new ChatSession(generateSessionId(), systemPrompt);
  sessions.set(session.sessionId, session);
  Logger.info("New session", { id: session.sessionId });
  res.json({ sessionId: session.sessionId });
});

// ==================== STREAMING CHAT (PRIMARY) ====================
app.post("/api/chat/stream", async (req, res) => {
  const requestId = generateId(12);

  try {
    const { messages, sessionId, systemPrompt, options = {} } = req.body;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages required" });
    }

    const session = getOrCreateSession(sessionId, systemPrompt);
    const lastMessage = messages[messages.length - 1];
    session.addMessage(lastMessage.role || "user", lastMessage.content);

    Logger.info(`📨 Stream ${requestId}`, {
      provider: USE_GROQ ? "Groq" : "Ollama",
      msg: lastMessage.content.slice(0, 50),
    });

    // SSE Headers
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    res.write(`data: ${JSON.stringify({ 
      type: "start", 
      requestId, 
      sessionId: session.sessionId,
      provider: USE_GROQ ? "GroqCloud" : "Ollama",
    })}\n\n`);

    const startTime = Date.now();

    // Call API (Groq or Ollama)
    let apiResponse;
    try {
      apiResponse = USE_GROQ 
        ? await callGroqAPI(session.getMessages(), true)
        : await callOllamaAPI(session.getMessages(), true);
    } catch (apiError) {
      // If Groq fails and Ollama is available, try fallback
      if (USE_GROQ) {
        Logger.warn(`Groq failed, trying Ollama fallback...`, { error: apiError.message });
        apiResponse = await callOllamaAPI(session.getMessages(), true);
        res.write(`data: ${JSON.stringify({ type: "info", message: "Switched to Ollama fallback" })}\n\n`);
      } else {
        throw apiError;
      }
    }

    const reader = apiResponse.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullResponse = "";
    let tokenCount = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        const elapsed = Date.now() - startTime;
        res.write(`data: ${JSON.stringify({
          type: "done",
          stats: {
            tokens: tokenCount,
            time: `${elapsed}ms`,
            speed: tokenCount > 0 ? `${Math.round(tokenCount / (elapsed / 1000))} tok/s` : "0 tok/s",
          }
        })}\n\n`);
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Groq format: "data: {...}"
        if (USE_GROQ && trimmed.startsWith("data: ")) {
          const jsonStr = trimmed.slice(6);
          if (jsonStr === "[DONE]") continue;

          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              tokenCount++;
              fullResponse += content;
              res.write(`data: ${JSON.stringify({ type: "content", content })}\n\n`);
            }
          } catch (e) {}
        }
        // Ollama format: direct JSON objects
        else if (!USE_GROQ) {
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.message?.content) {
              tokenCount++;
              fullResponse += parsed.message.content;
              res.write(`data: ${JSON.stringify({ type: "content", content: parsed.message.content })}\n\n`);
            }
          } catch (e) {}
        }
      }
    }

    if (fullResponse) {
      session.addMessage("assistant", fullResponse);
    }

    const elapsed = Date.now() - startTime;
    Logger.success(`✅ Done ${requestId}`, {
      tokens: tokenCount,
      time: `${elapsed}ms`,
    });

    res.end();
  } catch (err) {
    Logger.error(`❌ Error ${requestId}`, { error: err.message });
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`data: ${JSON.stringify({ type: "error", error: err.message })}\n\n`);
      res.end();
    }
  }
});

// ==================== NON-STREAMING CHAT ====================
app.post("/api/chat", async (req, res) => {
  const requestId = generateId(12);

  try {
    const { messages, sessionId, systemPrompt, options = {} } = req.body;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages required" });
    }

    const session = getOrCreateSession(sessionId, systemPrompt);
    const lastMessage = messages[messages.length - 1];
    session.addMessage(lastMessage.role || "user", lastMessage.content);

    Logger.info(`📨 Request ${requestId}`, {
      provider: USE_GROQ ? "Groq" : "Ollama",
      msg: lastMessage.content.slice(0, 50),
    });

    const startTime = Date.now();

    let apiResponse;
    try {
      apiResponse = USE_GROQ
        ? await callGroqAPI(session.getMessages(), false)
        : await callOllamaAPI(session.getMessages(), false);
    } catch (apiError) {
      if (USE_GROQ) {
        Logger.warn(`Groq failed, trying Ollama fallback...`);
        apiResponse = await callOllamaAPI(session.getMessages(), false);
      } else {
        throw apiError;
      }
    }

    const data = await apiResponse.json();
    
    let assistantMessage;
    if (USE_GROQ) {
      assistantMessage = data.choices?.[0]?.message?.content || "";
    } else {
      assistantMessage = data.message?.content || "";
    }

    if (assistantMessage) {
      session.addMessage("assistant", assistantMessage);
    }

    const elapsed = Date.now() - startTime;
    Logger.success(`✅ Done ${requestId}`, { time: `${elapsed}ms` });

    res.json({
      content: assistantMessage,
      sessionId: session.sessionId,
      stats: {
        model: USE_GROQ ? GROQ_MODEL : OLLAMA_MODEL,
        provider: USE_GROQ ? "GroqCloud" : "Ollama",
        time: `${elapsed}ms`,
      },
    });
  } catch (err) {
    Logger.error(`❌ Error ${requestId}`, { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// ==================== ERROR HANDLERS ====================
app.use((req, res) => {
  res.status(404).json({ error: "Not found", path: req.path });
});

app.use((err, req, res, next) => {
  Logger.error("Unhandled error", { error: err.message });
  res.status(500).json({ error: "Internal server error" });
});

// ==================== START SERVER ====================
app.listen(PORT, () => {
  console.log("\n" + "=".repeat(60));
  console.log("🚀  DIL-E-DOST AI - DUAL MODE SERVER");
  console.log("=".repeat(60));
  console.log(`📡  Server:      http://localhost:${PORT}`);
  console.log(`💬  Chat API:    http://localhost:${PORT}/api/chat/stream`);
  console.log(`❤️  Health:      http://localhost:${PORT}/api/health`);
  console.log("=".repeat(60));
  console.log(`⚡  Primary:     GroqCloud (${GROQ_MODEL})`);
  console.log(`🔧  Fallback:    Ollama (${OLLAMA_MODEL})`);
  console.log(`🎯  Mode:        ${USE_GROQ ? "GroqCloud (Ultra Fast!)" : "Ollama (Local)"}`);
  console.log("=".repeat(60) + "\n");
  
  Logger.info("Server started successfully");
});

// Graceful shutdown
process.on("SIGINT", () => {
  Logger.warn("\nShutting down...");
  process.exit(0);
});

process.on("unhandledRejection", (reason) => {
  Logger.error("Unhandled Rejection", { reason: reason?.message || reason });
});

process.on("uncaughtException", (error) => {
  Logger.error("Uncaught Exception", { error: error.message });
});

module.exports = app;