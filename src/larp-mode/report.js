const path = require('path');

const WIDTH = 880;
const MARGIN = 40;
// Sharp on high-density displays.
const SCALE = 2;
const MAX_LINES = 18;

const SANS = 'system-ui, sans-serif';
const MONOSPACE = 'Menlo, Consolas, "DejaVu Sans Mono", monospace';

const FILM = { height: 252, frameWidth: 256, frameHeight: 192, holes: 30 };
const LINE_HEIGHT = 22;
const TITLE_BAR_HEIGHT = 36;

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

// Splits the keys into lines that fit. The last one says how many are left out.
//
// * `measure` A {Function} that returns the width of a {String}.
function layOutKeys(keys, maxWidth, measure) {
  const lines = [''];
  let index = 0;
  for (; index < keys.length; index++) {
    const text = keyToText(keys[index]);
    if (measure(lines[lines.length - 1] + text) > maxWidth) {
      if (lines.length === MAX_LINES) break;
      lines.push('');
    }
    lines[lines.length - 1] += text;
    if (keys[index] === 'Enter' && index < keys.length - 1) {
      if (lines.length === MAX_LINES) {
        index++;
        break;
      }
      lines.push('');
    }
  }
  if (index < keys.length) {
    lines.push(`… and ${count(keys.length - index, 'more key')}`);
  }
  return lines;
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

// Returns a {HTMLCanvasElement} with everything about a session, which is both what
// the user sees and what they can export.
//
// * `photos` An {Array} with an item for each frame of the film: an {Object} with an
//   `image` and a `time`, or null.
// * `missingPhotoReason` A {String} to show in frames without a photo.
function drawReport(session, photos, missingPhotoReason) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  const codeFont = `14px ${MONOSPACE}`;
  context.font = codeFont;
  const lines = layOutKeys(
    session.keys,
    WIDTH - 2 * MARGIN - 40,
    (text) => context.measureText(text).width,
  );

  const filmTop = 156;
  const windowTop = filmTop + FILM.height + MARGIN;
  const windowHeight = TITLE_BAR_HEIGHT + 32 + lines.length * LINE_HEIGHT;
  const height = windowTop + windowHeight + 64;

  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  context.scale(SCALE, SCALE);
  context.fillStyle = '#23262e';
  context.fillRect(0, 0, WIDTH, height);

  context.textBaseline = 'alphabetic';
  context.fillStyle = '#ffffff';
  context.font = `700 34px ${SANS}`;
  context.fillText('I can’t code', MARGIN, 66);
  context.fillStyle = '#b9bfca';
  context.font = `16px ${SANS}`;
  summarize(session).forEach((line, index) => {
    context.fillText(line, MARGIN, 98 + index * 24, WIDTH - 2 * MARGIN);
  });

  drawFilm(context, filmTop, photos, missingPhotoReason);
  drawWindow(context, windowTop, windowHeight, lines, codeFont);

  context.fillStyle = '#8b92a0';
  context.font = `13px ${MONOSPACE}`;
  context.fillText('pnpm start --i-cant-code', MARGIN, height - 26);
  return canvas;
}

function drawFilm(context, top, photos, missingPhotoReason) {
  context.fillStyle = '#0b0b0d';
  context.fillRect(0, top, WIDTH, FILM.height);

  context.fillStyle = '#e9e4d8';
  const holeDistance = WIDTH / FILM.holes;
  for (let index = 0; index < FILM.holes; index++) {
    const left = (index + 0.5) * holeDistance - 7;
    for (const holeTop of [top + 9, top + FILM.height - 19]) {
      context.beginPath();
      context.roundRect(left, holeTop, 14, 10, 2.5);
      context.fill();
    }
  }

  const gap = (WIDTH - photos.length * FILM.frameWidth) / (photos.length + 1);
  const frameTop = top + (FILM.height - FILM.frameHeight) / 2;
  context.textAlign = 'center';
  photos.forEach((photo, index) => {
    const left = gap + index * (FILM.frameWidth + gap);
    const center = left + FILM.frameWidth / 2;
    if (photo) {
      context.drawImage(
        photo.image,
        left,
        frameTop,
        FILM.frameWidth,
        FILM.frameHeight,
      );
      const time = `${Math.round(photo.time / 1000)}s`;
      context.font = `600 13px ${MONOSPACE}`;
      const width = context.measureText(time).width + 14;
      const right = left + FILM.frameWidth - 8;
      const labelTop = frameTop + FILM.frameHeight - 30;
      context.fillStyle = 'rgba(0, 0, 0, 0.65)';
      context.beginPath();
      context.roundRect(right - width, labelTop, width, 22, 4);
      context.fill();
      context.fillStyle = '#ffffff';
      context.fillText(time, right - width / 2, labelTop + 16);
    } else {
      context.fillStyle = '#2c2c31';
      context.fillRect(left, frameTop, FILM.frameWidth, FILM.frameHeight);
      context.fillStyle = '#b5b5bd';
      context.font = `14px ${SANS}`;
      context.fillText(
        missingPhotoReason,
        center,
        frameTop + FILM.frameHeight / 2 + 5,
        FILM.frameWidth - 20,
      );
    }
  });
  context.textAlign = 'left';
}

function drawWindow(context, top, height, lines, font) {
  const width = WIDTH - 2 * MARGIN;
  context.save();
  context.beginPath();
  context.roundRect(MARGIN, top, width, height, 10);
  context.fillStyle = '#12141a';
  context.fill();
  context.clip();
  context.fillStyle = '#343945';
  context.fillRect(MARGIN, top, width, TITLE_BAR_HEIGHT);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((color, index) => {
    context.beginPath();
    context.arc(
      MARGIN + 20 + index * 20,
      top + TITLE_BAR_HEIGHT / 2,
      6,
      0,
      2 * Math.PI,
    );
    context.fillStyle = color;
    context.fill();
  });
  context.fillStyle = '#d5d9e0';
  context.font = `600 13px ${SANS}`;
  context.textAlign = 'center';
  context.fillText('What you actually typed', WIDTH / 2, top + 23);
  context.textAlign = 'left';

  context.fillStyle = '#98e08c';
  context.font = font;
  lines.forEach((line, index) => {
    context.fillText(
      line,
      MARGIN + 20,
      top + TITLE_BAR_HEIGHT + 32 + index * LINE_HEIGHT,
    );
  });
  context.restore();
}

module.exports = { drawReport, layOutKeys, summarize };
