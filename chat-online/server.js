// =============================================================
//  SERVIDOR DO CHAT
//  - Express: entrega os arquivos do site e recebe uploads
//  - Socket.IO: conexão em tempo real (mensagens, online, digitando)
//  - Multer: salva os arquivos enviados na pasta /uploads
//  - Dados (salas e mensagens) ficam em arquivos JSON na pasta /data
// =============================================================

const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const MAX_FILE_MB = 25;            // tamanho máximo de cada arquivo
const MAX_HISTORY = 300;           // quantas mensagens guardar por sala

const DATA_DIR = path.join(__dirname, "data");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const ROOMS_FILE = path.join(DATA_DIR, "rooms.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- "Banco de dados" simples em JSON ----------
function loadJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

const rooms = loadJSON(ROOMS_FILE, {});       // { salaId: { id, name, passwordHash, createdAt } }
const messages = loadJSON(MESSAGES_FILE, {}); // { salaId: [mensagens...] }

// Salva no disco com um pequeno atraso para não gravar a cada mensagem
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveJSON(ROOMS_FILE, rooms);
    saveJSON(MESSAGES_FILE, messages);
  }, 500);
}

// ---------- Funções auxiliares ----------
const newId = (bytes = 6) => crypto.randomBytes(bytes).toString("hex");
const hashPassword = (pwd) =>
  crypto.createHash("sha256").update("chat-salt:" + pwd).digest("hex");
const clean = (txt, max) => String(txt || "").trim().slice(0, max);

function addMessage(roomId, msg) {
  if (!messages[roomId]) messages[roomId] = [];
  messages[roomId].push(msg);
  if (messages[roomId].length > MAX_HISTORY) messages[roomId].shift();
  scheduleSave();
  io.to(roomId).emit("message", msg);
}

// Sessões ativas: token -> { roomId, name, socketId }
// O token prova que a pessoa entrou na sala (usado no upload).
const sessions = new Map();

function onlineUsers(roomId) {
  const names = [];
  for (const s of sessions.values()) if (s.roomId === roomId) names.push(s.name);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

// ---------- Express ----------
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Arquivos enviados: imagens abrem no navegador, o resto vira download
app.use(
  "/uploads",
  express.static(UPLOAD_DIR, {
    setHeaders(res, filePath) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (!/\.(png|jpe?g|gif|webp)$/i.test(filePath)) {
        res.setHeader("Content-Disposition", "attachment");
      }
    },
  })
);

// Criar sala nova
app.post("/api/rooms", (req, res) => {
  const name = clean(req.body.name, 40) || "Minha sala";
  const password = clean(req.body.password, 64);
  const id = newId(4);
  rooms[id] = {
    id,
    name,
    passwordHash: password ? hashPassword(password) : null,
    createdAt: Date.now(),
  };
  messages[id] = [];
  scheduleSave();
  res.json({ id, name, hasPassword: !!password });
});

// Ver informações públicas de uma sala (usado pelo link de convite)
app.get("/api/rooms/:id", (req, res) => {
  const room = rooms[req.params.id];
  if (!room) return res.status(404).json({ error: "Sala não encontrada" });
  res.json({ id: room.id, name: room.name, hasPassword: !!room.passwordHash });
});

// Upload de arquivo
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
      cb(null, Date.now() + "-" + newId(8) + ext);
    },
  }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 },
});

app.post("/api/upload", (req, res) => {
  upload.single("file")(req, res, (err) => {
    if (err) {
      const msg = err.code === "LIMIT_FILE_SIZE"
        ? `Arquivo maior que ${MAX_FILE_MB} MB`
        : "Falha no upload";
      return res.status(400).json({ error: msg });
    }
    const session = sessions.get(req.body.token);
    if (!session || !req.file) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(403).json({ error: "Sessão inválida" });
    }
    // multer lê o nome em latin1; convertemos para acentos funcionarem
    const originalName = Buffer.from(req.file.originalname, "latin1").toString("utf8");
    addMessage(session.roomId, {
      id: newId(),
      type: "file",
      author: session.name,
      time: Date.now(),
      file: {
        url: "/uploads/" + req.file.filename,
        name: clean(originalName, 120),
        size: req.file.size,
        isImage: /^image\/(png|jpe?g|gif|webp)$/.test(req.file.mimetype),
      },
    });
    res.json({ ok: true });
  });
});

// ---------- Socket.IO (tempo real) ----------
io.on("connection", (socket) => {
  let token = null; // sessão deste navegador

  // Entrar numa sala
  socket.on("join", ({ roomId, name, password }, reply) => {
    const room = rooms[roomId];
    name = clean(name, 24);
    if (!room) return reply({ error: "Sala não encontrada" });
    if (!name) return reply({ error: "Digite um apelido" });
    if (room.passwordHash && hashPassword(clean(password, 64)) !== room.passwordHash) {
      return reply({ error: "Senha incorreta" });
    }

    token = newId(16);
    sessions.set(token, { roomId, name, socketId: socket.id });
    socket.join(roomId);

    reply({
      token,
      room: { id: room.id, name: room.name },
      history: messages[roomId] || [],
    });

    addMessage(roomId, { id: newId(), type: "system", text: `${name} entrou na sala`, time: Date.now() });
    io.to(roomId).emit("online", onlineUsers(roomId));
  });

  // Mensagem de texto
  socket.on("message", (text) => {
    const s = sessions.get(token);
    text = clean(text, 4000);
    if (!s || !text) return;
    addMessage(s.roomId, { id: newId(), type: "text", author: s.name, text, time: Date.now() });
  });

  // "Fulano está digitando..."
  socket.on("typing", (isTyping) => {
    const s = sessions.get(token);
    if (s) socket.to(s.roomId).emit("typing", { name: s.name, isTyping: !!isTyping });
  });

  // Saiu (fechou a aba, caiu a internet etc.)
  socket.on("disconnect", () => {
    const s = sessions.get(token);
    if (!s) return;
    sessions.delete(token);
    socket.to(s.roomId).emit("typing", { name: s.name, isTyping: false });
    addMessage(s.roomId, { id: newId(), type: "system", text: `${s.name} saiu da sala`, time: Date.now() });
    io.to(s.roomId).emit("online", onlineUsers(s.roomId));
  });
});

server.listen(PORT, () => {
  console.log(`Chat rodando em http://localhost:${PORT}`);
});
