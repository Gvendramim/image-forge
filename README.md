# ImageForge 

> Compressor e conversor de imagens 100% client-side. Sem servidor. Sem dependências.

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=flat&logo=javascript&logoColor=black)
![Zero deps](https://img.shields.io/badge/dependências-zero-22c55e?style=flat)
![License](https://img.shields.io/badge/licença-MIT-blue?style=flat)

---

## Funcionalidades

- **Upload** via drag & drop, clique ou `Ctrl+V` (colar do clipboard)
- **Compressão** com slider de qualidade (1–100%) e atualização em tempo real
- **Conversão** entre JPG, PNG e WEBP
- **Redimensionamento** com travamento de proporção (aspect ratio)
- **Comparação lado a lado** — divisor arrastável entre original e processada
- **Exibição de economia** — tamanho original vs. processado em tempo real
- **Modo batch** — processa múltiplas imagens em abas
- **Download individual ou em lote**
- **Dark / Light mode** com persistência via `localStorage`
- **Metadados** — dimensões e formato da imagem original

---

## Estrutura do projeto

```
imageforge/
├── index.html     # Marcação semântica + estrutura da UI
├── style.css      # Design system, tema, animações, responsividade
├── script.js      # Lógica de negócio modular (ES6+)
└── README.md
```

---

## Arquitetura do JavaScript

O `script.js` é dividido em módulos com responsabilidades isoladas:

| Módulo | Responsabilidade |
|---|---|
| `AppState` | Fonte única de verdade (estado global imutável por convenção) |
| `DOM` | Referências centralizadas ao DOM (evita `querySelector` espalhado) |
| `ImageProcessor` | Compressão e conversão via Canvas API |
| `FileLoader` | Leitura de arquivos via FileReader API + validação |
| `Toast` | Sistema de notificações visuais |
| `UI` | Funções puras de atualização do DOM |
| `bindEvents` | Registro centralizado de todos os event listeners |
| `init` | Ponto de entrada da aplicação |

---

## APIs nativas utilizadas

| API | Uso |
|---|---|
| **Canvas API** | Desenhar, redimensionar e exportar imagens com qualidade/formato configuráveis |
| **FileReader API** | Ler arquivos locais como DataURL para exibição no `<img>` |
| **Blob / URL.createObjectURL** | Gerar URLs de download sem tráfego de rede |
| **Drag & Drop API** | Arrastar arquivos para a zona de upload |
| **Clipboard API** | Colar imagens copiadas (`Ctrl+V`) |

Nenhuma biblioteca externa foi utilizada.

---

## Design system

- **Tipografia:** `Syne` (display) + `Space Mono` (mono/técnico) via Google Fonts
- **Tema:** Dark por padrão, Light alternativo — tokens via CSS Custom Properties
- **Paleta:** Base escura `#0d0f12`, accent âmbar `#f0a500`, sucesso verde, erro vermelho
- **Animações:** CSS puro — entrada do workspace, toasts, spinner, hover states

---

## Formatos suportados

| Entrada | Saída | Qualidade configurável |
|---|---|---|
| JPG / JPEG | ✅ | ✅ |
| PNG | ✅ | ➖ (lossless) |
| WEBP | ✅ | ✅ |

> **PNG** é um formato lossless — o slider de qualidade é desabilitado automaticamente ao selecioná-lo.

---

## Comportamento técnico

- **Fundo branco automático** é aplicado ao canvas ao exportar como JPG (evita fundo preto em imagens com transparência)
- **Debounce de 300ms** no processamento durante o arraste do slider (evita sobrecarga da CPU)
- **Revogação de Blob URLs** ao trocar de imagem ou resetar (evita memory leak)
- **Aspect ratio** calculado proporcionalmente ao redimensionar com link ativo
- Todo o processamento ocorre **no thread principal** — sem Web Workers (escopo intencional para simplicidade)

---

## Compatibilidade

| Browser | Suporte |
|---|---|
| Chrome / Edge 90+ | ✅ Completo |
| Firefox 90+ | ✅ Completo |
| Safari 15+ | ✅ Completo |
| Opera 80+ | ✅ Completo |

> WEBP como **saída** requer suporte do browser ao `canvas.toBlob('image/webp')`. Em Safari < 16, o fallback é JPG.

---
