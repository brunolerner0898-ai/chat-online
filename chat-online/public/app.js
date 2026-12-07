// =============================================================
//  LADO DO NAVEGADOR
//  Controla as telas, conversa com o servidor e desenha as mensagens
// =============================================================

const $ = (id) => document.getElementById(id);
const socket = io(); // conecta no servidor em tempo real

let meuNome = "";
let meuToken = "";
let salaAtual = null;
let ultimoAutor = null; // para agrupar mensagens seguidas da mesma pessoa

// ---------- Utilidades ----------
function mostrarErro(texto) { $("erro").textContent = texto || ""; }

function aviso(texto) {
  const el = $("aviso");
  el.textContent = texto;
  el.classList.remove("oculto");
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => el.classList.add("oculto"), 2500);
}

function hora(ms) {
  return new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function tamanho(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
}

// Cria um elemento HTML de forma segura (textContent nunca executa código)
function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

// ---------- Tela de entrada ----------
// Se a URL tiver ?sala=xxxx, a pessoa veio por um convite
const salaDoConvite = new URLSearchParams(location.search).get("sala");
$("apelido").value = localStorage.getItem("apelido") || "";

async function prepararConvite() {
  if (!salaDoConvite) return;
  const resp = await fetch("/api/rooms/" + encodeURIComponent(salaDoConvite));
  if (!resp.ok) {
    mostrarErro("Esse convite não é válido. Crie uma sala nova.");
    history.replaceState(null, "", "/");
    return;
  }
  const sala = await resp.json();
  $("convite-info").textContent = `Você foi convidado para a sala "${sala.name}"`;
  $("convite-info").classList.remove("oculto");
  $("bloco-criar").classList.add("oculto");
  $("bloco-entrar").classList.remove("oculto");
  $("label-senha").classList.toggle("oculto", !sala.hasPassword);
}
prepararConvite();

$("btn-voltar").onclick = () => { location.href = "/"; };

$("btn-criar").onclick = async () => {
  const nome = $("apelido").value.trim();
  if (!nome) return mostrarErro("Digite um apelido");
  const senha = $("senha-nova").value;
  const resp = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: $("nome-sala").value, password: senha }),
  });
  const sala = await resp.json();
  entrar(sala.id, nome, senha);
};

$("btn-entrar").onclick = () => {
  entrar(salaDoConvite, $("apelido").value.trim(), $("senha-entrar").value);
};

// Enter nos campos = clicar no botão visível
document.querySelectorAll("#tela-entrada input").forEach((input) => {
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    (salaDoConvite ? $("btn-entrar") : $("btn-criar")).click();
  });
});

// Pede ao servidor para entrar na sala
function entrar(roomId, name, password) {
  mostrarErro("");
  socket.emit("join", { roomId, name, password }, (resp) => {
    if (resp.error) return mostrarErro(resp.error);

    meuNome = name;
    meuToken = resp.token;
    salaAtual = resp.room;
    localStorage.setItem("apelido", name);
    // Guardamos a senha só nesta aba, para reconectar se a internet cair
    sessionStorage.setItem("senha-" + roomId, password || "");

    history.replaceState(null, "", "/?sala=" + roomId);
    $("titulo-sala").textContent = salaAtual.name;
    $("titulo-sala-topo").textContent = salaAtual.name;
    document.title = salaAtual.name + " — papo.";

    $("mensagens").innerHTML = "";
    ultimoAutor = null;
    resp.history.forEach(desenharMensagem);
    rolarParaFim();

    $("tela-entrada").classList.add("oculto");
    $("tela-chat").classList.remove("oculto");
    $("texto").focus();
  });
}

// Se a conexão cair e voltar, entra de novo automaticamente
socket.on("connect", () => {
  if (salaAtual) {
    const senha = sessionStorage.getItem("senha-" + salaAtual.id) || "";
    entrar(salaAtual.id, meuNome, senha);
  }
});

// ---------- Desenhar mensagens ----------
function desenharMensagem(msg) {
  const lista = $("mensagens");

  if (msg.type === "system") {
    lista.appendChild(criar("div", "msg-sistema", msg.text));
    ultimoAutor = null;
    return;
  }

  const minha = msg.author === meuNome;
  const div = criar("div", "msg" + (minha ? " minha" : ""));
  if (msg.author === ultimoAutor) div.classList.add("continua");
  ultimoAutor = msg.author;

  div.appendChild(criar("div", "autor", msg.author));

  if (msg.type === "text") {
    div.appendChild(criar("div", "conteudo", msg.text));
  }

  if (msg.type === "file") {
    const f = msg.file;
    if (f.isImage) {
      const img = criar("img");
      img.src = f.url;
      img.alt = f.name;
      img.loading = "lazy";
      img.onclick = () => window.open(f.url, "_blank");
      img.onload = rolarSeEstiverNoFim;
      div.appendChild(img);
    } else {
      const link = criar("a", "arquivo");
      link.href = f.url;
      link.download = f.name;
      link.appendChild(criar("span", "icone", "📄"));
      const info = criar("span");
      info.appendChild(criar("span", "", f.name));
      info.appendChild(criar("small", "", tamanho(f.size)));
      link.appendChild(info);
      div.appendChild(link);
    }
  }

  div.appendChild(criar("div", "hora", hora(msg.time)));
  lista.appendChild(div);
}

function estaNoFim() {
  const l = $("mensagens");
  return l.scrollHeight - l.scrollTop - l.clientHeight < 120;
}
function rolarParaFim() { $("mensagens").scrollTop = $("mensagens").scrollHeight; }
function rolarSeEstiverNoFim() { if (estaNoFim()) rolarParaFim(); }

// Mensagem nova chegando do servidor
socket.on("message", (msg) => {
  const estavaNoFim = estaNoFim() || msg.author === meuNome;
  desenharMensagem(msg);
  if (estavaNoFim) rolarParaFim();
  if (document.hidden && msg.author && msg.author !== meuNome) {
    document.title = "(nova) " + salaAtual.name;
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && salaAtual) document.title = salaAtual.name + " — papo.";
});

// Lista de quem está online
socket.on("online", (nomes) => {
  $("qtd-online").textContent = nomes.length;
  const ul = $("lista-online");
  ul.innerHTML = "";
  nomes.forEach((n) => ul.appendChild(criar("li", "", n === meuNome ? n + " (você)" : n)));
});

// ---------- "Fulano está digitando..." ----------
const digitando = new Set();
socket.on("typing", ({ name, isTyping }) => {
  isTyping ? digitando.add(name) : digitando.delete(name);
  const nomes = [...digitando];
  $("digitando").textContent =
    nomes.length === 0 ? "" :
    nomes.length === 1 ? `${nomes[0]} está digitando...` :
    `${nomes.join(", ")} estão digitando...`;
});

let timerDigitando = null;
$("texto").addEventListener("input", () => {
  // Faz a caixa crescer conforme o texto
  const t = $("texto");
  t.style.height = "auto";
  t.style.height = t.scrollHeight + "px";

  socket.emit("typing", true);
  clearTimeout(timerDigitando);
  timerDigitando = setTimeout(() => socket.emit("typing", false), 1500);
});

// ---------- Enviar texto ----------
function enviarTexto() {
  const t = $("texto");
  const texto = t.value.trim();
  if (!texto) return;
  socket.emit("message", texto);
  socket.emit("typing", false);
  t.value = "";
  t.style.height = "auto";
}

$("form-msg").addEventListener("submit", (e) => { e.preventDefault(); enviarTexto(); });

// Enter envia, Shift+Enter pula linha
$("texto").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviarTexto(); }
});

// ---------- Enviar arquivos ----------
async function enviarArquivo(arquivo) {
  if (arquivo.size > 25 * 1024 * 1024) return aviso("Arquivo maior que 25 MB");
  aviso(`Enviando ${arquivo.name}...`);

  const dados = new FormData();
  dados.append("token", meuToken); // precisa vir antes do arquivo
  dados.append("file", arquivo);

  const resp = await fetch("/api/upload", { method: "POST", body: dados });
  const json = await resp.json().catch(() => ({}));
  aviso(resp.ok ? "Arquivo enviado!" : json.error || "Erro ao enviar");
}

$("input-arquivo").addEventListener("change", (e) => {
  [...e.target.files].forEach(enviarArquivo);
  e.target.value = "";
});

// Arrastar e soltar arquivos na janela
let contadorArrasto = 0;
window.addEventListener("dragenter", (e) => {
  if (!salaAtual || !e.dataTransfer.types.includes("Files")) return;
  contadorArrasto++;
  $("soltar-aqui").classList.remove("oculto");
});
window.addEventListener("dragleave", () => {
  if (--contadorArrasto <= 0) { contadorArrasto = 0; $("soltar-aqui").classList.add("oculto"); }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  contadorArrasto = 0;
  $("soltar-aqui").classList.add("oculto");
  if (salaAtual) [...e.dataTransfer.files].forEach(enviarArquivo);
});

// Colar imagem com Ctrl+V (print de tela, por exemplo)
$("texto").addEventListener("paste", (e) => {
  const arquivos = [...e.clipboardData.files];
  if (arquivos.length) { e.preventDefault(); arquivos.forEach(enviarArquivo); }
});

// ---------- Convite e menu do celular ----------
$("btn-convite").onclick = async () => {
  const link = location.origin + "/?sala=" + salaAtual.id;
  try {
    await navigator.clipboard.writeText(link);
    aviso("Link copiado! Mande para seus amigos.");
  } catch {
    prompt("Copie o link do convite:", link);
  }
};

$("btn-menu").onclick = () => $("lateral").classList.toggle("aberto");
$("mensagens").addEventListener("click", () => $("lateral").classList.remove("aberto"));
