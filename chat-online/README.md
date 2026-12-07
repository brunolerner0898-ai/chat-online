# papo. — Chat Online

Chat privado com salas, link de convite, senha opcional, envio de arquivos e imagens,
lista de quem está online e aviso de "digitando...".

## Rodar no seu PC

1. Instale o Node.js (versão 18 ou mais nova): https://nodejs.org
2. Abra o terminal dentro desta pasta e rode:

```
npm install
npm start
```

3. Abra http://localhost:3000 no navegador.

Para testar com "duas pessoas", abra uma aba normal e outra anônima.

## Colocar na internet (para os amigos entrarem)

O chat precisa de um servidor Node rodando o tempo todo, então Netlify/GitHub Pages não servem.
Uma opção gratuita é o Render (https://render.com):

1. Suba esta pasta para um repositório no GitHub.
2. No Render: New → Web Service → escolha o repositório.
3. Build Command: `npm install` — Start Command: `npm start`.
4. Depois do deploy, abra o endereço que o Render der, crie uma sala e copie o convite.

Atenção: no plano grátis do Render o disco é apagado quando o servidor reinicia,
então histórico e arquivos enviados podem sumir. Para guardar de verdade, use um
"Persistent Disk" (pago) ou um banco de dados.

## Estrutura

```
server.js          → servidor (salas, mensagens em tempo real, uploads)
public/index.html  → estrutura das telas
public/style.css   → visual
public/app.js      → lógica do navegador
data/              → salas e mensagens (criado automaticamente)
uploads/           → arquivos enviados (criado automaticamente)
```
