// State Aplikasi
let activeConversationId = null;
let conversations = [];
let mediaRecorder = null;
let audioChunks = [];
let recordingTimerInterval = null;
let recordStartTime = 0;
let audioStream = null;
let audioContext = null;
let animationFrameId = null;

// Elemen DOM
const sidebarList = document.getElementById('conversations-list');
const newChatBtn = document.getElementById('new-chat-btn');
const chatHeader = document.getElementById('chat-header');
const activeChatTitle = document.getElementById('active-chat-title');
const deleteCurrentChatBtn = document.getElementById('delete-current-chat-btn');
const messagesContainer = document.getElementById('messages-container');
const welcomeScreen = document.getElementById('welcome-screen');
const inputContainer = document.getElementById('input-container');
const chatForm = document.getElementById('chat-form');
const messageInput = document.getElementById('message-input');
const recordBtn = document.getElementById('record-btn');
const recordingOverlay = document.getElementById('recording-overlay');
const visualizerCanvas = document.getElementById('visualizer-canvas');
const recordingTimer = document.getElementById('recording-timer');
const cancelRecordBtn = document.getElementById('cancel-record-btn');
const sendRecordBtn = document.getElementById('send-record-btn');
const toast = document.getElementById('toast');
const hamburgerBtn = document.getElementById('hamburger-btn');
const hamburgerBtnWelcome = document.getElementById('hamburger-btn-welcome');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const sidebar = document.querySelector('.sidebar');

// Pemuatan Awal Halaman
document.addEventListener('DOMContentLoaded', () => {
  loadConversations();
  setupEventListeners();
  
  // Memicu browser untuk memuat suara Text-to-Speech secara asinkron
  if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
  }
  
  // Fokus input agar pengguna bisa langsung mengetik
  messageInput.focus();
});

// Mobile sidebar helpers
function openSidebar() {
  sidebar.classList.add('open');
  sidebarOverlay.classList.add('open');
  document.querySelectorAll('.hamburger-btn').forEach(btn => {
    btn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
  });
}

function closeSidebar() {
  sidebar.classList.remove('open');
  sidebarOverlay.classList.remove('open');
  document.querySelectorAll('.hamburger-btn').forEach(btn => {
    btn.innerHTML = '<i class="fa-solid fa-bars"></i>';
  });
}

function toggleSidebar() {
  if (sidebar.classList.contains('open')) {
    closeSidebar();
  } else {
    openSidebar();
  }
}

// Event Listener Utama
function setupEventListeners() {
  newChatBtn.addEventListener('click', () => {
    createNewConversation();
    closeSidebar();
  });
  deleteCurrentChatBtn.addEventListener('click', deleteCurrentConversation);
  
  hamburgerBtn.addEventListener('click', toggleSidebar);
  if (hamburgerBtnWelcome) {
    hamburgerBtnWelcome.addEventListener('click', toggleSidebar);
  }
  sidebarOverlay.addEventListener('click', closeSidebar);
  
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSendText();
  });
  
  recordBtn.addEventListener('click', toggleRecording);
  cancelRecordBtn.addEventListener('click', cancelRecording);
  sendRecordBtn.addEventListener('click', sendRecording);
  
  // Tangkap klik di suggestion chips di Welcome Screen
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('suggestion-chip')) {
      const text = e.target.innerText.split('(')[0].trim();
      messageInput.value = text;
      messageInput.focus();
    }
  });
}

// Toast Notifications Helper
function showToast(message, type = 'success') {
  toast.innerText = message;
  toast.className = `toast show ${type}`;
  setTimeout(() => {
    toast.className = 'toast';
  }, 4000);
}

// ==========================================================================
// Logika Manajemen Percakapan (API Requests)
// ==========================================================================

async function loadConversations() {
  try {
    const response = await fetch('/api/conversations');
    conversations = await response.json();
    renderConversationsList();
  } catch (error) {
    console.error("Gagal memuat percakapan:", error);
    showToast("Gagal mengambil riwayat percakapan dari server.", "error");
  }
}

function renderConversationsList() {
  sidebarList.innerHTML = '';
  if (conversations.length === 0) {
    sidebarList.innerHTML = '<div class="list-empty">Belum ada percakapan.</div>';
    return;
  }
  
  conversations.forEach(conv => {
    const item = document.createElement('div');
    item.className = `conv-item ${conv.id === activeConversationId ? 'active' : ''}`;
    item.dataset.id = conv.id;
    
    const formattedDate = new Date(conv.createdAt).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
    
    item.innerHTML = `
      <div class="conv-item-details">
        <span class="conv-item-title">${escapeHTML(conv.title)}</span>
        <span class="conv-item-date">${formattedDate}</span>
      </div>
      <button class="btn-delete-conv" title="Hapus Percakapan" data-id="${conv.id}">
        <i class="fa-regular fa-trash-can"></i>
      </button>
    `;
    
    // Klik pada item list
    item.addEventListener('click', (e) => {
      // Jika menekan tombol hapus, abaikan perpindahan percakapan
      if (e.target.closest('.btn-delete-conv')) return;
      selectConversation(conv.id);
    });
    
    // Klik pada tombol hapus
    const deleteBtn = item.querySelector('.btn-delete-conv');
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteConversation(conv.id);
    });
    
    sidebarList.appendChild(item);
  });
}

async function createNewConversation() {
  try {
    const response = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Percakapan Baru' })
    });
    const newConv = await response.json();
    conversations.unshift(newConv);
    renderConversationsList();
    await selectConversation(newConv.id);
    showToast("Percakapan baru berhasil dibuat.");
  } catch (error) {
    console.error("Gagal membuat percakapan:", error);
    showToast("Gagal membuat sesi percakapan baru.", "error");
  }
}

async function selectConversation(id) {
  closeSidebar();
  activeConversationId = id;
  renderConversationsList();
  
  // Tampilkan panel chat header dan input container
  chatHeader.style.display = 'flex';
  inputContainer.style.display = 'block';
  welcomeScreen.style.display = 'none';
  
  // Tampilkan loader di message area
  messagesContainer.innerHTML = `
    <div style="display:flex; justify-content:center; align-items:center; height:100%; color:var(--color-text-muted);">
      <div style="text-align:center;">
        <i class="fa-solid fa-spinner fa-spin" style="font-size:32px; color:var(--color-sakura-pink); margin-bottom:12px;"></i>
        <p>Memuat percakapan...</p>
      </div>
    </div>
  `;
  
  try {
    const response = await fetch(`/api/conversations/${id}`);
    const conversation = await response.json();
    
    activeChatTitle.innerText = conversation.title;
    renderMessages(conversation.messages);
  } catch (error) {
    console.error("Gagal mengambil detail percakapan:", error);
    showToast("Gagal memuat pesan.", "error");
  }
}

async function deleteConversation(id) {
  if (!confirm("Apakah Anda yakin ingin menghapus percakapan ini secara permanen?")) return;
  
  try {
    const response = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
    if (response.ok) {
      conversations = conversations.filter(c => c.id !== id);
      renderConversationsList();
      
      if (activeConversationId === id) {
        activeConversationId = null;
        chatHeader.style.display = 'none';
        inputContainer.style.display = 'none';
        
        // Tampilkan kembali welcome screen
        messagesContainer.innerHTML = '';
        messagesContainer.appendChild(welcomeScreen);
        welcomeScreen.style.display = 'flex';
      }
      showToast("Percakapan berhasil dihapus.");
    }
  } catch (error) {
    console.error("Gagal menghapus percakapan:", error);
    showToast("Gagal menghapus percakapan.", "error");
  }
}

async function deleteCurrentConversation() {
  if (activeConversationId) {
    await deleteConversation(activeConversationId);
  }
}

// ==========================================================================
// Logika Render Pesan
// ==========================================================================

function renderMessages(messages) {
  messagesContainer.innerHTML = '';
  
  if (messages.length === 0) {
    messagesContainer.innerHTML = `
      <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:var(--color-text-muted); text-align:center; padding: 20px;">
        <span style="font-size: 40px; margin-bottom: 12px;">💬</span>
        <h3>Mulai Latihan Kalimat</h3>
        <p style="font-size:13px; max-width:320px; margin-top:8px;">Tulis atau rekam kalimat dalam bahasa Jepang, misalnya: "はじめまして、よろしくおねがいします"</p>
      </div>
    `;
    return;
  }
  
  messages.forEach(msg => {
    const row = document.createElement('div');
    row.className = `message-row ${msg.role}`;
    
    const time = new Date(msg.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    
    if (msg.role === 'user') {
      const isAudio = msg.type === 'audio';
      row.innerHTML = `
        <div class="message-bubble">
          ${isAudio ? `
            <div class="audio-input-indicator">
              <i class="fa-solid fa-volume-high"></i>
              <span>"${escapeHTML(msg.content)}"</span>
            </div>
            ${msg.audioUrl ? `
              <div class="audio-player-wrapper">
                <audio controls src="${escapeHTML(msg.audioUrl)}" class="audio-player"></audio>
              </div>
            ` : ''}
          ` : `
            <div>${escapeHTML(msg.content)}</div>
          `}
          <div class="message-meta">
            ${isAudio ? '<span>Suara</span> • ' : ''}
            <span>${time}</span>
          </div>
        </div>
      `;
    } else {
      // Model (AI Response dengan tab koreksi & TTS)
      const hasFeedback = msg.feedback;
      let feedbackHTML = '';
      
      if (hasFeedback) {
        const isCorrect = msg.feedback.isCorrect;
        const statusClass = isCorrect ? 'correct' : 'incorrect';
        const headerText = isCorrect ? 'Tepat Sekali! 🎉' : 'Ada Sedikit Koreksi ✍️';
        
        let correctionHTML = '';
        if (!isCorrect && msg.feedback.correctedSentence) {
          correctionHTML = `
            <div class="correction-box">
              <div class="correction-line original">
                <span class="correction-label">Kalimat Anda</span>
                <span class="correction-value">${escapeHTML(msg.feedback.original || 'Sesuai masukan')}</span>
              </div>
              <div class="correction-line fixed">
                <span class="correction-label">Koreksi</span>
                <span class="correction-value">${escapeHTML(msg.feedback.correctedSentence)}</span>
              </div>
              ${msg.feedback.correctedSentenceRomaji ? `
              <div class="correction-line romaji">
                <span class="correction-label">Romaji</span>
                <span class="correction-value">${escapeHTML(msg.feedback.correctedSentenceRomaji)}</span>
              </div>
              ` : ''}
            </div>
          `;
        }
        
        let tagsHTML = '';
        if (msg.feedback.grammarPoints && msg.feedback.grammarPoints.length > 0) {
          tagsHTML = `
            <div class="grammar-tags">
              ${msg.feedback.grammarPoints.map(point => `<span class="grammar-tag">${escapeHTML(point)}</span>`).join('')}
            </div>
          `;
        }
        
        feedbackHTML = `
          <div class="feedback-card ${statusClass}">
            <div class="feedback-header">
              <i class="${isCorrect ? 'fa-solid fa-circle-check' : 'fa-solid fa-triangle-exclamation'}"></i>
              <span>${headerText}</span>
            </div>
            <div class="feedback-body">
              ${correctionHTML}
              <div class="feedback-explanation">
                ${escapeHTML(msg.feedback.explanation)}
              </div>
              ${tagsHTML}
            </div>
          </div>
        `;
      }
      
      row.innerHTML = `
        <div class="message-bubble">
          <div class="message-japanese">${escapeHTML(msg.content)}</div>
          ${msg.romaji ? `<div class="message-romaji">${escapeHTML(msg.romaji)}</div>` : ''}
          ${msg.indonesian ? `<div class="message-indonesian">${escapeHTML(msg.indonesian)}</div>` : ''}
          
          <div class="tts-control">
            <button class="btn-tts" data-speech="${escapeHTML(msg.content)}">
              <i class="fa-solid fa-volume-high"></i> Mainkan Suara
            </button>
          </div>
          
          ${feedbackHTML}
          
          <div class="message-meta">
            <span>KotobaSensei</span> • <span>${time}</span>
          </div>
        </div>
      `;
      
      // Hubungkan tombol TTS
      const ttsBtn = row.querySelector('.btn-tts');
      if (ttsBtn) {
        ttsBtn.addEventListener('click', () => {
          speakJapanese(msg.content, ttsBtn);
        });
      }
    }
    
    messagesContainer.appendChild(row);
  });
  
  // Gulir ke bawah
  setTimeout(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }, 100);
}

// Helper untuk membersihkan HTML
function escapeHTML(str) {
  if (!str) return '';
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

// ==========================================================================
// Logika Mengirim Teks
// ==========================================================================

async function handleSendText() {
  const text = messageInput.value.trim();
  if (!text) return;
  if (!activeConversationId) {
    await createNewConversation();
  }
  
  messageInput.value = '';
  messageInput.disabled = true;
  
  // Tampilkan balon sementara dari user
  const tempUserMsg = {
    id: 'temp-u',
    role: 'user',
    type: 'text',
    content: text,
    timestamp: new Date().toISOString()
  };
  
  // Hapus "Mulai Latihan" jika ada, lalu render balon user
  const emptyPlaceholder = messagesContainer.querySelector('div[style*="flex-direction:column"]');
  if (emptyPlaceholder) messagesContainer.innerHTML = '';
  
  appendSingleMessage(tempUserMsg);
  
  // Tampilkan bubble "typing" dari AI
  const typingRow = document.createElement('div');
  typingRow.className = 'message-row model';
  typingRow.id = 'ai-typing-loader';
  typingRow.innerHTML = `
    <div class="message-bubble">
      <div style="display:flex; align-items:center; gap:8px; color:var(--color-text-muted); font-size:13.5px;">
        <i class="fa-solid fa-circle-notch fa-spin" style="color:var(--color-sakura-pink)"></i>
        <span>KotobaSensei sedang memikirkan koreksi kalimat Anda...</span>
      </div>
    </div>
  `;
  messagesContainer.appendChild(typingRow);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  try {
    const response = await fetch(`/api/conversations/${activeConversationId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    });
    
    if (!response.ok) {
      const errData = await response.json();
      throw new Error(errData.error || 'Gagal mengirim pesan');
    }
    
    const data = await response.json();
    
    // Hapus loader mengetik
    const loader = document.getElementById('ai-typing-loader');
    if (loader) loader.remove();
    
    // Perbarui judul percakapan jika ada perubahan
    if (data.conversationTitle) {
      updateConversationTitleState(activeConversationId, data.conversationTitle);
    }
    
    // Muat ulang percakapan aktif secara penuh untuk memastikan ID dan urutan sinkron
    const detailResponse = await fetch(`/api/conversations/${activeConversationId}`);
    const conversation = await detailResponse.json();
    renderMessages(conversation.messages);
    
    // Putar suara respons AI secara otomatis
    const lastMsg = conversation.messages[conversation.messages.length - 1];
    if (lastMsg && lastMsg.role === 'model' && lastMsg.content) {
      speakJapanese(lastMsg.content, null);
    }
    
  } catch (error) {
    console.error("Gagal mengirim pesan:", error);
    const loader = document.getElementById('ai-typing-loader');
    if (loader) loader.remove();
    showToast("Koneksi gagal atau AI sedang sibuk.", "error");
  } finally {
    messageInput.disabled = false;
    messageInput.focus();
  }
}

function appendSingleMessage(msg) {
  const row = document.createElement('div');
  row.className = `message-row ${msg.role}`;
  const time = new Date(msg.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  
  row.innerHTML = `
    <div class="message-bubble">
      <div>${escapeHTML(msg.content)}</div>
      <div class="message-meta">
        <span>${time}</span>
      </div>
    </div>
  `;
  messagesContainer.appendChild(row);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function updateConversationTitleState(id, newTitle) {
  // Update state lokal
  const conv = conversations.find(c => c.id === id);
  if (conv) {
    conv.title = newTitle;
    renderConversationsList();
  }
  if (activeConversationId === id) {
    activeChatTitle.innerText = newTitle;
  }
}

// ==========================================================================
// Logika Perekaman Audio (Voice Note) & Visualisator Waveform
// ==========================================================================

async function toggleRecording() {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    // Stop recording and trigger sending process
    mediaRecorder.stop();
    stopAudioStream();
    return;
  }
  
  if (!activeConversationId) {
    await createNewConversation();
  }
  
  try {
    audioChunks = [];
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    
    // Set status tombol & overlay
    recordingOverlay.style.display = 'flex';
    recordBtn.classList.add('recording');
    recordBtn.innerHTML = `<i class="fa-solid fa-square" style="color:var(--color-user-bubble)"></i>`;
    
    // Konfigurasi MediaRecorder
    mediaRecorder = new MediaRecorder(audioStream);
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };
    
    mediaRecorder.onstop = async () => {
      // Jika dibatalkan
      if (audioChunks.length === 0) return;
      
      const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
      await handleSendAudio(audioBlob);
    };
    
    // Jalankan timer
    recordStartTime = Date.now();
    updateRecordingTimer();
    recordingTimerInterval = setInterval(updateRecordingTimer, 1000);
    
    // Setup Audio Context & Canvas Analyser untuk visualisator gelombang
    setupAudioVisualizer(audioStream);
    
    // Mulai Perekaman
    mediaRecorder.start();
    
  } catch (error) {
    console.error("Gagal mengakses mikrofon:", error);
    showToast("Gagal mengakses mikrofon. Pastikan Anda mengizinkan akses mikrofon di browser.", "error");
    resetRecordingUI();
  }
}

function updateRecordingTimer() {
  const elapsed = Math.floor((Date.now() - recordStartTime) / 1000);
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');
  recordingTimer.innerText = `${minutes}:${seconds}`;
  
  // Batas 2 menit
  if (elapsed >= 120) {
    mediaRecorder.stop();
    stopAudioStream();
    showToast("Durasi rekaman dibatasi maksimal 2 menit.");
  }
}

function setupAudioVisualizer(stream) {
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 128; // Ukuran kecil untuk waveform yang responsif dan elegan
  source.connect(analyser);
  
  const bufferLength = analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);
  
  const canvasCtx = visualizerCanvas.getContext('2d');
  
  // Set ukuran internal canvas sesuai elemennya
  visualizerCanvas.width = visualizerCanvas.offsetWidth;
  visualizerCanvas.height = visualizerCanvas.offsetHeight;
  
  function draw() {
    animationFrameId = requestAnimationFrame(draw);
    
    analyser.getByteFrequencyData(dataArray);
    
    canvasCtx.fillStyle = 'rgba(20, 20, 29, 0.4)';
    canvasCtx.fillRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);
    
    const barWidth = (visualizerCanvas.width / bufferLength) * 1.5;
    let barHeight;
    let x = 0;
    
    for (let i = 0; i < bufferLength; i++) {
      barHeight = (dataArray[i] / 255) * visualizerCanvas.height * 0.9;
      
      // Gradasi warna ungu kemerahan khas bunga sakura
      const red = 222 + (17 * (i / bufferLength));
      const green = 76 + (41 * (i / bufferLength));
      const blue = 93 + (24 * (i / bufferLength));
      
      canvasCtx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
      canvasCtx.fillRect(x, (visualizerCanvas.height - barHeight) / 2, barWidth - 2, barHeight);
      
      x += barWidth;
    }
  }
  
  draw();
}

function stopAudioStream() {
  if (audioStream) {
    audioStream.getTracks().forEach(track => track.stop());
    audioStream = null;
  }
  resetRecordingUI();
}

function sendRecording() {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.stop();
  }
  stopAudioStream();
}

function cancelRecording() {
  audioChunks = []; // Kosongkan agar onstop tidak memproses apa-apa
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.stop();
  }
  stopAudioStream();
  showToast("Perekaman suara dibatalkan.", "error");
}

function resetRecordingUI() {
  // Sembunyikan overlay
  recordingOverlay.style.display = 'none';
  recordBtn.classList.remove('recording');
  recordBtn.innerHTML = `<i class="fa-solid fa-microphone"></i>`;
  
  // Bersihkan interval & animasi
  if (recordingTimerInterval) {
    clearInterval(recordingTimerInterval);
    recordingTimerInterval = null;
  }
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
}

async function handleSendAudio(blob) {
  if (!activeConversationId) return;
  
  // Tampilkan balon sementara dari user dengan tulisan suara
  const tempUserMsg = {
    id: 'temp-u-audio',
    role: 'user',
    type: 'audio',
    content: 'Mengirim rekaman suara...',
    timestamp: new Date().toISOString()
  };
  
  const emptyPlaceholder = messagesContainer.querySelector('div[style*="flex-direction:column"]');
  if (emptyPlaceholder) messagesContainer.innerHTML = '';
  
  appendSingleMessage(tempUserMsg);
  
  // Tampilkan bubble "typing/transcribing" dari AI
  const typingRow = document.createElement('div');
  typingRow.className = 'message-row model';
  typingRow.id = 'ai-typing-loader';
  typingRow.innerHTML = `
    <div class="message-bubble">
      <div style="display:flex; align-items:center; gap:8px; color:var(--color-text-muted); font-size:13.5px;">
        <i class="fa-solid fa-circle-notch fa-spin" style="color:var(--color-sakura-pink)"></i>
        <span>KotobaSensei sedang mentranskripsi suara & memikirkan koreksi...</span>
      </div>
    </div>
  `;
  messagesContainer.appendChild(typingRow);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  
  // Buat FormData untuk mengirim file audio
  const formData = new FormData();
  formData.append('audio', blob, 'recording.webm');
  
  try {
    const response = await fetch(`/api/conversations/${activeConversationId}/messages`, {
      method: 'POST',
      body: formData
    });
    
    if (!response.ok) {
      const errData = await response.json();
      throw new Error(errData.error || 'Gagal mengirim pesan');
    }
    
    const data = await response.json();
    
    // Hapus loader mengetik
    const loader = document.getElementById('ai-typing-loader');
    if (loader) loader.remove();
    
    // Perbarui judul percakapan jika ada perubahan
    if (data.conversationTitle) {
      updateConversationTitleState(activeConversationId, data.conversationTitle);
    }
    
    // Muat ulang percakapan aktif secara penuh untuk mencerminkan transkripsi final di bubble user
    const detailResponse = await fetch(`/api/conversations/${activeConversationId}`);
    const conversation = await detailResponse.json();
    renderMessages(conversation.messages);
    
    // Putar suara respons AI secara otomatis
    const lastMsg = conversation.messages[conversation.messages.length - 1];
    if (lastMsg && lastMsg.role === 'model' && lastMsg.content) {
      speakJapanese(lastMsg.content, null);
    }
    
  } catch (error) {
    console.error("Gagal mengirim pesan audio:", error);
    const loader = document.getElementById('ai-typing-loader');
    if (loader) loader.remove();
    showToast("Gagal mengunggah atau memproses audio.", "error");
  }
}

// ==========================================================================
// Logika Text-to-Speech (TTS)
// ==========================================================================

let currentAudio = null;
let currentUtterance = null;
let jpVoice = null;

function loadJapaneseVoice() {
  const voices = window.speechSynthesis.getVoices();
  jpVoice = voices.find(v => v.lang === 'ja-JP' || v.lang.startsWith('ja')) || null;
}

if ('speechSynthesis' in window) {
  loadJapaneseVoice();
  window.speechSynthesis.onvoiceschanged = loadJapaneseVoice;
}

function speakJapanese(text, btnElement) {
  const isAlreadySpeaking = btnElement && btnElement.classList.contains('speaking');

  // Hentikan semua pemutaran yang sedang berlangsung
  if (currentUtterance && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    currentUtterance = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }

  // Reset semua tombol
  document.querySelectorAll('.btn-tts.speaking').forEach(el => {
    el.classList.remove('speaking');
    el.innerHTML = `<i class="fa-solid fa-volume-high"></i> Mainkan Suara`;
  });

  // Jika tombol yang sama diklik saat sedang berbicara, berhenti saja
  if (isAlreadySpeaking) return;

  if (btnElement) {
    btnElement.classList.add('speaking');
    btnElement.innerHTML = `<i class="fa-solid fa-volume-high"></i> Memutar...`;
  }

  // Gunakan Web Speech API sebagai metode utama (built-in, lebih reliable)
  if ('speechSynthesis' in window) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = 0.9;

    if (jpVoice) utterance.voice = jpVoice;

    currentUtterance = utterance;

    utterance.onend = () => {
      currentUtterance = null;
      if (btnElement) {
        btnElement.classList.remove('speaking');
        btnElement.innerHTML = `<i class="fa-solid fa-volume-high"></i> Mainkan Suara`;
      }
    };

    utterance.onerror = () => {
      currentUtterance = null;
      // Coba fallback ke Google TTS proxy jika speechSynthesis gagal
      playGoogleTTS(text, btnElement);
    };

    window.speechSynthesis.speak(utterance);
  } else {
    // Fallback ke Google TTS proxy
    playGoogleTTS(text, btnElement);
  }
}

function playGoogleTTS(text, btnElement) {
  const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}`;
  const audio = new Audio(ttsUrl);
  currentAudio = audio;

  audio.onended = () => {
    currentAudio = null;
    if (btnElement) {
      btnElement.classList.remove('speaking');
      btnElement.innerHTML = `<i class="fa-solid fa-volume-high"></i> Mainkan Suara`;
    }
  };

  audio.onerror = () => {
    currentAudio = null;
    if (btnElement) {
      btnElement.classList.remove('speaking');
      btnElement.innerHTML = `<i class="fa-solid fa-volume-high"></i> Mainkan Suara`;
    }
    showToast("Gagal memutar suara. Coba browser lain atau periksa koneksi.", "error");
  };

  audio.play().catch(() => {
    audio.onerror();
  });
}
