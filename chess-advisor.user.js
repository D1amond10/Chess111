// ==UserScript==
// @name         Chess Advisor — Instant Stockfish (Chess.com & Lichess)
// @namespace    local.chess.advisor.sf.instant
// @version      3.0
// @description  Мгновенный локальный Stockfish в браузере (Web Worker) + облачный резерв, стрелка и озвучка для Chess.com и Lichess
// @match        https://www.chess.com/*
// @match        https://lichess.org/*
// @grant        GM_xmlhttpRequest
// @connect      cdnjs.cloudflare.com
// @connect      chess-api.com
// @connect      stockfish.online
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const IS_CHESS_COM = location.hostname.includes('chess.com');
  const IS_LICHESS = location.hostname.includes('lichess.org');
  const STOCKFISH_URL = 'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js';

  const state = {
    enabled: true,
    voice: true,
    showArrow: true,
    onlyMyTurn: true,
    movetime: 120, // мс на расчёт хода
    lastFen: '',
    lastMove: null,
    lastBoardInfo: null,
    debounceTimer: null,
  };

  const fenCache = new Map();

  const PIECE_NAMES_RU = {
    p: 'Пешка', n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', k: 'Король',
  };
  const PIECE_ICONS = {
    P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔',
    p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚',
  };
  const FILE_SPEECH_RU = {
    a: 'а', b: 'бэ', c: 'цэ', d: 'дэ', e: 'е', f: 'эф', g: 'жэ', h: 'аш',
  };
  const PROMO_SPEECH_RU = {
    q: 'ферзя', r: 'ладью', b: 'слона', n: 'коня',
  };

  // --- Стили панели ---
  const style = document.createElement('style');
  style.textContent = `
    #ca-panel {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 999999;
      width: 256px;
      padding: 10px 12px;
      background: rgba(24, 24, 28, 0.94);
      backdrop-filter: blur(8px);
      color: #f1f5f9;
      border: 1px solid #3f3f46;
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      user-select: none;
      box-sizing: border-box;
    }
    #ca-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
      cursor: move;
      gap: 6px;
    }
    .ca-title {
      font-size: 13px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    #ca-badge {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 5px;
      border-radius: 4px;
      background: #27272a;
      color: #fbbf24;
    }
    #ca-badge.is-local { color: #4ade80; }
    #ca-badge.is-cloud { color: #60a5fa; }
    .ca-header-btns {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .ca-icon-btn {
      background: #27272a;
      color: #e4e4e7;
      border: 1px solid #3f3f46;
      border-radius: 6px;
      padding: 2px 6px;
      font-size: 11px;
      cursor: pointer;
    }
    .ca-icon-btn:hover { background: #323238; }
    #ca-toggle {
      background: #22c55e;
      color: #052e16;
      border: none;
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    #ca-toggle.is-off {
      background: #ef4444;
      color: #ffffff;
    }
    #ca-move {
      font-size: 21px;
      font-weight: 700;
      color: #4ade80;
      text-align: center;
      padding: 8px 6px;
      background: #111114;
      border: 1px solid #27272a;
      border-radius: 6px;
      margin-bottom: 6px;
      letter-spacing: 0.3px;
    }
    #ca-eval {
      font-size: 12px;
      color: #a1a1aa;
      text-align: center;
      margin-bottom: 8px;
    }
    .ca-actions {
      display: flex;
      gap: 6px;
      margin-bottom: 8px;
    }
    .ca-btn {
      flex: 1;
      background: #27272a;
      color: #e4e4e7;
      border: 1px solid #3f3f46;
      border-radius: 6px;
      padding: 5px 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .ca-btn:hover { background: #323238; }
    .ca-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #d4d4d8;
    }
    .ca-check {
      display: flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      white-space: nowrap;
    }
    #ca-myturn {
      accent-color: #22c55e;
      cursor: pointer;
    }
    #ca-speed {
      background: #27272a;
      color: #ffffff;
      border: 1px solid #3f3f46;
      border-radius: 4px;
      padding: 2px 4px;
      font-size: 11px;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  // --- HTML панели ---
  const panel = document.createElement('div');
  panel.id = 'ca-panel';
  panel.innerHTML = `
    <div id="ca-header">
      <div class="ca-title">
        <span>♟ Stockfish</span>
        <span id="ca-badge">Загрузка...</span>
      </div>
      <div class="ca-header-btns">
        <button id="ca-retry" class="ca-icon-btn" type="button" title="Пересчитать ход">↻</button>
        <button id="ca-toggle" type="button">ВКЛ</button>
      </div>
    </div>
    <div id="ca-move">Жду доску...</div>
    <div id="ca-eval">Инициализация движка...</div>
    <div class="ca-actions">
      <button id="ca-voice" class="ca-btn" type="button">🔊 Голос</button>
      <button id="ca-arrow" class="ca-btn" type="button">↗ Стрелка</button>
    </div>
    <div class="ca-footer">
      <label class="ca-check">
        <input id="ca-myturn" type="checkbox" checked />
        <span>Мой ход</span>
      </label>
      <select id="ca-speed" title="Время расчёта">
        <option value="50">⚡ 50 мс (Пуля)</option>
        <option value="120" selected>⚡ 120 мс (Быстро)</option>
        <option value="300">🎯 300 мс (Точно)</option>
        <option value="700">🧠 700 мс (Глубоко)</option>
      </select>
    </div>
  `;
  document.body.appendChild(panel);

  const elBadge = panel.querySelector('#ca-badge');
  const elMove = panel.querySelector('#ca-move');
  const elEval = panel.querySelector('#ca-eval');
  const btnToggle = panel.querySelector('#ca-toggle');
  const btnRetry = panel.querySelector('#ca-retry');
  const btnVoice = panel.querySelector('#ca-voice');
  const btnArrow = panel.querySelector('#ca-arrow');
  const chkMyTurn = panel.querySelector('#ca-myturn');
  const selSpeed = panel.querySelector('#ca-speed');

  // Перетаскивание панели
  (() => {
    const header = panel.querySelector('#ca-header');
    let dx = 0, dy = 0, dragging = false;
    header.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      dragging = true;
      const r = panel.getBoundingClientRect();
      dx = e.clientX - r.left;
      dy = e.clientY - r.top;
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      panel.style.left = `${e.clientX - dx}px`;
      panel.style.top = `${e.clientY - dy}px`;
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
    window.addEventListener('mouseup', () => { dragging = false; });
  })();

  // --- SVG-стрелка поверх доски ---
  const svgNS = 'http://www.w3.org/2000/svg';
  const overlaySvg = document.createElementNS(svgNS, 'svg');
  overlaySvg.style.cssText = 'position:fixed;pointer-events:none;z-index:999990;top:0;left:0;width:0;height:0;';
  document.body.appendChild(overlaySvg);

  function clearArrow() {
    overlaySvg.innerHTML = '';
    overlaySvg.style.width = '0px';
    overlaySvg.style.height = '0px';
  }

  function drawArrow(uciMove, boardEl, isFlipped) {
    clearArrow();
    if (!state.showArrow || !state.enabled || !uciMove || !boardEl) return;

    const rect = boardEl.getBoundingClientRect();
    if (rect.width < 50) return;

    const sqSize = rect.width / 8;
    const toCoords = (sq) => {
      const f = sq.charCodeAt(0) - 97;
      const r = 8 - parseInt(sq[1], 10);
      const col = isFlipped ? 7 - f : f;
      const row = isFlipped ? 7 - r : r;
      return {
        x: col * sqSize + sqSize / 2,
        y: row * sqSize + sqSize / 2,
        left: col * sqSize,
        top: row * sqSize,
      };
    };

    const from = toCoords(uciMove.slice(0, 2));
    const to = toCoords(uciMove.slice(2, 4));

    overlaySvg.style.left = `${rect.left}px`;
    overlaySvg.style.top = `${rect.top}px`;
    overlaySvg.style.width = `${rect.width}px`;
    overlaySvg.style.height = `${rect.height}px`;
    overlaySvg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);

    overlaySvg.innerHTML = `
      <defs>
        <marker id="ca-arrowhead" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
          <polygon points="0 0, 4 2, 0 4" fill="rgba(34, 197, 94, 0.92)" />
        </marker>
      </defs>
      <rect x="${from.left}" y="${from.top}" width="${sqSize}" height="${sqSize}" fill="rgba(250, 204, 21, 0.35)" />
      <rect x="${to.left}" y="${to.top}" width="${sqSize}" height="${sqSize}" fill="rgba(34, 197, 94, 0.35)" />
      <line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}"
            stroke="rgba(34, 197, 94, 0.92)" stroke-width="${Math.max(6, sqSize * 0.14)}"
            stroke-linecap="round" marker-end="url(#ca-arrowhead)" />
    `;
  }

  // --- Быстрая озвучка хода ---
  function speakMove(uciMove, pieceChar) {
    if (!state.voice || !('speechSynthesis' in window)) return;
    const fromF = FILE_SPEECH_RU[uciMove[0]] || uciMove[0];
    const fromR = uciMove[1];
    const toF = FILE_SPEECH_RU[uciMove[2]] || uciMove[2];
    const toR = uciMove[3];
    const pieceName = pieceChar ? (PIECE_NAMES_RU[pieceChar.toLowerCase()] || '') : '';
    let phrase = `${pieceName} ${fromF} ${fromR}, ${toF} ${toR}`;
    if (uciMove[4] && PROMO_SPEECH_RU[uciMove[4]]) {
      phrase += ` в ${PROMO_SPEECH_RU[uciMove[4]]}`;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(phrase.trim());
    utter.lang = 'ru-RU';
    utter.rate = 1.25;
    window.speechSynthesis.speak(utter);
  }

  function renderMove(uci, info, evalLabel, shouldSpeak) {
    if (!uci || uci === '(none)' || uci.length < 4) return;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promo = uci[4] ? `=${uci[4].toUpperCase()}` : '';
    const pieceChar = getPieceAt(info.grid, from);
    const icon = pieceChar ? (PIECE_ICONS[pieceChar] || '') : '';

    elMove.textContent = `${icon} ${from} → ${to}${promo}`;
    if (evalLabel) elEval.textContent = evalLabel;

    state.lastMove = uci;
    state.lastBoardInfo = info;
    drawArrow(uci, info.boardEl, info.isFlipped);

    if (shouldSpeak) {
      speakMove(uci, pieceChar);
    }
  }

  // --- Вспомогательные функции доски ---
  function isValidGrid(grid) {
    let wk = 0, bk = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (grid[r][c] === 'K') wk++;
        else if (grid[r][c] === 'k') bk++;
      }
    }
    return wk === 1 && bk === 1;
  }

  function buildFen(grid, turn) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      let str = '';
      for (let c = 0; c < 8; c++) {
        const ch = grid[r][c];
        if (!ch) empty++;
        else {
          if (empty) { str += empty; empty = 0; }
          str += ch;
        }
      }
      if (empty) str += empty;
      rows.push(str);
    }

    let castling = '';
    if (grid[7][4] === 'K') {
      if (grid[7][7] === 'R') castling += 'K';
      if (grid[7][0] === 'R') castling += 'Q';
    }
    if (grid[0][4] === 'k') {
      if (grid[0][7] === 'r') castling += 'k';
      if (grid[0][0] === 'r') castling += 'q';
    }
    if (!castling) castling = '-';

    return `${rows.join('/')} ${turn} ${castling} - 0 1`;
  }

  function getPieceAt(grid, sq) {
    const c = sq.charCodeAt(0) - 97;
    const r = 8 - parseInt(sq[1], 10);
    if (r < 0 || r > 7 || c < 0 || c > 7) return null;
    return grid[r][c];
  }

  // --- Парсер Chess.com ---
  function readChessCom() {
    const board = document.querySelector('wc-chess-board, chess-board, .board');
    if (!board) return null;

    const root = board.shadowRoot || board;
    if (root.querySelector('.piece.dragging')) return null;

    const pieces = root.querySelectorAll('.piece');
    if (!pieces.length) return null;

    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    const isFlipped = board.classList.contains('flipped');

    for (const el of pieces) {
      let color = null, type = null, file = null, rank = null;
      for (const cls of el.classList) {
        const pm = cls.match(/^([wb])([pnbrqk])$/);
        if (pm) { color = pm[1]; type = pm[2]; }
        const sm = cls.match(/^square-(\d)(\d)$/);
        if (sm) { file = parseInt(sm[1], 10); rank = parseInt(sm[2], 10); }
      }
      if (color && type && file >= 1 && file <= 8 && rank >= 1 && rank <= 8) {
        grid[8 - rank][file - 1] = color === 'w' ? type.toUpperCase() : type;
      }
    }

    if (!isValidGrid(grid)) return null;

    let turn = null;
    const plies = document.querySelectorAll('[data-ply]');
    if (plies.length > 0) {
      let maxPly = 0;
      plies.forEach((p) => {
        const v = parseInt(p.getAttribute('data-ply'), 10);
        if (v > maxPly) maxPly = v;
      });
      if (maxPly > 0) turn = maxPly % 2 === 1 ? 'b' : 'w';
    }

    if (!turn) {
      const highlights = root.querySelectorAll('.highlight');
      for (const h of highlights) {
        for (const cls of h.classList) {
          const sm = cls.match(/^square-(\d)(\d)$/);
          if (sm) {
            const ch = grid[8 - parseInt(sm[2], 10)][parseInt(sm[1], 10) - 1];
            if (ch) turn = ch === ch.toUpperCase() ? 'b' : 'w';
          }
        }
      }
    }
    if (!turn) turn = 'w';

    return {
      boardEl: board,
      grid,
      isFlipped,
      myColor: isFlipped ? 'b' : 'w',
      turn,
      fen: buildFen(grid, turn),
    };
  }

  // --- Парсер Lichess ---
  function readLichess() {
    const board = document.querySelector('cg-board');
    if (!board) return null;
    if (board.querySelector('piece.dragging')) return null;

    const wrap = board.closest('.cg-wrap');
    const isFlipped = wrap ? wrap.classList.contains('orientation-black') : false;
    const rect = board.getBoundingClientRect();
    if (rect.width < 50) return null;

    const sqSize = rect.width / 8;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    const typeMap = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

    const pieces = board.querySelectorAll('piece:not(.ghost)');
    if (!pieces.length) return null;

    for (const p of pieces) {
      const isWhite = p.classList.contains('white');
      const isBlack = p.classList.contains('black');
      if (!isWhite && !isBlack) continue;

      let type = null;
      for (const [cls, ch] of Object.entries(typeMap)) {
        if (p.classList.contains(cls)) { type = ch; break; }
      }
      if (!type) continue;

      const pr = p.getBoundingClientRect();
      const col = Math.round((pr.left - rect.left) / sqSize);
      const row = Math.round((pr.top - rect.top) / sqSize);
      if (col < 0 || col > 7 || row < 0 || row > 7) continue;

      const r = isFlipped ? 7 - row : row;
      const c = isFlipped ? 7 - col : col;
      grid[r][c] = isWhite ? type.toUpperCase() : type;
    }

    if (!isValidGrid(grid)) return null;

    let turn = null;
    const lastMoves = board.querySelectorAll('square.last-move');
    for (const sq of lastMoves) {
      const sr = sq.getBoundingClientRect();
      const col = Math.round((sr.left - rect.left) / sqSize);
      const row = Math.round((sr.top - rect.top) / sqSize);
      if (col >= 0 && col <= 7 && row >= 0 && row <= 7) {
        const ch = grid[isFlipped ? 7 - row : row][isFlipped ? 7 - col : col];
        if (ch) turn = ch === ch.toUpperCase() ? 'b' : 'w';
      }
    }
    if (!turn) {
      if (document.querySelector('.rclock-white.rclock-turn')) turn = 'w';
      else if (document.querySelector('.rclock-black.rclock-turn')) turn = 'b';
    }
    if (!turn) {
      const kwdbCount = document.querySelectorAll('l4x kwdb').length;
      turn = kwdbCount % 2 === 1 ? 'b' : 'w';
    }

    return {
      boardEl: board,
      grid,
      isFlipped,
      myColor: isFlipped ? 'b' : 'w',
      turn,
      fen: buildFen(grid, turn),
    };
  }

  // --- Локальный Stockfish Web Worker ---
  const engine = {
    mode: 'loading', // 'loading' | 'local' | 'cloud'
    worker: null,
    ready: false,
    activeJob: null,
    queuedJob: null,
    watchdog: null,
  };

  function setCloudMode() {
    if (engine.mode === 'cloud') return;
    engine.mode = 'cloud';
    engine.ready = true;
    elBadge.textContent = '☁ Облако';
    elBadge.className = 'is-cloud';
    elEval.textContent = 'Готов (облачный SF)';
    state.lastFen = '';
    tick();
  }

  function startLocalJob(job) {
    engine.activeJob = job;
    clearTimeout(engine.watchdog);
    engine.watchdog = setTimeout(() => {
      if (engine.activeJob === job && engine.worker) {
        engine.worker.postMessage('stop');
      }
    }, job.movetime + 2000);

    engine.worker.postMessage(`position fen ${job.fen}`);
    engine.worker.postMessage(`go movetime ${job.movetime}`);
  }

  function initLocalStockfish() {
    const bootTimer = setTimeout(() => {
      if (engine.mode === 'loading') setCloudMode();
    }, 6000);

    GM_xmlhttpRequest({
      method: 'GET',
      url: STOCKFISH_URL,
      timeout: 5500,
      onload: (res) => {
        if (res.status < 200 || res.status >= 300 || !res.responseText) {
          clearTimeout(bootTimer);
          setCloudMode();
          return;
        }
        try {
          const blob = new Blob([res.responseText], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          const worker = new Worker(blobUrl);
          engine.worker = worker;

          worker.onerror = () => {
            clearTimeout(bootTimer);
            setCloudMode();
          };

          worker.onmessage = (e) => {
            const line = typeof e.data === 'string' ? e.data : '';
            if (!line) return;

            if (line === 'uciok') {
              worker.postMessage('setoption name Hash value 32');
              worker.postMessage('isready');
              return;
            }

            if (line === 'readyok') {
              if (engine.mode !== 'local') {
                clearTimeout(bootTimer);
                engine.mode = 'local';
                engine.ready = true;
                elBadge.textContent = '⚡ Локально';
                elBadge.className = 'is-local';
                elEval.textContent = 'Движок готов';
                state.lastFen = '';
                tick();
              }
              return;
            }

            const job = engine.activeJob;
            if (!job) return;

            // Промежуточный вывод (мгновенная стрелка ещё до завершения расчёта)
            if (line.startsWith('info ') && line.includes(' pv ') && !job.aborted) {
              const dMatch = line.match(/\bdepth (\d+)/);
              const pvMatch = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
              const cpMatch = line.match(/\bscore cp (-?\d+)/);
              const mateMatch = line.match(/\bscore mate (-?\d+)/);

              if (dMatch) job.depth = parseInt(dMatch[1], 10);
              if (mateMatch) {
                const m = parseInt(mateMatch[1], 10);
                job.scoreText = m > 0 ? `Мат в ${m}` : `Мат нам в ${Math.abs(m)}`;
              } else if (cpMatch) {
                const cp = parseInt(cpMatch[1], 10);
                const sign = job.info.turn === 'w' ? 1 : -1;
                const val = (cp * sign) / 100;
                job.scoreText = `${val > 0 ? '+' : ''}${val.toFixed(2)}`;
              }

              if (pvMatch) {
                const pvMove = pvMatch[1];
                if (job.depth >= 4 && pvMove !== job.lastPreviewMove) {
                  job.lastPreviewMove = pvMove;
                  const ms = Math.round(performance.now() - job.startTime);
                  const lbl = `${job.scoreText || '…'} · d${job.depth} · ${ms} мс`;
                  renderMove(pvMove, job.info, lbl, false);
                }
              }
              return;
            }

            // Финальный лучший ход
            if (line.startsWith('bestmove ')) {
              clearTimeout(engine.watchdog);
              const finished = engine.activeJob;
              engine.activeJob = null;

              if (!finished.aborted && finished.fen === state.lastFen) {
                const uci = line.split(' ')[1];
                const ms = Math.round(performance.now() - finished.startTime);
                const lbl = `${finished.scoreText || 'Готово'} · d${finished.depth || '?'} · ${ms} мс`;

                if (uci && uci !== '(none)') {
                  fenCache.set(`${finished.fen}|${finished.movetime}`, { uci, lbl });
                  if (fenCache.size > 300) fenCache.clear();
                  renderMove(uci, finished.info, lbl, true);
                } else {
                  elMove.textContent = 'Нет ходов';
                  clearArrow();
                }
              }

              if (engine.queuedJob) {
                const next = engine.queuedJob;
                engine.queuedJob = null;
                startLocalJob(next);
              }
            }
          };

          worker.postMessage('uci');
        } catch {
          clearTimeout(bootTimer);
          setCloudMode();
        }
      },
      onerror: () => {
        clearTimeout(bootTimer);
        setCloudMode();
      },
      ontimeout: () => {
        clearTimeout(bootTimer);
        setCloudMode();
      },
    });
  }

  // --- Облачный резерв (гонка двух API наперегонки) ---
  function queryChessApi(fen, depth) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: 'https://chess-api.com/v1',
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify({ fen, depth }),
        timeout: 4500,
        onload: (res) => {
          try {
            const d = JSON.parse(res.responseText);
            if (d?.move) {
              const score = d.mate != null
                ? `Мат в ${Math.abs(d.mate)}`
                : (d.eval != null ? `${Number(d.eval) > 0 ? '+' : ''}${Number(d.eval).toFixed(2)}` : '');
              resolve({ uci: d.move, score });
            } else reject(new Error('no move'));
          } catch (e) { reject(e); }
        },
        onerror: reject,
        ontimeout: reject,
      });
    });
  }

  function queryStockfishOnline(fen, depth) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `https://stockfish.online/api/s/v2.php?fen=${encodeURIComponent(fen)}&depth=${depth}`,
        timeout: 4500,
        onload: (res) => {
          try {
            const d = JSON.parse(res.responseText);
            if (d?.success && d.bestmove) {
              const parts = d.bestmove.split(' ');
              const uci = parts[1] || parts[0];
              const score = d.mate != null
                ? `Мат в ${Math.abs(d.mate)}`
                : (d.evaluation != null ? `${Number(d.evaluation) > 0 ? '+' : ''}${Number(d.evaluation).toFixed(2)}` : '');
              resolve({ uci, score });
            } else reject(new Error('no move'));
          } catch (e) { reject(e); }
        },
        onerror: reject,
        ontimeout: reject,
      });
    });
  }

  async function analyzeCloud(info) {
    const start = performance.now();
    const depth = state.movetime <= 120 ? 9 : (state.movetime <= 300 ? 11 : 13);
    elEval.textContent = 'Запрос в облако...';
    try {
      const res = await Promise.any([
        queryChessApi(info.fen, depth),
        queryStockfishOnline(info.fen, depth),
      ]);
      if (info.fen !== state.lastFen) return;
      const ms = Math.round(performance.now() - start);
      const lbl = `${res.score || 'Готово'} · ☁ ${ms} мс`;
      fenCache.set(`${info.fen}|${state.movetime}`, { uci: res.uci, lbl });
      renderMove(res.uci, info, lbl, true);
    } catch {
      if (info.fen === state.lastFen) {
        elEval.textContent = 'Ошибка сети (нажмите ↻)';
        state.lastFen = '';
      }
    }
  }

  // --- Запуск анализа ---
  function analyzePosition(info) {
    const cacheKey = `${info.fen}|${state.movetime}`;
    const cached = fenCache.get(cacheKey);
    if (cached) {
      renderMove(cached.uci, info, `${cached.lbl} (кэш)`, true);
      return;
    }

    if (engine.mode === 'local' && engine.ready) {
      const job = {
        fen: info.fen,
        info,
        movetime: state.movetime,
        startTime: performance.now(),
        depth: 0,
        scoreText: '',
        lastPreviewMove: null,
        aborted: false,
      };
      if (engine.activeJob) {
        engine.activeJob.aborted = true;
        engine.queuedJob = job;
        engine.worker.postMessage('stop');
      } else {
        startLocalJob(job);
      }
    } else if (engine.mode === 'cloud') {
      analyzeCloud(info);
    }
  }

  function tick() {
    if (!state.enabled || engine.mode === 'loading') return;

    const info = IS_CHESS_COM ? readChessCom() : (IS_LICHESS ? readLichess() : null);
    if (!info) return;

    if (state.onlyMyTurn && info.turn !== info.myColor) {
      if (state.lastFen !== info.fen) {
        state.lastFen = info.fen;
        state.lastMove = null;
        if (engine.activeJob && engine.worker) {
          engine.activeJob.aborted = true;
          engine.queuedJob = null;
          engine.worker.postMessage('stop');
        }
        clearArrow();
        elMove.textContent = 'Ход соперника';
        elEval.textContent = 'Ожидание...';
      }
      return;
    }

    if (info.fen !== state.lastFen) {
      state.lastFen = info.fen;
      analyzePosition(info);
    }
  }

  function scheduleTick() {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(tick, 25);
  }

  // --- Обработчики кнопок ---
  btnToggle.addEventListener('click', () => {
    state.enabled = !state.enabled;
    btnToggle.textContent = state.enabled ? 'ВКЛ' : 'ВЫКЛ';
    btnToggle.classList.toggle('is-off', !state.enabled);
    if (!state.enabled) {
      clearArrow();
      window.speechSynthesis?.cancel();
    } else {
      state.lastFen = '';
      tick();
    }
  });

  btnRetry.addEventListener('click', () => {
    fenCache.delete(`${state.lastFen}|${state.movetime}`);
    state.lastFen = '';
    tick();
  });

  btnVoice.addEventListener('click', () => {
    state.voice = !state.voice;
    btnVoice.textContent = state.voice ? '🔊 Голос' : '🔇 Без звука';
    if (!state.voice) window.speechSynthesis?.cancel();
  });

  btnArrow.addEventListener('click', () => {
    state.showArrow = !state.showArrow;
    btnArrow.textContent = state.showArrow ? '↗ Стрелка' : '✕ Без стрелки';
    if (!state.showArrow) clearArrow();
    else if (state.lastMove && state.lastBoardInfo) {
      drawArrow(state.lastMove, state.lastBoardInfo.boardEl, state.lastBoardInfo.isFlipped);
    }
  });

  chkMyTurn.addEventListener('change', () => {
    state.onlyMyTurn = chkMyTurn.checked;
    state.lastFen = '';
    tick();
  });

  selSpeed.addEventListener('change', () => {
    state.movetime = parseInt(selSpeed.value, 10);
    state.lastFen = '';
    tick();
  });

  const syncArrow = () => {
    if (state.showArrow && state.lastMove && state.lastBoardInfo) {
      drawArrow(state.lastMove, state.lastBoardInfo.boardEl, state.lastBoardInfo.isFlipped);
    }
  };
  window.addEventListener('resize', syncArrow);
  window.addEventListener('scroll', syncArrow, true);

  const observer = new MutationObserver(scheduleTick);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true });
  setInterval(tick, 150);

  // Старт локального Stockfish
  initLocalStockfish();
})();
