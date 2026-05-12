'use strict';

/* ============================================================
   MUSIC — IIFE (Korobeiniki / Tetris Theme A)
   start() / stop() / toggle()
   Mute: masterGain.gain → 0  (AudioContext stays alive)
============================================================ */
const music = (() => {
  let audioCtx   = null;
  let masterGain = null;
  let scheduled  = false;
  let muted      = false;
  let noteIndex  = 0;
  let nextBeat   = 0;
  let timerId    = null;

  const BPM  = 158;
  const BEAT = 60 / BPM; // seconds per quarter note

  const FREQ = {
    A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99,
    A5: 880.00,
  };

  // [note, quarter-note duration]
  const MELODY = [
    ['E5',1],['B4',.5],['C5',.5], ['D5',1],['C5',.5],['B4',.5],
    ['A4',1],['A4',.5],['C5',.5], ['E5',1],['D5',.5],['C5',.5],
    ['B4',1.5],['C5',.5],          ['D5',1],['E5',1],
    ['C5',1],  ['A4',1],           ['A4',2],

    ['D5',1.5],['F5',.5],          ['A5',1],['G5',.5],['F5',.5],
    ['E5',1.5],['C5',.5],          ['E5',1],['D5',.5],['C5',.5],
    ['B4',1],  ['B4',.5],['C5',.5],['D5',1],['E5',1],
    ['C5',1],  ['A4',1],           ['A4',2],
  ];

  function init() {
    audioCtx   = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.25;
    masterGain.connect(audioCtx.destination);
  }

  function playNote(freq, start, dur) {
    const osc  = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(masterGain);

    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.28, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur * 0.88);

    osc.start(start);
    osc.stop(start + dur);
  }

  function schedule() {
    if (!scheduled) return;
    const LOOKAHEAD = 0.25; // s
    while (nextBeat < audioCtx.currentTime + LOOKAHEAD) {
      const [note, beats] = MELODY[noteIndex % MELODY.length];
      const dur = beats * BEAT;
      if (FREQ[note]) playNote(FREQ[note], nextBeat, dur);
      nextBeat += dur;
      noteIndex++;
    }
    timerId = setTimeout(schedule, 100);
  }

  return {
    start() {
      if (!audioCtx) init();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (!muted) masterGain.gain.value = 0.25;
      scheduled  = true;
      noteIndex  = 0;
      nextBeat   = audioCtx.currentTime + 0.05;
      schedule();
    },
    stop() {
      scheduled = false;
      clearTimeout(timerId);
    },
    toggle() {
      if (!audioCtx) init();
      muted = !muted;
      masterGain.gain.value = muted ? 0 : 0.25;
      if (!scheduled && !muted) {
        scheduled = true;
        if (audioCtx.state === 'suspended') audioCtx.resume();
        nextBeat = audioCtx.currentTime + 0.05;
        schedule();
      }
      return muted;
    },
  };
})();

/* ============================================================
   CONSTANTS
============================================================ */
const COLS = 10;
const ROWS = 20;
const CELL = 30; // px

const PIECES = [
  { shape: [[1,1,1,1]],             color: '#00f0f0' }, // I cyan
  { shape: [[1,1],[1,1]],           color: '#f0f000' }, // O yellow
  { shape: [[0,1,0],[1,1,1]],       color: '#a000f0' }, // T purple
  { shape: [[0,1,1],[1,1,0]],       color: '#00e000' }, // S green
  { shape: [[1,1,0],[0,1,1]],       color: '#f00000' }, // Z red
  { shape: [[1,0,0],[1,1,1]],       color: '#2040e0' }, // J blue
  { shape: [[0,0,1],[1,1,1]],       color: '#f09000' }, // L orange
];

/* ============================================================
   GAME STATE (module-level variables)
============================================================ */
let board      = [];
let piece      = null;
let nextPiece  = null;
let score      = 0;
let level      = 1;
let lines      = 0;
let paused     = false;
let running    = false;
let animId     = null;
let lastTime   = 0;
let dropCounter = 0;

/* ============================================================
   DOM
============================================================ */
const canvas    = document.getElementById('board');
const ctx       = canvas.getContext('2d');
const nCanvas   = document.getElementById('next');
const nCtx      = nCanvas.getContext('2d');
const scoreEl   = document.getElementById('score');
const levelEl   = document.getElementById('level');
const linesEl   = document.getElementById('lines');
const startBtn  = document.getElementById('startBtn');
const pauseBtn  = document.getElementById('pauseBtn');
const muteBtn   = document.getElementById('muteBtn');

/* ============================================================
   HELPERS
============================================================ */
function dropInterval() {
  return Math.max(100, 1000 - (level - 1) * 100);
}

function randomPiece() {
  const p = PIECES[Math.floor(Math.random() * PIECES.length)];
  const shape = p.shape.map(row => [...row]);
  return {
    shape,
    color: p.color,
    x: Math.floor((COLS - shape[0].length) / 2),
    y: -1,
  };
}

function rotateCW(shape) {
  return shape[0].map((_, c) => shape.map(row => row[c]).reverse());
}

function isValid(shape, x, y) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = x + c;
      const ny = y + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return false;
      if (ny >= 0 && board[ny][nx]) return false;
    }
  }
  return true;
}

function getGhostY() {
  let gy = piece.y;
  while (isValid(piece.shape, piece.x, gy + 1)) gy++;
  return gy;
}

/* ============================================================
   GAME LOGIC
============================================================ */
function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(cell => cell !== 0)) {
      board.splice(r, 1);
      board.unshift(Array(COLS).fill(0));
      cleared++;
      r++; // recheck same row index
    }
  }
  return cleared;
}

function updateScore(cleared) {
  const POINTS = [0, 100, 300, 500, 800];
  score  += (POINTS[cleared] || 0) * level;
  lines  += cleared;
  level   = Math.floor(lines / 10) + 1;
  scoreEl.textContent = score;
  levelEl.textContent = level;
  linesEl.textContent = lines;
}

function lockPiece() {
  for (let r = 0; r < piece.shape.length; r++) {
    for (let c = 0; c < piece.shape[r].length; c++) {
      if (!piece.shape[r][c]) continue;
      const ny = piece.y + r;
      const nx = piece.x + c;
      if (ny >= 0) board[ny][nx] = piece.color;
    }
  }
  const cleared = clearLines();
  updateScore(cleared);

  piece     = nextPiece;
  nextPiece = randomPiece();
  drawNext();

  if (!isValid(piece.shape, piece.x, piece.y)) {
    gameOver();
  }
}

function rotatePiece() {
  const rotated = rotateCW(piece.shape);
  const kicks   = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (isValid(rotated, piece.x + kick, piece.y)) {
      piece.shape = rotated;
      piece.x    += kick;
      return;
    }
  }
}

function hardDrop() {
  while (isValid(piece.shape, piece.x, piece.y + 1)) {
    piece.y++;
  }
  lockPiece();
  dropCounter = 0;
}

/* ============================================================
   GAME LOOP
============================================================ */
function gameLoop(timestamp) {
  if (!running || paused) return;

  const delta = timestamp - (lastTime || timestamp);
  lastTime    = timestamp;
  dropCounter += delta;

  if (dropCounter >= dropInterval()) {
    dropCounter = 0;
    if (isValid(piece.shape, piece.x, piece.y + 1)) {
      piece.y++;
    } else {
      lockPiece();
    }
  }

  draw();
  animId = requestAnimationFrame(gameLoop);
}

/* ============================================================
   DRAWING
============================================================ */
function drawCell(context, col, row, color, alpha = 1) {
  const x = col * CELL;
  const y = row * CELL;
  context.globalAlpha = alpha;
  context.fillStyle   = color;
  context.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
  // top highlight
  context.fillStyle = 'rgba(255,255,255,0.22)';
  context.fillRect(x + 1, y + 1, CELL - 2, 5);
  // left highlight
  context.fillRect(x + 1, y + 1, 5, CELL - 2);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth   = 0.5;
  for (let c = 0; c <= COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * CELL, 0);
    ctx.lineTo(c * CELL, ROWS * CELL);
    ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * CELL);
    ctx.lineTo(COLS * CELL, r * CELL);
    ctx.stroke();
  }
}

function draw() {
  // Background
  ctx.fillStyle = '#0d0d1a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawGrid();

  // Board cells
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c]) drawCell(ctx, c, r, board[r][c]);
    }
  }

  if (!piece) return;

  // Ghost piece
  const gy = getGhostY();
  if (gy !== piece.y) {
    for (let r = 0; r < piece.shape.length; r++) {
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (piece.shape[r][c]) drawCell(ctx, piece.x + c, gy + r, piece.color, 0.18);
      }
    }
  }

  // Current piece
  for (let r = 0; r < piece.shape.length; r++) {
    for (let c = 0; c < piece.shape[r].length; c++) {
      if (piece.shape[r][c]) drawCell(ctx, piece.x + c, piece.y + r, piece.color);
    }
  }
}

function drawNext() {
  nCtx.fillStyle = '#0d0d1a';
  nCtx.fillRect(0, 0, nCanvas.width, nCanvas.height);
  if (!nextPiece) return;

  const NCELL  = 22;
  const shape  = nextPiece.shape;
  const color  = nextPiece.color;
  const offX   = Math.floor((nCanvas.width  / NCELL - shape[0].length) / 2);
  const offY   = Math.floor((nCanvas.height / NCELL - shape.length)    / 2);

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const x = (offX + c) * NCELL;
      const y = (offY + r) * NCELL;
      nCtx.fillStyle = color;
      nCtx.fillRect(x + 1, y + 1, NCELL - 2, NCELL - 2);
      nCtx.fillStyle = 'rgba(255,255,255,0.2)';
      nCtx.fillRect(x + 1, y + 1, NCELL - 2, 4);
      nCtx.fillRect(x + 1, y + 1, 4, NCELL - 2);
    }
  }
}

/* ============================================================
   GAME CONTROL
============================================================ */
function startGame() {
  board       = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  score       = 0;
  level       = 1;
  lines       = 0;
  paused      = false;
  running     = true;
  lastTime    = 0;
  dropCounter = 0;

  scoreEl.textContent = 0;
  levelEl.textContent = 1;
  linesEl.textContent = 0;

  piece     = randomPiece();
  nextPiece = randomPiece();
  drawNext();

  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(gameLoop);

  startBtn.textContent  = '재시작';
  pauseBtn.disabled     = false;
  pauseBtn.textContent  = '일시정지';

  music.start();
}

function togglePause() {
  if (!running) return;
  paused = !paused;
  pauseBtn.textContent = paused ? '재개' : '일시정지';

  if (paused) {
    // Overlay
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font      = 'bold 1.8rem "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('일시정지', canvas.width / 2, canvas.height / 2);
  } else {
    lastTime = 0;
    animId   = requestAnimationFrame(gameLoop);
  }
}

function gameOver() {
  running = false;
  music.stop();

  pauseBtn.disabled    = true;
  pauseBtn.textContent = '일시정지';

  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.textAlign = 'center';

  ctx.fillStyle = '#ff6b6b';
  ctx.font      = 'bold 2.2rem "Segoe UI", sans-serif';
  ctx.fillText('GAME OVER', canvas.width / 2, canvas.height / 2 - 30);

  ctx.fillStyle = '#e8e8f0';
  ctx.font      = '1.1rem "Segoe UI", sans-serif';
  ctx.fillText(`점수: ${score}`, canvas.width / 2, canvas.height / 2 + 10);
  ctx.fillText(`레벨: ${level}  라인: ${lines}`, canvas.width / 2, canvas.height / 2 + 38);

  ctx.fillStyle = '#8888aa';
  ctx.font      = '0.9rem "Segoe UI", sans-serif';
  ctx.fillText('재시작 버튼을 눌러 다시 시작', canvas.width / 2, canvas.height / 2 + 72);
}

/* ============================================================
   KEYBOARD INPUT
============================================================ */
document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); e.preventDefault(); return; }
  if (e.code === 'KeyM') {
    const nowMuted = music.toggle();
    muteBtn.textContent = nowMuted ? '🔇 음악' : '🔊 음악';
    muteBtn.classList.toggle('muted', nowMuted);
    e.preventDefault();
    return;
  }

  if (!running || paused || !piece) return;

  switch (e.code) {
    case 'ArrowLeft':
      if (isValid(piece.shape, piece.x - 1, piece.y)) piece.x--;
      break;
    case 'ArrowRight':
      if (isValid(piece.shape, piece.x + 1, piece.y)) piece.x++;
      break;
    case 'ArrowDown':
      if (isValid(piece.shape, piece.x, piece.y + 1)) {
        piece.y++;
        dropCounter = 0;
      }
      break;
    case 'ArrowUp':
      rotatePiece();
      break;
    case 'Space':
      hardDrop();
      break;
    default:
      return;
  }

  e.preventDefault();
  draw();
});

/* ============================================================
   BUTTON EVENTS
============================================================ */
startBtn.addEventListener('click', startGame);
pauseBtn.addEventListener('click', togglePause);
muteBtn.addEventListener('click', () => {
  const nowMuted = music.toggle();
  muteBtn.textContent = nowMuted ? '🔇 음악' : '🔊 음악';
  muteBtn.classList.toggle('muted', nowMuted);
});

/* ── Initial blank board draw ── */
(function initDraw() {
  board = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  ctx.fillStyle = '#0d0d1a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.font      = '1rem "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('시작 버튼을 눌러주세요', canvas.width / 2, canvas.height / 2);

  nCtx.fillStyle = '#0d0d1a';
  nCtx.fillRect(0, 0, nCanvas.width, nCanvas.height);
})();
