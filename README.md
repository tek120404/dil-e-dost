# Dil-e-Dost — Apne Computer Par Run Karna

## Isme Kya Kya Hai
```
dil-e-dost-local/
├── server.js          → Backend (API key safe rakhta hai, Anthropic ko call karta hai)
├── package.json        → Dependencies list
├── .env.example         → API key daalne ka template
└── public/
    └── index.html       → Poora frontend (chat UI + voice + persona) — ek hi file mein
```

## Zaroori Cheezein (Pehle Install Karo)
1. **Node.js** (v18 ya usse upar) — https://nodejs.org se download karo
2. **Anthropic API Key** — https://console.anthropic.com par account bana kar
   "API Keys" section se free/paid key milegi (ye alag hai Claude.ai account se)

## Step-by-Step Setup

### 1. Dependencies install karo
Terminal/CMD kholo, is folder mein jao, aur likho:
```bash
npm install
```

### 2. API Key set karo
`.env.example` file ka naam badal kar `.env` kar do, aur usme apni key daalo:
```
ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxxxxxx
PORT=3000
```

### 3. Server start karo
```bash
npm start
```

Terminal mein ye dikhega:
```
✅ Dil-e-Dost chal raha hai: http://localhost:3000
```

### 4. Browser mein kholo
`http://localhost:3000` par jao — Chrome use karo (voice features Chrome mein sabse
achhe kaam karte hain).

---

## Kaise Kaam Karta Hai (Architecture)

```
Browser (index.html)
   │  user ka message
   ▼
Local Server (server.js)  ← yaha tumhari API key safe hai
   │  request forward
   ▼
Anthropic API (Claude)
   │  jawab
   ▼
Wapas Browser ko → screen par dikhta hai + (agar on ho) awaaz mein bolta hai
```

Browser seedha Anthropic ko call nahi karta — isliye API key kabhi bhi
frontend code mein dikhti nahi, jo security ke liye zaroori hai.

## Code Improve Karne Ke Liye Kahan Dekho

| Kya change karna hai | Kahan |
|---|---|
| AI ka persona/personality/rules | `public/index.html` → `SYSTEM_PROMPT` variable |
| Chat UI ka design (colors, fonts, layout) | `public/index.html` → `<style>` section |
| Voice languages ki list | `public/index.html` → `<select id="langSelect">` |
| AI model ya max response length | `server.js` → `model` aur `max_tokens` |
| Conversation memory (database se persist karna) | `server.js` mein naya `/api/history` route add karo + koi DB (SQLite/MongoDB) |
| Naya feature (jaise mood tracker) | `server.js` mein naya route + `index.html` mein UI |

## Aage Badhane Ke Ideas
- **Persistent memory**: SQLite ya MongoDB add karo taaki restart ke baad bhi
  purani baatchit yaad rahe.
- **User accounts/login**: agar multiple log use karenge to.
- **Better TTS**: browser ki `speechSynthesis` ke bajaye ElevenLabs API use
  karo — zyada natural aur emotional awaaz milegi (extra API key chahiye hogi).
- **Deploy karna**: Render, Railway, ya Vercel par free tier mein deploy kar
  sakte ho taaki phone se bhi access ho (sirf apne computer tak limited na rahe).

## Dikkat Aaye To
- **"ANTHROPIC_API_KEY nahi mili" warning** → `.env` file sahi jagah (root
  folder mein, `server.js` ke bagal mein) hai ya nahi check karo.
- **Voice kaam nahi kar raha** → Chrome use karo; Firefox/Safari mein Web
  Speech API ka support limited hai.
- **CORS/network error** → confirm karo server chal raha hai (`npm start`)
  aur browser `http://localhost:3000` khol raha hai, koi doosra port nahi.
