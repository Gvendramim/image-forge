/**
 * ImageForge — script.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Arquitetura modular em ES6+. Sem dependências externas.
 * APIs nativas usadas:
 *   • Canvas API        — compressão e conversão de imagem
 *   • FileReader API    — leitura de arquivos locais como DataURL
 *   • Blob / URL API    — geração de URLs de download sem servidor
 *   • Drag & Drop API   — arrastar arquivos para a zona de upload
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

/* ============================================================
   1. STATE — fonte única de verdade da aplicação
   ============================================================ */
const AppState = {
  /** @type {ImageItem[]} */
  items: [],          // lista de imagens carregadas (suporte a batch)
  activeIndex: 0,     // índice ativo na lista
  isBatchMode: false, // modo de múltiplas imagens habilitado

  /** @returns {ImageItem|null} */
  get active() {
    return this.items[this.activeIndex] ?? null;
  },
};

/**
 * @typedef {Object} ImageItem
 * @property {string}  id           - UUID único
 * @property {string}  name         - nome base do arquivo (sem extensão)
 * @property {string}  originalType - MIME type original
 * @property {number}  originalSize - tamanho original em bytes
 * @property {number}  width        - largura original
 * @property {number}  height       - altura original
 * @property {HTMLImageElement} img - elemento img carregado
 * @property {string|null} processedUrl  - blob URL da imagem processada
 * @property {number}  processedSize    - tamanho processado em bytes
 * @property {string}  outputMime       - MIME type de saída atual
 * @property {number}  quality          - qualidade atual (0–1)
 * @property {boolean} resizeEnabled    - se redimensionamento está ativo
 * @property {number|null} targetWidth  - largura alvo
 * @property {number|null} targetHeight - altura alvo
 */

/* ============================================================
   2. DOM — referências centralizadas (evita querySelector espalhado)
   ============================================================ */
const DOM = {
  // Upload
  uploadZone: () => document.getElementById('uploadZone'),
  fileInput: () => document.getElementById('fileInput'),
  uploadSection: () => document.getElementById('uploadSection'),

  // Workspace
  workspace: () => document.getElementById('workspace'),
  batchTabs: () => document.getElementById('batchTabs'),
  batchTabList: () => document.getElementById('batchTabList'),
  addMoreFiles: () => document.getElementById('addMoreFiles'),
  addMoreInput: () => document.getElementById('addMoreInput'),

  // Preview
  previewContainer: () => document.getElementById('previewContainer'),
  imgOriginal: () => document.getElementById('imgOriginal'),
  imgProcessed: () => document.getElementById('imgProcessed'),
  previewDivider: () => document.getElementById('previewDivider'),
  paneOriginal: () => document.getElementById('paneOriginal'),
  processingOverlay: () => document.getElementById('processingOverlay'),
  viewToggle: () => document.getElementById('viewToggle'),
  dimensionText: () => document.getElementById('dimensionText'),
  typeText: () => document.getElementById('typeText'),

  // Size bars
  sizeOriginal: () => document.getElementById('sizeOriginal'),
  sizeProcessed: () => document.getElementById('sizeProcessed'),
  barOriginal: () => document.getElementById('barOriginal'),
  barProcessed: () => document.getElementById('barProcessed'),
  sizeSavings: () => document.getElementById('sizeSavings'),
  savingsBadge: () => document.getElementById('savingsBadge'),
  savingsText: () => document.getElementById('savingsText'),

  // Controls
  formatSelector: () => document.getElementById('formatSelector'),
  qualityGroup: () => document.getElementById('qualityGroup'),
  qualitySlider: () => document.getElementById('qualitySlider'),
  qualityValue: () => document.getElementById('qualityValue'),
  qualityHint: () => document.getElementById('qualityHint'),
  resizeToggle: () => document.getElementById('resizeToggle'),
  resizeControls: () => document.getElementById('resizeControls'),
  resizeWidth: () => document.getElementById('resizeWidth'),
  resizeHeight: () => document.getElementById('resizeHeight'),
  resizeLinkBtn: () => document.getElementById('resizeLinkBtn'),
  filenameInput: () => document.getElementById('filenameInput'),
  filenameExt: () => document.getElementById('filenameExt'),

  // Actions
  downloadBtn: () => document.getElementById('downloadBtn'),
  downloadAllBtn: () => document.getElementById('downloadAllBtn'),
  downloadAllCount: () => document.getElementById('downloadAllCount'),
  resetBtn: () => document.getElementById('resetBtn'),

  // Theme
  themeToggle: () => document.getElementById('themeToggle'),
  iconSun: () => document.getElementById('iconSun'),
  iconMoon: () => document.getElementById('iconMoon'),
  batchToggle: () => document.getElementById('batchToggle'),

  // Toast
  toastStack: () => document.getElementById('toastStack'),

  // Canvas
  canvas: () => document.getElementById('processingCanvas'),
};

/* ============================================================
   3. UTILITIES — funções puras de suporte
   ============================================================ */

/** Formata bytes em string legível (KB / MB) */
function formatBytes(bytes) {
  if (bytes === 0 || !bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Extrai extensão de um MIME type (ex: 'image/jpeg' → 'jpg') */
function mimeToExt(mime) {
  const map = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  return map[mime] ?? 'jpg';
}

/** Gera UUID simples */
function uuid() {
  return Math.random().toString(36).slice(2, 10);
}

/** Remove extensão de um nome de arquivo */
function stripExtension(filename) {
  return filename.replace(/\.[^.]+$/, '');
}

/** Sanitiza string para uso como nome de arquivo */
function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9_\-. ]/g, '').trim() || 'imagem';
}

/** Calcula dimensões mantendo proporção */
function calcProportional(origW, origH, targetW, targetH, keepAspect) {
  if (!keepAspect) return { w: targetW || origW, h: targetH || origH };
  if (targetW && !targetH) return { w: targetW, h: Math.round(targetW * (origH / origW)) };
  if (targetH && !targetW) return { w: Math.round(targetH * (origW / origH)), h: targetH };
  if (targetW && targetH) return { w: targetW, h: targetH };
  return { w: origW, h: origH };
}

/* ============================================================
   4. IMAGE PROCESSING — core de compressão e conversão
   ============================================================ */
const ImageProcessor = {
  /**
   * Processa uma imagem:
   * 1. Desenha no canvas com dimensões alvo
   * 2. Exporta com mime/qualidade
   * @returns {Promise<{url: string, size: number}>}
   */
  async process(item) {
    return new Promise((resolve, reject) => {
      const canvas = DOM.canvas();
      const ctx = canvas.getContext('2d');

      const keepAspect = DOM.resizeLinkBtn().getAttribute('aria-pressed') === 'true';
      const targetW = parseInt(DOM.resizeWidth().value) || null;
      const targetH = parseInt(DOM.resizeHeight().value) || null;

      const { w, h } = calcProportional(
        item.width, item.height,
        targetW, targetH, keepAspect
      );

      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);

      // Fundo branco para JPG (canvas transparente resultaria em preto)
      if (item.outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }

      ctx.drawImage(item.img, 0, 0, w, h);

      // Para PNG, qualidade não se aplica (lossless)
      const quality = item.outputMime === 'image/png' ? undefined : item.quality;

      canvas.toBlob(
        (blob) => {
          if (!blob) { reject(new Error('Falha ao gerar blob')); return; }
          // Revogar URL anterior para evitar memory leak
          if (item.processedUrl) URL.revokeObjectURL(item.processedUrl);
          const url = URL.createObjectURL(blob);
          resolve({ url, size: blob.size });
        },
        item.outputMime,
        quality
      );
    });
  },
};

/* ============================================================
   5. FILE LOADER — leitura de arquivos via FileReader
   ============================================================ */
const FileLoader = {
  /**
   * Carrega um File como HTMLImageElement
   * @param {File} file
   * @returns {Promise<{img: HTMLImageElement, width: number, height: number}>}
   */
  loadImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => resolve({ img, width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error(`Falha ao decodificar imagem: ${file.name}`));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error(`Falha ao ler arquivo: ${file.name}`));
      reader.readAsDataURL(file);
    });
  },

  /** Valida tipo e tamanho do arquivo */
  validate(file) {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      throw new Error(`Formato não suportado: ${file.type || 'desconhecido'}. Use JPG, PNG ou WEBP.`);
    }
    if (file.size > 50 * 1024 * 1024) {
      throw new Error(`Arquivo muito grande: ${formatBytes(file.size)}. Limite: 50 MB.`);
    }
  },

  /**
   * Processa uma lista de Files e retorna ImageItems
   * @param {FileList|File[]} files
   * @returns {Promise<ImageItem[]>}
   */
  async loadAll(files) {
    const results = [];
    for (const file of files) {
      try {
        this.validate(file);
        const { img, width, height } = await this.loadImage(file);
        results.push({
          id: uuid(),
          name: stripExtension(file.name),
          originalType: file.type,
          originalSize: file.size,
          width,
          height,
          img,
          processedUrl: null,
          processedSize: 0,
          outputMime: file.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
          quality: 0.85,
          resizeEnabled: false,
          targetWidth: null,
          targetHeight: null,
        });
      } catch (err) {
        Toast.show(err.message, 'error');
      }
    }
    return results;
  },
};

/* ============================================================
   6. TOAST NOTIFICATIONS
   ============================================================ */
const Toast = {
  icons: {
    success: `<svg class="toast__icon" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/></svg>`,
    error: `<svg class="toast__icon" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clip-rule="evenodd"/></svg>`,
    info: `<svg class="toast__icon" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"/></svg>`,
  },

  /** @param {string} message @param {'success'|'error'|'info'} type @param {number} duration */
  show(message, type = 'info', duration = 3500) {
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.innerHTML = `${this.icons[type]}<span>${message}</span>`;
    DOM.toastStack().appendChild(el);

    const remove = () => {
      el.classList.add('leaving');
      el.addEventListener('animationend', () => el.remove(), { once: true });
    };

    const timer = setTimeout(remove, duration);
    el.addEventListener('click', () => { clearTimeout(timer); remove(); });
  },
};

/* ============================================================
   7. UI UPDATERS — funções que atualizam o DOM a partir do state
   ============================================================ */
const UI = {
  /** Mostra/oculta o workspace e a zona de upload */
  toggleWorkspace(show) {
    DOM.uploadSection().hidden = show;
    DOM.workspace().hidden = !show;
  },

  /** Atualiza a prévia (original e processada) para o item ativo */
  updatePreview(item) {
    DOM.imgOriginal().src = item.img.src;
    DOM.dimensionText().textContent = `${item.width} × ${item.height}px`;
    DOM.typeText().textContent = item.originalType.replace('image/', '').toUpperCase();

    if (item.processedUrl) {
      DOM.imgProcessed().src = item.processedUrl;
    }
  },

  /** Atualiza barras de tamanho e badges de economia */
  updateSizeInfo(item) {
    const orig = item.originalSize;
    const proc = item.processedSize;

    DOM.sizeOriginal().textContent = formatBytes(orig);
    DOM.sizeProcessed().textContent = proc ? formatBytes(proc) : '—';

    // Barras proporcionais
    const max = Math.max(orig, proc || 0);
    DOM.barOriginal().style.width = max ? `${(orig / max) * 100}%` : '0%';
    DOM.barProcessed().style.width = (max && proc) ? `${(proc / max) * 100}%` : '0%';

    if (proc) {
      const pct = ((orig - proc) / orig) * 100;
      const saved = orig - proc;
      const badge = DOM.savingsBadge();
      if (pct > 0) {
        badge.textContent = `−${pct.toFixed(1)}%`;
        badge.className = 'savings-badge';
        DOM.savingsText().textContent = `economia de ${formatBytes(saved)}`;
      } else {
        badge.textContent = `+${Math.abs(pct).toFixed(1)}%`;
        badge.className = 'savings-badge negative';
        DOM.savingsText().textContent = `aumento de ${formatBytes(Math.abs(saved))}`;
      }
      DOM.sizeSavings().hidden = false;
    } else {
      DOM.sizeSavings().hidden = true;
    }
  },

  /** Atualiza controles (format, quality, resize, filename) com valores do item ativo */
  syncControlsToItem(item) {
    // Formato
    DOM.formatSelector().querySelectorAll('.format-btn').forEach(btn => {
      const isActive = btn.dataset.format === item.outputMime;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', String(isActive));
    });

    // Qualidade
    const pct = Math.round(item.quality * 100);
    DOM.qualitySlider().value = pct;
    DOM.qualityValue().textContent = `${pct}%`;
    DOM.qualitySlider().style.setProperty('--pct', `${pct}%`);

    // PNG: desabilita slider de qualidade
    const isPng = item.outputMime === 'image/png';
    DOM.qualityGroup().style.opacity = isPng ? '.45' : '1';
    DOM.qualitySlider().disabled = isPng;
    DOM.qualityHint().textContent = isPng
      ? 'PNG é lossless — qualidade não se aplica'
      : 'Valores menores = arquivo menor, qualidade reduzida';

    // Resize
    DOM.resizeToggle().checked = item.resizeEnabled;
    DOM.resizeControls().hidden = !item.resizeEnabled;
    DOM.resizeWidth().value = item.targetWidth ?? '';
    DOM.resizeHeight().value = item.targetHeight ?? '';

    // Filename
    DOM.filenameInput().value = item.name;
    DOM.filenameExt().textContent = '.' + mimeToExt(item.outputMime);
  },

  /** Renderiza as abas do modo batch */
  renderBatchTabs() {
    const list = DOM.batchTabList();
    list.innerHTML = '';
    AppState.items.forEach((item, i) => {
      const tab = document.createElement('button');
      tab.className = 'batch-tab' + (i === AppState.activeIndex ? ' active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', i === AppState.activeIndex);
      tab.innerHTML = `
        <span>${item.name.length > 14 ? item.name.slice(0, 12) + '…' : item.name}</span>
        <button class="batch-tab__close" data-idx="${i}" title="Remover" aria-label="Remover ${item.name}">✕</button>
      `;
      tab.addEventListener('click', (e) => {
        if (e.target.classList.contains('batch-tab__close')) return;
        switchActiveItem(i);
      });
      list.appendChild(tab);
    });

    // Eventos de fechar dentro das abas
    list.querySelectorAll('.batch-tab__close').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeItem(parseInt(btn.dataset.idx));
      });
    });

    // Mostrar contador no botão de baixar todas
    const count = AppState.items.filter(it => it.processedUrl).length;
    DOM.downloadAllCount().textContent = count;
    DOM.downloadAllBtn().hidden = AppState.items.length < 2;
  },

  /** Atualiza botão de download */
  updateDownloadBtn(enabled) {
    DOM.downloadBtn().disabled = !enabled;
  },

  /** Mostra/oculta overlay de carregamento na prévia */
  setProcessing(active) {
    DOM.processingOverlay().classList.toggle('active', active);
  },
};

/* ============================================================
   8. PROCESSING PIPELINE — orquestra o fluxo de processamento
   ============================================================ */
let processingTimeout = null;

/**
 * Dispara o processamento do item ativo com debounce (300ms)
 * para não sobrecarregar durante drag do slider
 */
function scheduleProcessing() {
  clearTimeout(processingTimeout);
  processingTimeout = setTimeout(() => processActiveItem(), 300);
}

/** Processa o item ativo imediatamente */
async function processActiveItem() {
  const item = AppState.active;
  if (!item) return;

  UI.setProcessing(true);
  UI.updateDownloadBtn(false);

  try {
    const { url, size } = await ImageProcessor.process(item);
    item.processedUrl = url;
    item.processedSize = size;
    DOM.imgProcessed().src = url;
    UI.updateSizeInfo(item);
    UI.updateDownloadBtn(true);
    if (AppState.isBatchMode) UI.renderBatchTabs();
  } catch (err) {
    Toast.show(`Erro ao processar: ${err.message}`, 'error');
  } finally {
    UI.setProcessing(false);
  }
}

/* ============================================================
   9. BATCH MANAGEMENT — adicionar / remover / trocar itens
   ============================================================ */

/** Adiciona novos itens ao state e atualiza UI */
async function addItems(files) {
  const newItems = await FileLoader.loadAll(files);
  if (!newItems.length) return;

  AppState.items.push(...newItems);
  AppState.activeIndex = AppState.items.length - 1;

  UI.toggleWorkspace(true);

  const showTabs = AppState.isBatchMode && AppState.items.length > 1;
  DOM.batchTabs().hidden = !showTabs;

  loadActiveItem();
  if (showTabs) UI.renderBatchTabs();
}

/** Troca o item ativo */
function switchActiveItem(index) {
  if (index < 0 || index >= AppState.items.length) return;
  AppState.activeIndex = index;
  loadActiveItem();
  UI.renderBatchTabs();
}

/** Remove um item pelo índice */
function removeItem(index) {
  const item = AppState.items[index];
  if (item?.processedUrl) URL.revokeObjectURL(item.processedUrl);
  AppState.items.splice(index, 1);

  if (!AppState.items.length) {
    resetAll();
    return;
  }

  AppState.activeIndex = Math.min(AppState.activeIndex, AppState.items.length - 1);
  loadActiveItem();
  UI.renderBatchTabs();
}

/** Carrega controles e processa o item ativo atual */
function loadActiveItem() {
  const item = AppState.active;
  if (!item) return;
  UI.updatePreview(item);
  UI.syncControlsToItem(item);
  UI.updateSizeInfo(item);
  processActiveItem();
}

/** Reseta tudo para o estado inicial */
function resetAll() {
  // Revogar URLs de blob para liberar memória
  AppState.items.forEach(item => {
    if (item.processedUrl) URL.revokeObjectURL(item.processedUrl);
  });
  AppState.items = [];
  AppState.activeIndex = 0;

  DOM.fileInput().value = '';
  DOM.imgOriginal().src = '';
  DOM.imgProcessed().src = '';

  UI.toggleWorkspace(false);
  DOM.batchTabs().hidden = true;
  DOM.batchTabList().innerHTML = '';
  UI.updateDownloadBtn(false);
  UI.updateSizeInfo({ originalSize: 0, processedSize: 0 });
}

/* ============================================================
   10. DOWNLOAD — geração e trigger de download
   ============================================================ */

/** Faz download de um único item */
function downloadItem(item) {
  if (!item?.processedUrl) return;
  const ext = mimeToExt(item.outputMime);
  const name = sanitizeFilename(DOM.filenameInput().value || item.name);
  const link = document.createElement('a');
  link.href = item.processedUrl;
  link.download = `${name}.${ext}`;
  link.click();
  Toast.show(`Download iniciado: ${name}.${ext}`, 'success');
}

/** Faz download de todos os itens processados em sequência */
async function downloadAll() {
  const processed = AppState.items.filter(it => it.processedUrl);
  if (!processed.length) {
    Toast.show('Nenhuma imagem processada ainda.', 'info');
    return;
  }

  // Dispara downloads com pequeno delay para não bloquear o browser
  for (let i = 0; i < processed.length; i++) {
    await new Promise(r => setTimeout(r, i * 200));
    const item = processed[i];
    const ext = mimeToExt(item.outputMime);
    const link = document.createElement('a');
    link.href = item.processedUrl;
    link.download = `${sanitizeFilename(item.name)}.${ext}`;
    link.click();
  }

  Toast.show(`${processed.length} imagens baixadas!`, 'success');
}

/* ============================================================
   11. SPLIT VIEW DRAG — interação de arraste no divisor
   ============================================================ */
function initSplitViewDrag() {
  const divider = DOM.previewDivider();
  const container = DOM.previewContainer();
  let dragging = false;

  const onMove = (clientX) => {
    if (!dragging) return;
    const rect = container.getBoundingClientRect();
    const pct = Math.min(95, Math.max(5, ((clientX - rect.left) / rect.width) * 100));

    // Clip do painel original pela porcentagem
    DOM.paneOriginal().style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    divider.style.left = `${pct}%`;
  };

  divider.addEventListener('mousedown', (e) => { dragging = true; e.preventDefault(); });
  divider.addEventListener('touchstart', (e) => { dragging = true; }, { passive: true });

  window.addEventListener('mousemove', (e) => onMove(e.clientX));
  window.addEventListener('touchmove', (e) => onMove(e.touches[0].clientX), { passive: true });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('touchend', () => { dragging = false; });
}

/* ============================================================
   12. EVENT BINDING — ligação de todos os eventos ao DOM
   ============================================================ */
function bindEvents() {

  /* — Upload via botão — */
  DOM.fileInput().addEventListener('change', (e) => {
    if (e.target.files.length) addItems(e.target.files);
  });

  /* — Drag & Drop — */
  const zone = DOM.uploadZone();

  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', (e) => {
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
    if (files.length) addItems(files);
    else Toast.show('Nenhum arquivo de imagem detectado.', 'error');
  });

  // Teclado acessível na zona de upload
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') DOM.fileInput().click();
  });

  /* — Drag & Drop na janela toda (workspace aberto) — */
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!DOM.workspace().hidden) {
      const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
      if (files.length) addItems(files);
    }
  });

  /* — Adicionar mais arquivos (batch) — */
  DOM.addMoreFiles().addEventListener('click', () => DOM.addMoreInput().click());
  DOM.addMoreInput().addEventListener('change', (e) => {
    if (e.target.files.length) addItems(e.target.files);
  });

  /* — Seleção de formato — */
  DOM.formatSelector().addEventListener('click', (e) => {
    const btn = e.target.closest('.format-btn');
    if (!btn) return;
    const item = AppState.active;
    if (!item) return;

    item.outputMime = btn.dataset.format;
    DOM.filenameExt().textContent = '.' + mimeToExt(item.outputMime);
    UI.syncControlsToItem(item);
    scheduleProcessing();
  });

  /* — Slider de qualidade — */
  DOM.qualitySlider().addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    const item = AppState.active;
    if (!item) return;

    item.quality = val / 100;
    DOM.qualityValue().textContent = `${val}%`;
    e.target.style.setProperty('--pct', `${val}%`);
    scheduleProcessing();
  });

  /* — Toggle de redimensionamento — */
  DOM.resizeToggle().addEventListener('change', (e) => {
    const item = AppState.active;
    if (!item) return;
    item.resizeEnabled = e.target.checked;
    DOM.resizeControls().hidden = !item.resizeEnabled;
    if (!item.resizeEnabled) {
      DOM.resizeWidth().value = '';
      DOM.resizeHeight().value = '';
      item.targetWidth = null;
      item.targetHeight = null;
    }
    scheduleProcessing();
  });

  /* — Inputs de resize — */
  const onResizeInput = () => {
    const item = AppState.active;
    if (!item) return;
    item.targetWidth = parseInt(DOM.resizeWidth().value) || null;
    item.targetHeight = parseInt(DOM.resizeHeight().value) || null;

    // Sincronizar proporcionalmente se link ativo
    const linked = DOM.resizeLinkBtn().getAttribute('aria-pressed') === 'true';
    if (linked && item.targetWidth && document.activeElement === DOM.resizeWidth()) {
      const h = Math.round(item.targetWidth * (item.height / item.width));
      item.targetHeight = h;
      DOM.resizeHeight().value = h;
    } else if (linked && item.targetHeight && document.activeElement === DOM.resizeHeight()) {
      const w = Math.round(item.targetHeight * (item.width / item.height));
      item.targetWidth = w;
      DOM.resizeWidth().value = w;
    }

    scheduleProcessing();
  };

  DOM.resizeWidth().addEventListener('input', onResizeInput);
  DOM.resizeHeight().addEventListener('input', onResizeInput);

  /* — Link de proporção — */
  DOM.resizeLinkBtn().addEventListener('click', () => {
    const curr = DOM.resizeLinkBtn().getAttribute('aria-pressed') === 'true';
    DOM.resizeLinkBtn().setAttribute('aria-pressed', String(!curr));
  });

  /* — Nome do arquivo — */
  DOM.filenameInput().addEventListener('input', (e) => {
    const item = AppState.active;
    if (item) item.name = e.target.value;
  });

  /* — Botão de download — */
  DOM.downloadBtn().addEventListener('click', () => {
    downloadItem(AppState.active);
  });

  /* — Baixar todas — */
  DOM.downloadAllBtn().addEventListener('click', downloadAll);

  /* — Reset — */
  DOM.resetBtn().addEventListener('click', () => {
    if (AppState.items.length && !confirm('Remover todas as imagens?')) return;
    resetAll();
  });

  /* — View toggle (split / original / processed) — */
  DOM.viewToggle().addEventListener('click', (e) => {
    const btn = e.target.closest('.view-toggle__btn');
    if (!btn) return;
    const view = btn.dataset.view;
    DOM.viewToggle().querySelectorAll('.view-toggle__btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    DOM.previewContainer().dataset.view = view;
    // Resetar clip do split quando mudar de modo
    if (view === 'split') {
      DOM.paneOriginal().style.clipPath = 'inset(0 50% 0 0)';
      DOM.previewDivider().style.left = '50%';
    }
  });

  /* — Toggle de tema — */
  DOM.themeToggle().addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('imageforge-theme', next);
    DOM.iconSun().style.display = next === 'light' ? 'none' : '';
    DOM.iconMoon().style.display = next === 'light' ? '' : 'none';
  });

  /* — Toggle de modo batch — */
  DOM.batchToggle().addEventListener('click', () => {
    AppState.isBatchMode = !AppState.isBatchMode;
    DOM.batchToggle().style.color = AppState.isBatchMode ? 'var(--accent)' : '';

    const showTabs = AppState.isBatchMode && AppState.items.length > 1;
    DOM.batchTabs().hidden = !showTabs;
    if (showTabs) UI.renderBatchTabs();

    Toast.show(
      AppState.isBatchMode ? 'Modo batch ativado — carregue múltiplas imagens' : 'Modo batch desativado',
      'info'
    );
  });

  /* — Colar imagem do clipboard (Ctrl+V) — */
  document.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items ?? [])];
    const imageItems = items.filter(it => it.type.startsWith('image/'));
    if (imageItems.length) {
      const files = imageItems.map(it => it.getAsFile()).filter(Boolean);
      if (files.length) {
        addItems(files);
        Toast.show('Imagem colada da área de transferência!', 'success');
      }
    }
  });
}

/* ============================================================
   13. INIT — ponto de entrada
   ============================================================ */
function init() {
  // Restaurar tema salvo
  const savedTheme = localStorage.getItem('imageforge-theme') ?? 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  DOM.iconSun().style.display = savedTheme === 'light' ? 'none' : '';
  DOM.iconMoon().style.display = savedTheme === 'light' ? '' : 'none';

  // Estado inicial do split view
  DOM.previewContainer().dataset.view = 'split';

  // Vincular eventos
  bindEvents();

  // Drag no divisor
  initSplitViewDrag();

  // Inicializar barra de qualidade visual
  const slider = DOM.qualitySlider();
  slider.style.setProperty('--pct', `${slider.value}%`);

  console.info('%cImageForge iniciado ✓', 'color:#f0a500;font-weight:bold;font-size:14px;');
}

/* Executa quando DOM estiver pronto */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
