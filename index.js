import express from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data', 'conversations.json');

// Inisialisasi klien SDK GoogleGenAI baru.
// SDK ini akan membaca API Key secara otomatis dari variabel lingkungan GEMINI_API_KEY.
const ai = new GoogleGenAI({});

const app = express();
const PORT = process.env.PORT || 3000;

// Konfigurasi Multer untuk menangani berkas audio yang dikirim via multipart/form-data.
// Audio disimpan di memori agar cepat dan tidak menumpuk di penyimpanan server.
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // Batas 10MB
});

app.use(express.json());
// Sajikan file statis dari folder public
app.use(express.static(path.join(__dirname, 'public')));

// Helper untuk membaca daftar percakapan dari berkas JSON
async function readConversations() {
  try {
    const data = await fs.readFile(DATA_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    // Jika berkas belum dibuat, kembalikan larik kosong
    return [];
  }
}

// Helper untuk menyimpan daftar percakapan ke berkas JSON
async function writeConversations(convs) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(convs, null, 2), 'utf-8');
}

/**
 * 1. GET /api/conversations
 * Mendapatkan daftar metadata seluruh percakapan (untuk sidebar).
 */
app.get('/api/conversations', async (req, res) => {
  try {
    const conversations = await readConversations();
    const summary = conversations.map(c => ({
      id: c.id,
      title: c.title,
      createdAt: c.createdAt
    }));
    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * 2. GET /api/conversations/:id
 * Mendapatkan detail satu percakapan beserta seluruh pesan di dalamnya.
 */
app.get('/api/conversations/:id', async (req, res) => {
  try {
    const conversations = await readConversations();
    const conv = conversations.find(c => c.id === req.params.id);
    if (!conv) {
      return res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
    }
    res.json(conv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * 3. POST /api/conversations
 * Membuat sesi percakapan baru.
 */
app.post('/api/conversations', async (req, res) => {
  try {
    const conversations = await readConversations();
    const newConv = {
      id: 'conv-' + Date.now(),
      title: req.body.title || 'Percakapan Baru',
      createdAt: new Date().toISOString(),
      messages: []
    };
    conversations.unshift(newConv); // Tempatkan yang baru di baris paling atas
    await writeConversations(conversations);
    res.json(newConv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * 4. DELETE /api/conversations/:id
 * Menghapus sesi percakapan dari berkas database JSON.
 */
app.delete('/api/conversations/:id', async (req, res) => {
  try {
    let conversations = await readConversations();
    conversations = conversations.filter(c => c.id !== req.params.id);
    await writeConversations(conversations);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * 4.5 GET /api/tts
 * Proxy untuk Google Translate TTS agar terhindar dari pemblokiran CORS/Referer di browser.
 */
app.get('/api/tts', async (req, res) => {
  try {
    const text = req.query.text;
    if (!text) {
      return res.status(400).send('Parameter text diperlukan.');
    }

    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(text)}`;
    
    const response = await fetch(ttsUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36',
        'Referer': 'https://translate.google.com/'
      }
    });

    if (!response.ok) {
      throw new Error(`Google TTS merespons dengan status ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(buffer);
  } catch (error) {
    console.error("Gagal melakukan proxy TTS:", error);
    res.status(500).send("Gagal memproduksi suara TTS.");
  }
});

/**
 * 5. POST /api/conversations/:id/messages
 * Menerima pesan teks maupun audio (voice note) baru dari pengguna,
 * memprosesnya dengan Gemini API, lalu mengembalikan respons tutor bahasa Jepang.
 */
app.post('/api/conversations/:id/messages', upload.single('audio'), async (req, res) => {
  try {
    const { id } = req.params;
    const textContent = req.body.text;
    const isAudio = !!req.file;

    const conversations = await readConversations();
    const convIndex = conversations.findIndex(c => c.id === id);
    if (convIndex === -1) {
      return res.status(404).json({ error: 'Percakapan tidak ditemukan.' });
    }

    const conv = conversations[convIndex];

    // Bangun larik `contents` untuk dikirim ke Gemini.
    // Menyertakan histori pesan sebelumnya agar AI tetap memiliki ingatan konteks obrolan.
    const contents = [];
    for (const msg of conv.messages) {
      contents.push({
        role: msg.role,
        parts: [{ text: msg.content }]
      });
    }

    // Masukkan pesan aktif saat ini ke dalam larik contents
    if (isAudio) {
      let mimeType = req.file.mimetype;
      if (mimeType && mimeType.includes(';')) {
        mimeType = mimeType.split(';')[0].trim();
      }
      contents.push({
        role: 'user',
        parts: [
          {
            inlineData: {
              data: req.file.buffer.toString('base64'),
              mimeType: mimeType
            }
          },
          {
            text: "This is my spoken Japanese audio response. Please listen carefully, transcribe it, analyze my grammar/particles, and respond in Japanese. Be sure to return your response in JSON format matching the schema rules, explaining any corrections in Indonesian."
          }
        ]
      });
    } else {
      contents.push({
        role: 'user',
        parts: [{ text: textContent }]
      });
    }

    // Instruksi sistem agar Gemini bertindak sebagai tutor profesional
    const systemInstruction = `You are a friendly, experienced, and supportive Japanese language teacher named KotobaSensei (言葉先生).
Your target students are Indonesian speakers learning Japanese.
Your goal is to help them practice making Japanese sentences.
For every message sent by the user:
1. If the user sent audio, your TOP PRIORITY is to accurately transcribe their Japanese speech into Japanese text and store it in 'transcription'.
2. Review their input (whether text or transcription) for grammatical errors, correct particle usage (like は, が, を, に, で), vocabulary choice, and natural phrasing.
3. Formulate your conversational reply in Japanese, continuing the discussion naturally at an easy-to-understand beginner/intermediate level.
4. Translate your Japanese response into Romaji (replyRomaji) and Indonesian (replyIndonesian).
5. In the feedback object, provide:
   - 'isCorrect': true if their sentence had no major grammatical errors and is natural. Otherwise false.
   - 'correctedSentence': Provide the corrected or more natural version of their sentence in Japanese (null or empty string if it was already correct).
   - 'correctedSentenceRomaji': Romaji transliteration of the corrected sentence (null or empty if it was already correct).
   - 'explanation': Explain what they did wrong (or right), why, and how to fix it, in warm, encouraging Indonesian. Use examples if helpful.
   - 'grammarPoints': An array listing key grammar points or structures highlighted or used in this exchange.

You must return your reply strictly in JSON format matching the schema provided.`;

    const responseSchema = {
      type: "OBJECT",
      properties: {
        transcription: {
          type: "STRING",
          description: "Japanese transcription of the user's audio input. Leave empty or null if they typed text."
        },
        replyJapanese: {
          type: "STRING",
          description: "Your friendly conversation reply in Japanese."
        },
        replyRomaji: {
          type: "STRING",
          description: "Romaji transliteration of your Japanese reply."
        },
        replyIndonesian: {
          type: "STRING",
          description: "Indonesian translation of your Japanese reply."
        },
        feedback: {
          type: "OBJECT",
          description: "Grammar review and corrections on the user's sentence.",
          properties: {
            isCorrect: {
              type: "BOOLEAN",
              description: "Set to true if user's sentence is grammatically correct and natural. Set to false if it has mistakes."
            },
            correctedSentence: {
              type: "STRING",
              description: "The corrected or more natural Japanese sentence. Null if original was perfect."
            },
            correctedSentenceRomaji: {
              type: "STRING",
              description: "Romaji transliteration of the corrected sentence. Null if original was perfect."
            },
            explanation: {
              type: "STRING",
              description: "Clear and helpful explanation in Indonesian highlighting errors or giving praise."
            },
            grammarPoints: {
              type: "ARRAY",
              items: { type: "STRING" },
              description: "List of grammar points discussed or used."
            }
          },
          required: ["isCorrect", "correctedSentence", "explanation", "grammarPoints"]
        }
      },
      required: ["transcription", "replyJapanese", "replyRomaji", "replyIndonesian", "feedback"]
    };

    // Panggil model gemini-2.5-flash
    const result = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: responseSchema
      }
    });

    let responseData;
    try {
      responseData = JSON.parse(result.text);
    } catch (e) {
      console.error("Gagal melakukan parse respons JSON dari AI:", result.text);
      throw new Error("Respons AI bukan JSON valid: " + result.text);
    }

    // Tentukan teks konten asli dari pesan pengguna (teks biasa atau transkripsi audio)
    const finalUserContent = isAudio ? (responseData.transcription || "Pesan Suara") : textContent;

    // Simpan file audio ke disk jika dikirim oleh pengguna agar bisa diputar kembali nanti
    let audioUrl = null;
    if (isAudio) {
      const uploadsDir = path.join(__dirname, 'public', 'uploads');
      await fs.mkdir(uploadsDir, { recursive: true });
      const audioFileName = `user-audio-${Date.now()}.webm`;
      const audioFilePath = path.join(uploadsDir, audioFileName);
      await fs.writeFile(audioFilePath, req.file.buffer);
      audioUrl = `/uploads/${audioFileName}`;
    }

    const userMessage = {
      id: 'msg-' + Date.now() + '-u',
      role: 'user',
      type: isAudio ? 'audio' : 'text',
      content: finalUserContent,
      audioUrl: audioUrl,
      timestamp: new Date().toISOString()
    };

    const modelMessage = {
      id: 'msg-' + Date.now() + '-m',
      role: 'model',
      content: responseData.replyJapanese,
      romaji: responseData.replyRomaji,
      indonesian: responseData.replyIndonesian,
      feedback: responseData.feedback,
      timestamp: new Date().toISOString()
    };

    // Tambahkan kedua pesan baru ke histori percakapan
    conv.messages.push(userMessage, modelMessage);

    // Jika ini adalah pesan pertama, ganti judul percakapan agar relevan dengan topik pengguna
    if (conv.messages.length === 2) {
      const cleanContent = finalUserContent.trim();
      const maxLength = 20;
      const titleSnippet = cleanContent.length > maxLength ? cleanContent.substring(0, maxLength) + "..." : cleanContent;
      conv.title = `Latihan: ${titleSnippet}`;
    }

    await writeConversations(conversations);

    res.json({
      userMessage,
      modelMessage,
      conversationTitle: conv.title
    });

  } catch (error) {
    console.error("Kesalahan pada Endpoint Post Message:", error);
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server KotobaSensei aktif di http://localhost:${PORT}`);
  console.log(`Akses dari perangkat lain di jaringan: http://${getLocalIP()}:${PORT}`);
});

function getLocalIP() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return 'IP_TIDAK_DITEMUKAN';
}