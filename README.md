<div align="center">

<img src="public/icon.svg" alt="GhostSpeak Logo" width="88" height="88" />

# GhostSpeak™ HUD

**Overlay nativo ultraleve de voz em tempo real para Windows**  
Síntese neural Edge 100% em RAM, saída dupla WASAPI (VB-Cable + Fone), Ghost Fade e retorno automático de foco Win32 para jogos.

[![Release](https://img.shields.io/github/v/release/RxSaturn/GhostSpeak?include_prereleases&style=flat-square&logo=github&label=Release&color=F05D38)](https://github.com/RxSaturn/GhostSpeak/issues/RxSaturn/GhostSpeak/releases/RxSaturn/GhostSpeak/releases/latest)
[![Installer Size](https://img.shields.io/badge/Installer-2.67%20MB-16B389?style=flat-square&logo=windows11&logoColor=white)](https://github.com/RxSaturn/GhostSpeak/issues/RxSaturn/GhostSpeak/releases/RxSaturn/GhostSpeak/releases/latest)
[![Stack](https://img.shields.io/badge/Stack-Tauri%20v2%20%C2%B7%20Rust%20%C2%B7%20React%2019-2563EB?style=flat-square&logo=tauri&logoColor=white)](#stack-técnica)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-1E1E23?style=flat-square&logo=windows&logoColor=white)](#desenvolvimento-testes-e-build-exe-nsis)
[![License: MIT](https://img.shields.io/badge/License-MIT-E8A71A?style=flat-square)](LICENSE)

[**⬇ Baixar Instalador Windows (.exe · 2.67 MB)**](https://github.com/RxSaturn/GhostSpeak/issues/RxSaturn/GhostSpeak/releases/RxSaturn/GhostSpeak/releases/latest) · [**Reportar Bug**](https://github.com/RxSaturn/GhostSpeak/issues/RxSaturn/GhostSpeak/releases/RxSaturn/GhostSpeak/issues)

</div>

---

## Interface & Capturas de Tela / Screenshots

<p align="center">
  <img src="docs/screenshots/01-hud-soundboard-dark.png" alt="GhostSpeak HUD — Dark OLED & Soundboard" width="49%" />
  <img src="docs/screenshots/02-voice-command-palette.png" alt="GhostSpeak HUD — Voice Command Palette" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/03-settings-dual-sink.png" alt="GhostSpeak HUD — Dual-Sink & Hotkeys" width="49%" />
  <img src="docs/screenshots/04-hud-compact-light.png" alt="GhostSpeak HUD — Compact & Light Mode" width="49%" />
</p>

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
  © GhostSpeak™ 2026 · Feito com ♥ por <a href="https://github.com/RxSaturn/GhostSpeak/issues/RxSaturn/GhostSpeak/releases/RxSaturn"><strong>RxSaturn</strong></a> · Licença MIT
</p>
