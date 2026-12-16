// ==UserScript==
// @name         Chess Advisor — Instant Stockfish (Chess.com & Lichess)
// @namespace    local.chess.advisor.sf.instant
// @version      3.1
// @description  Мгновенный локальный Stockfish в браузере (Web Worker) + облачный резерв, стрелка, озвучка и скрытие панели для Chess.com и Lichess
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

  // --- Стили панели и кнопки-точки ---
  const style = document.createElement('style');
  style.textContent = `
    #ca-panel {
      position: fixed;
      right: 16px;
      bottom: 34px;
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
    #ca-panel.is-hidden {
      display: none;
    }
    #ca-dot {
      position: fixed;
      right: 10px;
      bottom: 10px;
      z-index: 1000000;
      width: 14px;
      height: 14px;
      padding: 0;
      border-radius: 50%;
      background: rgba(34, 197, 94, 0.35);
      border: 1px solid rgba(255, 255, 255, 0.25);
      cursor: pointer;
      transition: opacity 0.15s, transform 0.15s, background 0.15s;
    }
    #ca-dot:hover {
      background: rgba(34, 197, 94, 0.85);
      transform: scale(1.2);
    }
    #ca-dot.is-panel-hidden {
      background: rgba(161, 161, 170, 0.3);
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

  // --- Кнопка-точка скрытия панели ---
  const dotBtn = document.createElement('button');
  dotBtn.id = 'ca-dot';
  dotBtn.type = 'button';
  dotBtn.title = 'Скрыть / показать панель';
  document.body.appendChild(dotBtn);

  const elBadge = panel.querySelector('#ca-badge');
  const elMove = panel.querySelector('#ca-move');
  const elEval = panel.querySelector('#ca-eval');
  const btnToggle = panel.querySelector('#ca-toggle');
  const btnRetry = panel.querySelector('#ca-retry');
  const btnVoice = panel.querySelector('#ca-voice');
  const btnArrow = panel.querySelector('#ca-arrow');
  const chkMyTurn = panel.querySelector('#ca-myturn');
  const selSpeed = panel.querySelector('#ca-speed');

  dotBtn.addEventListener('click', () => {
    const hidden = panel.classList.toggle('is-hidden');
    dotBtn.classList.toggle('is-panel-hidden', hidden);
    if (hidden) {
      clearArrow();
    } else if (state.lastMove && state.lastBoardInfo) {
      drawArrow(state.lastMove, state.lastBoardInfo.boardEl, state.lastBoardInfo.isFlipped);
    }
  });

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
    if (!state.showArrow || !state.enabled || panel.classList.contains('is-hidden') || !uciMove || !boardEl) return;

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
            const f = parseInt(sm[1], 10);
            const r = parseInt(sm[2], 10);
            const piece = grid[8 - r]?.[f - 1];
            if (piece) {
              turn = piece === piece.toUpperCase() ? 'b' : 'w';
              break;
            }
          }
        }
        if (turn) break;
      }
    }

    if (!turn) turn = 'w';

    const myColor = isFlipped ? 'b' : 'w';
    return {
      boardEl: board,
      grid,
      turn,
      isFlipped,
      isMyTurn: turn === myColor,
      fen: buildFen(grid, turn),
    };
  }

  // --- Парсер Lichess ---
  function readLichess() {
    const board = document.querySelector('cg-board');
    if (!board) return null;

    const wrap = board.closest('.cg-wrap');
    const isFlipped = wrap ? wrap.classList.contains('orientation-black') : false;
    const rect = board.getBoundingClientRect();
    if (rect.width < 50) return null;

    const sqSize = rect.width / 8;
    const pieces = board.querySelectorAll('piece');
    if (!pieces.length) return null;

    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    const roleMap = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

    for (const el of pieces) {
      if (el.classList.contains('dragging') || el.classList.contains('ghost')) continue;
      const isWhite = el.classList.contains('white');
      const isBlack = el.classList.contains('black');
      if (!isWhite && !isBlack) continue;

      let type = null;
      for (const [role, ch] of Object.entries(roleMap)) {
        if (el.classList.contains(role)) { type = ch; break; }
      }
      if (!type) continue;

      const m = (el.style.transform || '').match(/translate\(\s*([\d.-]+)px,\s*([\d.-]+)px\s*\)/);
      if (!m) continue;

      const col = Math.round(parseFloat(m[1]) / sqSize);
      const row = Math.round(parseFloat(m[2]) / sqSize);
      if (col < 0 || col > 7 || row < 0 || row > 7) continue;

      const file = isFlipped ? 7 - col : col;
      const rank = isFlipped ? row : 7 - row;
      grid[7 - rank][file] = isWhite ? type.toUpperCase() : type;
    }

    if (!isValidGrid(grid)) return null;

    let turn = null;
    const moveNodes = document.querySelectorAll('l4x kwdb, rm6 kwdb');
    if (moveNodes.length > 0) {
      turn = moveNodes.length % 2 === 1 ? 'b' : 'w';
    } else {
      turn = 'w';
    }

    const myColor = isFlipped ? 'b' : 'w';
    return {
      boardEl: board,
      grid,
      turn,
      isFlipped,
      isMyTurn: turn === myColor,
      fen: buildFen(grid, turn),
    };
  }

  function readBoard() {
    if (IS_CHESS_COM) return readChessCom();
    if (IS_LICHESS) return readLichess();
    return null;
  }

  // --- Локальный Stockfish (Web Worker) + облачный резерв ---
  let sfWorker = null;
  let sfReady = false;
  let pendingResolve = null;
  let lastScoreLabel = '';

  function setBadge(text, cls) {
    elBadge.textContent = text;
    elBadge.className = cls || '';
  }

  function initStockfish() {
    GM_xmlhttpRequest({
      method: 'GET',
      url: STOCKFISH_URL,
      onload: (res) => {
        try {
          const blob = new Blob([res.responseText], { type: 'application/javascript' });
          const workerUrl = URL.createObjectURL(blob);
          sfWorker = new Worker(workerUrl);

          sfWorker.onmessage = (e) => {
            const line = String(e.data || '');
            if (line === 'uciok') {
              sfReady = true;
              setBadge('Local', 'is-local');
              elEval.textContent = 'Движок готов';
              scheduleCheck(true);
            } else if (line.startsWith('info ') && line.includes(' score ')) {
              const mateM = line.match(/score mate (-?\d+)/);
              const cpM = line.match(/score cp (-?\d+)/);
              if (mateM) {
                lastScoreLabel = `Мат в ${Math.abs(parseInt(mateM[1], 10))}`;
              } else if (cpM) {
                const val = (parseInt(cpM[1], 10) / 100).toFixed(2);
                lastScoreLabel = `Оценка: ${val > 0 ? '+' : ''}${val}`;
              }
            } else if (line.startsWith('bestmove ')) {
              const best = line.split(' ')[1];
              if (pendingResolve) {
                const fn = pendingResolve;
                pendingResolve = null;
                fn({ move: best, evalLabel: lastScoreLabel || 'Local Stockfish' });
              }
            }
          };

          sfWorker.postMessage('uci');
        } catch (err) {
          setBadge('Cloud', 'is-cloud');
          elEval.textContent = 'Облачный режим';
        }
      },
      onerror: () => {
        setBadge('Cloud', 'is-cloud');
        elEval.textContent = 'Облачный режим';
      },
    });
  }

  function solveLocal(fen, movetime) {
    return new Promise((resolve, reject) => {
      if (!sfWorker || !sfReady) return reject(new Error('No local worker'));
      lastScoreLabel = '';
      pendingResolve = resolve;
      sfWorker.postMessage('stop');
      sfWorker.postMessage(`position fen ${fen}`);
      sfWorker.postMessage(`go movetime ${movetime}`);
    });
  }

  function solveCloud(fen) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: 'https://chess-api.com/v1',
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify({ fen, depth: 12 }),
        onload: (res) => {
          try {
            const data = JSON.parse(res.responseText);
            if (data && data.move) {
              const evalStr = data.mate
                ? `Мат в ${Math.abs(data.mate)}`
                : (typeof data.eval === 'number' ? `Оценка: ${data.eval > 0 ? '+' : ''}${data.eval.toFixed(2)}` : 'Cloud API');
              resolve({ move: data.move, evalLabel: evalStr });
              return;
            }
          } catch (_) {}
          reject(new Error('Cloud API failed'));
        },
        onerror: () => reject(new Error('Network error')),
      });
    });
  }

  async function analyzePosition(info, force) {
    if (!state.enabled) return;
    if (state.onlyMyTurn && !info.isMyTurn) {
      elMove.textContent = 'Ход соперника...';
      clearArrow();
      return;
    }

    if (!force && fenCache.has(info.fen)) {
      const cached = fenCache.get(info.fen);
      renderMove(cached.move, info, cached.evalLabel, true);
      return;
    }

    elEval.textContent = 'Считаю...';
    try {
      const result = sfReady
        ? await solveLocal(info.fen, state.movetime)
        : await solveCloud(info.fen);

      if (result && result.move && result.move !== '(none)') {
        fenCache.set(info.fen, result);
        renderMove(result.move, info, result.evalLabel, true);
      }
    } catch (_) {
      elEval.textContent = 'Ошибка расчёта';
    }
  }

  function checkBoard(force = false) {
    if (!state.enabled) return;
    const info = readBoard();
    if (!info) return;

    if (!force && info.fen === state.lastFen) return;
    state.lastFen = info.fen;
    analyzePosition(info, force);
  }

  function scheduleCheck(force = false) {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => checkBoard(force), 80);
  }

  // --- Кнопки управления ---
  btnToggle.addEventListener('click', () => {
    state.enabled = !state.enabled;
    btnToggle.textContent = state.enabled ? 'ВКЛ' : 'ВЫКЛ';
    btnToggle.classList.toggle('is-off', !state.enabled);
    if (!state.enabled) {
      clearArrow();
      elMove.textContent = 'Пауза';
    } else {
      scheduleCheck(true);
    }
  });

  btnRetry.addEventListener('click', () => {
    state.lastFen = '';
    scheduleCheck(true);
  });

  btnVoice.addEventListener('click', () => {
    state.voice = !state.voice;
    btnVoice.textContent = state.voice ? '🔊 Голос' : '🔇 Без звука';
  });

  btnArrow.addEventListener('click', () => {
    state.showArrow = !state.showArrow;
    btnArrow.textContent = state.showArrow ? '↗ Стрелка' : '✕ Скрыта';
    if (!state.showArrow) {
      clearArrow();
    } else if (state.lastMove && state.lastBoardInfo) {
      drawArrow(state.lastMove, state.lastBoardInfo.boardEl, state.lastBoardInfo.isFlipped);
    }
  });

  chkMyTurn.addEventListener('change', () => {
    state.onlyMyTurn = chkMyTurn.checked;
    scheduleCheck(true);
  });

  selSpeed.addEventListener('change', () => {
    state.movetime = parseInt(selSpeed.value, 10) || 120;
  });

  // Перерисовка стрелки при скролле и ресайзе
  const repositionArrow = () => {
    if (state.lastMove && state.lastBoardInfo) {
      drawArrow(state.lastMove, state.lastBoardInfo.boardEl, state.lastBoardInfo.isFlipped);
    }
  };
  window.addEventListener('resize', repositionArrow);
  window.addEventListener('scroll', repositionArrow, true);

  // Отслеживание изменений на доске
  const observer = new MutationObserver(() => scheduleCheck(false));
  observer.observe(document.body, { childList: true, subtree: true, attributes: true });
  setInterval(() => checkBoard(false), 1200);

  initStockfish();
})();
