const path = require('path');

const REPORT_TITLE = 'Here’s what you actually typed';

// The film strip, from top to bottom.
const FILM = { frameWidth: 208, frameHeight: 156, gap: 12, side: 24 };
const HOLE = { width: 10, height: 14, distance: 24 };

// The exported image.
const WIDTH = 800;
const MARGIN = 32;
const LINE_HEIGHT = 20;
const TEXT_PADDING = 12;

// Sharp on high-density displays.
const SCALE = 2;

const KEY_SYMBOLS = {
  Enter: '⏎',
  Tab: '⇥',
  Backspace: '⌫',
  Delete: '⌦',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
};

function keyToText(key) {
  if (KEY_SYMBOLS[key]) return KEY_SYMBOLS[key];
  return key.length > 2 ? `[${key}]` : key;
}

function keysToText(keys) {
  return keys
    .map((key) => (key === 'Enter' ? `${keyToText(key)}\n` : keyToText(key)))
    .join('');
}

// Splits the keys into lines that fit. If there are too many, the last line says how
// many are left out.
//
// * `measure` A {Function} that returns the width of a {String}.
function layOutKeys(keys, maxWidth, maxLines, measure) {
  const lines = [''];
  const lineStarts = [0];
  const startLine = (index) => {
    lines.push('');
    lineStarts.push(index);
  };
  keys.forEach((key, index) => {
    const text = keyToText(key);
    if (measure(lines.at(-1) + text) > maxWidth) startLine(index);
    lines[lines.length - 1] += text;
    if (key === 'Enter' && index < keys.length - 1) startLine(index + 1);
  });
  if (lines.length <= maxLines) return lines;

  const restCount = keys.length - lineStarts[maxLines - 1];
  return [
    ...lines.slice(0, maxLines - 1),
    `… and ${count(restCount, 'more key')}`,
  ];
}

function count(number, noun) {
  return `${number.toLocaleString('en')} ${noun}${number === 1 ? '' : 's'}`;
}

function summarize({ keys, startTime, endTime, characterCount, paths }) {
  const seconds = Math.max(1, Math.round((endTime - startTime) / 1000));
  const names = [...paths].map((filePath) => path.basename(filePath));
  const files = names.length === 1 ? names[0] : count(names.length, 'file');
  return [
    `You hit ${count(keys.length, 'key')} in ${count(seconds, 'second')}.`,
    characterCount > 0
      ? `That “wrote” ${count(characterCount, 'character')} of ${files}. None of them were yours.`
      : 'That wrote nothing at all.',
  ];
}

// The colors of the UI theme and the user's fonts, for drawing on a canvas. See
// `larp-mode.less`.
function readTheme() {
  const style = getComputedStyle(atom.workspace.getElement());
  const read = (name) => style.getPropertyValue(name).trim();
  return {
    background: read('--larp-mode-background'),
    text: read('--larp-mode-text'),
    subtleText: read('--larp-mode-text-subtle'),
    title: read('--larp-mode-title'),
    inputBackground: read('--larp-mode-input-background'),
    inputBorder: read('--larp-mode-input-border'),
    font: style.fontFamily,
    monospaceFont: read('--editor-font-family') || 'monospace',
  };
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const context = canvas.getContext('2d');
  context.scale(SCALE, SCALE);
  return { canvas, context };
}

// Returns a {HTMLCanvasElement} with a film strip. What's behind it shows through the
// holes.
//
// * `photos` An {Array} with an image for each frame, or null.
// * `missingPhotoReason` A {String} to show in frames without a photo.
function drawFilm(photos, missingPhotoReason) {
  const { frameWidth, frameHeight, gap, side } = FILM;
  const width = frameWidth + 2 * side;
  const height = photos.length * (frameHeight + gap) + gap;
  const { canvas, context } = createCanvas(width, height);

  context.fillStyle = '#0c0d10';
  context.beginPath();
  context.roundRect(0, 0, width, height, 3);
  context.fill();

  context.font = `13px ${readTheme().font}`;
  context.textAlign = 'center';
  photos.forEach((photo, index) => {
    const top = gap + index * (frameHeight + gap);
    if (photo) {
      context.drawImage(photo, side, top, frameWidth, frameHeight);
      return;
    }
    context.fillStyle = '#26282e';
    context.fillRect(side, top, frameWidth, frameHeight);
    context.fillStyle = '#b4b8c0';
    context.fillText(
      missingPhotoReason,
      width / 2,
      top + frameHeight / 2 + 4,
      frameWidth - 16,
    );
  });

  context.globalCompositeOperation = 'destination-out';
  const holeCount = Math.floor(height / HOLE.distance);
  const firstHole = (height - holeCount * HOLE.distance) / 2;
  context.beginPath();
  for (let index = 0; index < holeCount; index++) {
    const top = firstHole + (index + 0.5) * HOLE.distance - HOLE.height / 2;
    for (const center of [side / 2, width - side / 2]) {
      const left = center - HOLE.width / 2;
      context.roundRect(left, top, HOLE.width, HOLE.height, 2);
    }
  }
  context.fill();
  return canvas;
}

// Returns a {HTMLCanvasElement} that looks like the report on the screen, to export it.
function drawReport(session, film) {
  const theme = readTheme();
  const filmWidth = film.width / SCALE;
  const filmHeight = film.height / SCALE;
  const filmTop = 108;
  const height = filmTop + filmHeight + 60;
  const { canvas, context } = createCanvas(WIDTH, height);

  context.fillStyle = theme.background;
  context.fillRect(0, 0, WIDTH, height);

  context.fillStyle = theme.title;
  context.font = `600 20px ${theme.font}`;
  context.fillText(REPORT_TITLE, MARGIN, 48);
  context.fillStyle = theme.text;
  context.font = `14px ${theme.font}`;
  context.fillText(
    summarize(session).join(' '),
    MARGIN,
    76,
    WIDTH - 2 * MARGIN,
  );

  context.drawImage(film, MARGIN, filmTop, filmWidth, filmHeight);

  const left = MARGIN + filmWidth + 24;
  const right = WIDTH - MARGIN;

  context.beginPath();
  context.roundRect(
    left + 0.5,
    filmTop + 0.5,
    right - left - 1,
    filmHeight - 1,
    3,
  );
  context.fillStyle = theme.inputBackground;
  context.fill();
  context.strokeStyle = theme.inputBorder;
  context.stroke();

  context.fillStyle = theme.text;
  context.font = `13px ${theme.monospaceFont}`;
  const lines = layOutKeys(
    session.keys,
    right - left - 2 * TEXT_PADDING,
    Math.floor((filmHeight - 2 * TEXT_PADDING) / LINE_HEIGHT),
    (text) => context.measureText(text).width,
  );
  lines.forEach((line, index) => {
    const baseline = filmTop + TEXT_PADDING + 14 + index * LINE_HEIGHT;
    context.fillText(line, left + TEXT_PADDING, baseline);
  });

  context.fillStyle = theme.subtleText;
  context.font = `12px ${theme.monospaceFont}`;
  const command = atom.inDevMode() ? 'pnpm start' : 'quark';
  context.fillText(`${command} --i-cant-code`, MARGIN, height - 24);
  return canvas;
}

module.exports = {
  REPORT_TITLE,
  drawFilm,
  drawReport,
  keysToText,
  layOutKeys,
  summarize,
};
