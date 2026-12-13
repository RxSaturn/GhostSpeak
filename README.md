# GhostSpeak™ HUD

> **Ultraleve Windows Text-to-Speech HUD** — síntese neural **Edge TTS 100% em memória** com **roteamento Dual-Sink nativo** (Cabo Virtual + Fone de Ouvido), **Always on Top + Ghost Fade** e **retorno automático de foco Win32** para jogos e chamadas.
>
> *Ultra-lightweight native Windows Text-to-Speech HUD powered by Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS v4.*

---

## Por que o GhostSpeak™ HUD existe / Architecture Highlights

Construído para eliminar de vez as dependências pesadas de setups legados de TTS no Windows:

| Legado eliminado | Solução nativa no GhostSpeak™ HUD |
| --- | --- |
| Microsoft PowerToys (*Always on Top*) | Janela frameless nativa Tauri v2 com pin *Always on Top* + **Ghost Fade** automático por inatividade |
| Voicemeeter aberto em background | **Dual-Sink WASAPI nativo** (`cpal` + `rodio`) enviando áudio em fase para **VB-Cable** + seu **Fone de Ouvido** com controle independente de volume/mute |
| Arquivos `.mp3` temporários em disco & travamento de UI | Síntese **100% em RAM** (`msedge-tts` com WebSocket persistente + pre-warm, cache LRU de 48 entradas / 15 MB e *sentence chunking* paralelo) |
| Servidor Java local do LanguageTool | Verificação gramatical sob demanda via **API HTTPS do LanguageTool** (zero RAM ociosa, zero Java) |
| Combobox crua de 300+ vozes | **Voice Command Palette** com busca multi-token, filtros (`pt-BR`, `en-US`, `Multilingual`) e Favoritos (`⭐`) fixados no topo |

### Stack Técnica
- **Backend Desktop:** Tauri v2 (Rust 2021), `tokio`, `msedge-tts`, `cpal` + `rodio` (Symphonia MP3), `windows` Win32 API (`GetForegroundWindow`, `AttachThreadInput`, `SetForegroundWindow`).
- **Frontend:** React 19, TypeScript (`strict`), Vite 8, Tailwind CSS v4 (Dual-Theme: **Darkroom OLED** padrão & **Warm Paper** claro, PT-BR / EN).
- **Empacotamento:** Instalador Windows **NSIS (`.exe`)** em modo `currentUser` (sem exigir UAC de Administrador), compactado com LZMA (~2.7 MB).

---

## Pré-requisito Único de Áudio Virtual (Windows)

Você **não** precisa do Voicemeeter. Basta instalar o driver leve gratuito **[VB-Audio Virtual Cable (VB-Cable)](https://vb-audio.com/Cable/)**:

1. Instale o **VB-Cable** e reinicie o Windows se solicitado.
2. No **GhostSpeak HUD → Configurações → Roteamento Dual-Sink**:
   - **Saída Principal (Microfone / Jogo):** selecione `CABLE Input (VB-Audio Virtual Cable)`.
   - **Monitoramento (Fone de Ouvido):** selecione o seu headset/fone para ouvir sua própria voz em tempo real (com mute instantâneo em `Ctrl+M`).
3. No **Discord, OBS ou Jogo**: escolha **`CABLE Output (VB-Audio Virtual Cable)`** como dispositivo de entrada (microfone).

---

## Atalhos de Teclado / Keyboard Shortcuts

Todos os atalhos abaixo podem ser personalizados em **Configurações → Atalhos de Teclado**:

| Ação | Atalho Padrão | Descrição |
| --- | --- | --- |
| **Chamar / Focar HUD (Global)** | `Alt+Space` | Traz o HUD à frente de qualquer app/jogo, pré-aquece a conexão TTS e foca o compositor |
| **Falar (Enviar para Fila)** | `Enter` | Sintetiza e reproduz na fila FIFO (devolve foco ao jogo automaticamente se ativo) |
| **Quebra de linha** | `Shift+Enter` | Insere nova linha sem enviar |
| **Corrigir Gramática (HTTPS)** | `Ctrl+G` | Verifica ortografia e gramática via LanguageTool seguindo o idioma da voz |
| **Parar Áudio / Limpar Fila** | `Escape` | Interrompe imediatamente síntese e reprodução em andamento (ou devolve foco se ocioso) |
| **Fixar no Topo (*Always on Top*)** | `Ctrl+P` | Alterna a fixação da janela sobre outros aplicativos |
| **Silenciar Monitoramento (Fone)** | `Ctrl+M` | Muta/reativa apenas o fone sem cortar o áudio enviado ao Cabo Virtual |
| **Focar Compositor (Local)** | `Ctrl+L` | Puxa foco de volta para o campo de texto dentro do HUD |

---

## Nota Importante para Jogos (*Borderless Windowed*)

Para que qualquer janela *Always on Top* no Windows (incluindo o **GhostSpeak™ HUD**) apareça sobre o jogo sem minimizá-lo ao pressionar `Alt+Space`:

- Configure seus jogos para **Janela Sem Bordas (*Borderless Windowed*)** em vez de *Fullscreen Exclusivo*.
- Com o toggle **Foco** ativado na barra superior, assim que você pressionar `Enter` para falar, o GhostSpeak devolve o foco automaticamente ao `HWND` do jogo em milissegundos.

---

## Desenvolvimento, Testes e Build (.exe NSIS)

### Pré-requisitos de Desenvolvimento
- **Windows 10/11 (x64)** com Microsoft Edge WebView2 (pré-instalado no Windows 11)
- **Node.js 22+** e **pnpm**
- **Rust stable** + Visual Studio Build Tools (C++ Desktop workload)

### Comandos

```bash
# 1. Instalar dependências do frontend
pnpm install

# 2. Rodar testes unitários do backend Rust (TTS LRU, chunking, fila FIFO, foco, allowlist)
cargo test --manifest-path src-tauri/Cargo.toml

# 3. Rodar validação estrita de tipos TypeScript
pnpm typecheck

# 4. Rodar suíte de testes unitários do frontend (Vitest)
pnpm test

# 5. Executar o app desktop em modo desenvolvimento
pnpm tauri dev

# 6. Gerar o instalador de produção Windows NSIS (*-setup.exe)
pnpm tauri build
```

O instalador final será gerado em:
`src-tauri/target/release/bundle/nsis/GhostSpeak HUD_0.1.0_x64-setup.exe`

---

<p align="center">
  © GhostSpeak™ 2026 · Feito com ♥ por <a href="https://github.com/RxSaturn"><strong>RxSaturn</strong></a> · Licença MIT
</p>
