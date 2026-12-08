import { Effects } from '/js/fx/effects.js';
import { GestureEngine } from '/js/fx/gestures.js';
import { sfx } from '/js/fx/sounds.js';

const VISION_URL = '/vendor/tasks-vision/vision_bundle.mjs';
const WASM_URL = '/vendor/tasks-vision/wasm';
const FACE_MODEL = '/models/face_landmarker.task';
const SEGMENT_MODEL = '/models/selfie_segmenter.tflite';
const HAND_MODEL = '/models/hand_landmarker.task';

const LANDMARK = { forehead: 10, leftSide: 234, rightSide: 454, leftEye: 33, rightEye: 263, nose: 1 };
const SMOOTHING_ALPHA = 0.5;

export const ACCESSORIES = [
  { id: 'santa', name: 'Santa hat' },
  { id: 'reindeer', name: 'Reindeer' },
  { id: 'tree', name: 'Christmas tree' },
  { id: 'elf', name: 'Elf hat' },
  { id: 'snowman', name: 'Snowman' },
  { id: 'candycane', name: 'Candy canes' },
];

let visionPromise;
let faceLandmarkerPromise;
let segmenterPromise;
let handLandmarkerPromise;

function loadVision() {
  visionPromise ??= import(VISION_URL).then(async module => ({
    module,
    fileset: await module.FilesetResolver.forVisionTasks(WASM_URL),
  }));
  return visionPromise;
}

function loadFaceLandmarker() {
  faceLandmarkerPromise ??= loadVision().then(async ({ module, fileset }) => {
    const options = {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 4,
      outputFaceBlendshapes: true, // lip pucker = blow a kiss
      outputFacialTransformationMatrixes: false,
    };
    try {
      return await module.FaceLandmarker.createFromOptions(fileset, options);
    } catch {
      options.baseOptions.delegate = 'CPU';
      return module.FaceLandmarker.createFromOptions(fileset, options);
    }
  }).catch(error => { faceLandmarkerPromise = undefined; throw error; });
  return faceLandmarkerPromise;
}

function loadHandLandmarker() {
  handLandmarkerPromise ??= loadVision().then(async ({ module, fileset }) => {
    const options = {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 8, // up to four people, both hands each
      minHandDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
    };
    try {
      return await module.HandLandmarker.createFromOptions(fileset, options);
    } catch {
      options.baseOptions.delegate = 'CPU';
      return module.HandLandmarker.createFromOptions(fileset, options);
    }
  }).catch(error => { handLandmarkerPromise = undefined; throw error; });
  return handLandmarkerPromise;
}

function loadSegmenter() {
  segmenterPromise ??= loadVision().then(({ module, fileset }) => module.ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: SEGMENT_MODEL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  })).catch(error => { segmenterPromise = undefined; throw error; });
  return segmenterPromise;
}

export function computeHatTransform(landmarks, w, h) {
  const forehead = landmarks[LANDMARK.forehead];
  const left = landmarks[LANDMARK.leftSide];
  const right = landmarks[LANDMARK.rightSide];
  const eyeLeft = landmarks[LANDMARK.leftEye];
  const eyeRight = landmarks[LANDMARK.rightEye];
  const width = Math.hypot((right.x - left.x) * w, (right.y - left.y) * h) * 1.6;
  const angle = Math.atan2((eyeRight.y - eyeLeft.y) * h, (eyeRight.x - eyeLeft.x) * w);
  // Rotate local up (0, -offset) into image space: (sin(angle), -cos(angle)) * offset.
  const offset = width * 0.25;
  const x = forehead.x * w + Math.sin(angle) * offset;
  const y = forehead.y * h - Math.cos(angle) * offset;
  const nose = landmarks[LANDMARK.nose];
  const dx = nose.x * w - x;
  const dy = nose.y * h - y;
  return {
    x, y, width, angle,
    noseX: (dx * Math.cos(angle) + dy * Math.sin(angle)) / width,
    noseY: (-dx * Math.sin(angle) + dy * Math.cos(angle)) / width,
  };
}

export function drawHat(ctx, width) {
  ctx.save();
  ctx.scale(width, width);
  const red = ctx.createLinearGradient(-0.4, -0.5, 0.4, 0.05);
  red.addColorStop(0, '#f04d48');
  red.addColorStop(0.55, '#db292f');
  red.addColorStop(1, '#a91528');
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.moveTo(-0.43, 0);
  ctx.bezierCurveTo(-0.43, -0.27, -0.3, -0.64, -0.06, -0.66);
  ctx.bezierCurveTo(0.2, -0.73, 0.4, -0.47, 0.47, -0.29);
  ctx.bezierCurveTo(0.36, -0.34, 0.21, -0.47, 0.13, -0.4);
  ctx.bezierCurveTo(0.19, -0.29, 0.37, -0.2, 0.43, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff17';
  ctx.beginPath();
  ctx.moveTo(-0.35, -0.06);
  ctx.bezierCurveTo(-0.35, -0.3, -0.23, -0.55, -0.1, -0.6);
  ctx.bezierCurveTo(-0.24, -0.33, -0.18, -0.17, -0.2, -0.06);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#91182b55';
  ctx.lineWidth = 0.015;
  ctx.beginPath();
  ctx.moveTo(0.13, -0.4);
  ctx.quadraticCurveTo(0.03, -0.29, 0.12, -0.12);
  ctx.stroke();
  const fur = ctx.createLinearGradient(0, -0.1, 0, 0.14);
  fur.addColorStop(0, '#fffdf4');
  fur.addColorStop(1, '#e1e4dc');
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.roundRect(-0.49, -0.085, 0.98, 0.21, 0.09);
  ctx.fill();
  for (let i = 0; i <= 12; i++) {
    const x = -0.425 + i * 0.071;
    ctx.beginPath();
    ctx.ellipse(x, 0.025, 0.075, 0.12 + (i % 3) * 0.006, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#faf9ef';
  ctx.beginPath();
  ctx.arc(0.47, -0.285, 0.105, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI * 2 / 9;
    ctx.beginPath();
    ctx.arc(0.47 + Math.cos(angle) * 0.083, -0.285 + Math.sin(angle) * 0.083, 0.033, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function star(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5 - Math.PI / 2;
    const r = radius * (i % 2 ? 0.45 : 1);
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function headband(ctx, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.065;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.43, 0.08);
  ctx.quadraticCurveTo(0, -0.14, 0.43, 0.08);
  ctx.stroke();
}

function holly(ctx, x, y) {
  ctx.fillStyle = '#3e8858';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + side * 0.07, y - 0.035, 0.095, 0.036, side * -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  dot(ctx, x - 0.025, y, 0.033, '#e34b4a');
  dot(ctx, x + 0.032, y + 0.008, 0.035, '#be2c3b');
  dot(ctx, x, y - 0.042, 0.032, '#f47764');
}

function drawReindeer(ctx, noseX, noseY) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ba8150';
    ctx.lineWidth = 0.065;
    ctx.beginPath();
    ctx.moveTo(0.25, -0.02);
    ctx.bezierCurveTo(0.3, -0.22, 0.48, -0.34, 0.37, -0.72);
    ctx.moveTo(0.4, -0.48);
    ctx.lineTo(0.24, -0.59);
    ctx.lineTo(0.23, -0.71);
    ctx.moveTo(0.4, -0.39);
    ctx.lineTo(0.54, -0.5);
    ctx.lineTo(0.55, -0.62);
    ctx.stroke();
    ctx.strokeStyle = '#e3b77c';
    ctx.lineWidth = 0.018;
    ctx.beginPath();
    ctx.moveTo(0.27, -0.06);
    ctx.quadraticCurveTo(0.44, -0.35, 0.37, -0.67);
    ctx.stroke();
    ctx.fillStyle = '#a56d43';
    ctx.beginPath();
    ctx.ellipse(0.44, -0.08, 0.15, 0.073, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#edbea3';
    ctx.beginPath();
    ctx.ellipse(0.45, -0.085, 0.1, 0.036, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  headband(ctx, '#8d513b');
  holly(ctx, -0.26, -0.05);
  const nose = ctx.createRadialGradient(noseX - 0.035, noseY - 0.04, 0.005, noseX, noseY, 0.102);
  nose.addColorStop(0, '#ff9c86');
  nose.addColorStop(0.4, '#ed4b47');
  nose.addColorStop(1, '#af2034');
  dot(ctx, noseX, noseY, 0.1, nose);
  dot(ctx, noseX - 0.029, noseY - 0.036, 0.023, '#fff3dbbd');
}

function drawTreeHat(ctx) {
  ctx.fillStyle = '#9c643e';
  ctx.fillRect(-0.065, -0.07, 0.13, 0.14);
  const green = ctx.createLinearGradient(-0.4, -0.5, 0.4, 0);
  green.addColorStop(0, '#69ad78');
  green.addColorStop(0.55, '#2f8059');
  green.addColorStop(1, '#19593f');
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.moveTo(0, -0.72);
  ctx.lineTo(0.22, -0.43);
  ctx.lineTo(0.13, -0.43);
  ctx.lineTo(0.34, -0.19);
  ctx.lineTo(0.23, -0.19);
  ctx.lineTo(0.47, 0.06);
  ctx.quadraticCurveTo(0, 0.17, -0.47, 0.06);
  ctx.lineTo(-0.23, -0.19);
  ctx.lineTo(-0.34, -0.19);
  ctx.lineTo(-0.13, -0.43);
  ctx.lineTo(-0.22, -0.43);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#f6d484';
  ctx.lineWidth = 0.019;
  ctx.beginPath();
  ctx.moveTo(-0.13, -0.46);
  ctx.quadraticCurveTo(-0.02, -0.37, 0.2, -0.35);
  ctx.moveTo(-0.25, -0.23);
  ctx.quadraticCurveTo(-0.04, -0.1, 0.35, -0.08);
  ctx.stroke();
  for (const [x, y, color] of [[-0.09, -0.36, '#ec6c5b'], [0.13, -0.2, '#f5d88b'], [-0.23, -0.04, '#f5d88b'], [0.25, 0.025, '#ed695f'], [0.015, -0.025, '#faf2dc']]) {
    dot(ctx, x, y, 0.036, color);
    dot(ctx, x - 0.009, y - 0.01, 0.01, '#ffffffb3');
  }
  star(ctx, 0, -0.73, 0.095, '#ffe09a');
}

function drawElfHat(ctx) {
  const green = ctx.createLinearGradient(-0.4, -0.3, 0.35, 0.05);
  green.addColorStop(0, '#61a76b');
  green.addColorStop(1, '#236443');
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.moveTo(-0.43, 0);
  ctx.bezierCurveTo(-0.38, -0.36, -0.21, -0.77, 0.04, -0.75);
  ctx.bezierCurveTo(0.25, -0.72, 0.29, -0.48, 0.47, -0.44);
  ctx.quadraticCurveTo(0.19, -0.38, 0.1, -0.5);
  ctx.quadraticCurveTo(0.23, -0.19, 0.42, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c94c49';
  ctx.beginPath();
  ctx.moveTo(-0.45, -0.06);
  ctx.lineTo(0.45, -0.06);
  ctx.lineTo(0.44, 0.04);
  for (let i = 4; i >= 0; i--) {
    ctx.lineTo(-0.36 + i * 0.18, 0.16);
    ctx.lineTo(-0.45 + i * 0.18, 0.04);
  }
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 5; i++) dot(ctx, -0.36 + i * 0.18, 0.15, 0.025, '#f6d388');
  dot(ctx, 0.47, -0.44, 0.071, '#e5b956');
  dot(ctx, 0.447, -0.465, 0.022, '#fff0b2');
  ctx.strokeStyle = '#94702f';
  ctx.lineWidth = 0.012;
  ctx.beginPath();
  ctx.moveTo(0.45, -0.412);
  ctx.lineTo(0.49, -0.412);
  ctx.stroke();
}

function drawSnowmanHat(ctx) {
  const charcoal = ctx.createLinearGradient(-0.3, 0, 0.3, 0);
  charcoal.addColorStop(0, '#253541');
  charcoal.addColorStop(0.35, '#4c626c');
  charcoal.addColorStop(1, '#18272f');
  ctx.fillStyle = charcoal;
  ctx.beginPath();
  ctx.moveTo(-0.3, 0);
  ctx.lineTo(-0.34, -0.55);
  ctx.quadraticCurveTo(0, -0.64, 0.34, -0.55);
  ctx.lineTo(0.3, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#dc6255';
  ctx.fillRect(-0.31, -0.17, 0.62, 0.14);
  ctx.fillStyle = '#253842';
  ctx.beginPath();
  ctx.ellipse(0, 0.01, 0.49, 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ecf6ed';
  ctx.lineWidth = 0.035;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.3, -0.55);
  ctx.quadraticCurveTo(0, -0.62, 0.3, -0.55);
  ctx.stroke();
  holly(ctx, 0.22, -0.105);
  star(ctx, -0.13, -0.36, 0.054, '#edf8ef');
}

function drawCandyCanes(ctx) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 0.21, -0.025);
    ctx.rotate(side * 0.24);
    ctx.lineWidth = 0.085;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff6e6';
    const cane = new Path2D();
    cane.moveTo(0, 0);
    cane.lineTo(0, -0.49);
    cane.arc(side * 0.1, -0.49, 0.1, side === 1 ? Math.PI : 0, side === 1 ? Math.PI * 2 : -Math.PI, side === -1);
    cane.lineTo(side * 0.2, -0.41);
    ctx.stroke(cane);
    ctx.strokeStyle = '#e15752';
    ctx.lineCap = 'butt';
    ctx.setLineDash([0.047, 0.058]);
    ctx.stroke(cane);
    ctx.restore();
  }
  headband(ctx, '#d6b775');
  ctx.fillStyle = '#d94f4e';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -0.035);
    ctx.bezierCurveTo(side * 0.25, -0.24, side * 0.27, 0.13, 0, 0.035);
    ctx.fill();
  }
  dot(ctx, 0, 0, 0.045, '#f08067');
}

export function drawAccessory(ctx, width, id, { noseX = 0, noseY = 0.5 } = {}) {
  if (id === 'santa') return drawHat(ctx, width);
  ctx.save();
  ctx.scale(width, width);
  switch (id) {
    case 'reindeer': drawReindeer(ctx, noseX, noseY); break;
    case 'tree': drawTreeHat(ctx); break;
    case 'elf': drawElfHat(ctx); break;
    case 'snowman': drawSnowmanHat(ctx); break;
    case 'candycane': drawCandyCanes(ctx); break;
  }
  ctx.restore();
}

function drawIdle(ctx, w, h) {
  const gradient = ctx.createRadialGradient(w / 2, h * 0.43, 15, w / 2, h * 0.43, w * 0.64);
  gradient.addColorStop(0, '#294538');
  gradient.addColorStop(1, '#172d25');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Match points to tracks seen before, nearest first, so ids follow people and
 * hands between frames. A point matches a track only if it moved less than
 * `reach` times its size. Returns the matched id for each point, or null.
 */
function matchNearest(points, tracks, reach) {
  const pairs = [];
  points.forEach((q, i) => {
    for (const [id, t] of tracks) {
      const distance = Math.hypot(q.x - t.x, q.y - t.y);
      if (distance < Math.max(q.size, t.size) * reach) pairs.push({ i, id, distance });
    }
  });
  pairs.sort((a, b) => a.distance - b.distance);
  const ids = new Array(points.length).fill(null);
  const taken = new Set();
  for (const { i, id } of pairs) {
    if (ids[i] !== null || taken.has(id)) continue;
    ids[i] = id;
    taken.add(id);
  }
  return ids;
}

export class HatCamera {
  /**
   * @param {HTMLCanvasElement} canvas where the mirrored preview is drawn
   * @param {{ onStatus?: (status: {state: string, faces?: number, message?: string}) => void, debug?: boolean }} options
   */
  constructor(canvas, { onStatus = () => {}, onGesture = () => {}, debug = false, gestures = true } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onStatus = onStatus;
    this.onGesture = onGesture;
    this.debug = debug;
    this.gestures = gestures;
    this.setAccessory('santa');
    this.fx = new Effects(canvas.width, canvas.height);
    this.engine = new GestureEngine();
    this.hands = [];
    this.holding = [];
    this.faceInfo = [];
    this.lastFrameAt = performance.now();
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.faceStates = new Map(); // track id -> { transform, lastSeen }
    this.nextTrackId = 1;
    this.primaryTrack = null;
    this.handTracks = new Map(); // hand id -> { x, y, size, lastSeen }
    this.nextHandId = 1;
    this.handFrame = 0;
    this.transforms = [];
    this.faces = [];
    this.detectionFrame = 0;
    this.lastVideoTime = -1;
    this.fps = 0;
    this.running = false;
    drawIdle(this.ctx, canvas.width, canvas.height);
  }

  get live() { return this.running; }

  setAccessory(id) {
    const accessory = ACCESSORIES.find(item => item.id === id);
    if (!accessory) throw new Error('Choose one of the six festive accessories.');
    this.accessory = id;
    this.canvas.setAttribute('aria-label', `Mirrored camera preview with ${accessory.name} on each face`);
  }

  async start() {
    if (this.running) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('The camera needs a secure page. On a phone, open the https:// link the laptop shows.');
    }
    this.onStatus({ state: 'starting' });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    } catch (error) {
      this.onStatus({ state: 'error' });
      if (error.name === 'NotAllowedError') throw new Error('Camera permission was denied. Allow camera access in your browser’s site settings, then try again.');
      if (error.name === 'NotFoundError') throw new Error('No camera was found on this device.');
      throw error;
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    this.canvas.width = this.video.videoWidth;
    this.canvas.height = this.video.videoHeight;
    this.fx.resize(this.canvas.width, this.canvas.height);
    this.running = true;
    this.fpsFrames = 0;
    this.fpsStartedAt = performance.now();
    this.loop();
    this.onStatus({ state: 'loading' });
    if (this.gestures) {
      loadHandLandmarker().then(model => { this.handLandmarker = model; }).catch(error => console.warn('Hand model unavailable:', error));
    }
    try {
      this.faceLandmarker = await loadFaceLandmarker();
      if (this.running) this.onStatus({ state: 'live', faces: 0 });
    } catch (error) {
      console.warn('Face model unavailable:', error);
      if (this.running) this.onStatus({ state: 'nomodel', message: 'Couldn’t load the festive accessories. You can still take a photo.' });
    }
    // The cut-out model is only needed when a photo is taken; fetch it quietly now.
    loadSegmenter().catch(error => console.warn('Segmenter unavailable:', error));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animationId);
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    this.video.srcObject = null;
    this.faceStates.clear();
    this.handTracks.clear();
    this.transforms = [];
    this.faces = [];
    this.hands = [];
    this.holding = [];
    this.fx.clear();
    drawIdle(this.ctx, this.canvas.width, this.canvas.height);
    this.onStatus({ state: 'off' });
  }

  // MediaPipe doesn't keep faces in the same order between frames, so match each
  // detected face to the nearest face we were already tracking. Otherwise a hat's
  // smoothing follows the wrong person and hats slide between people.
  assignTracks(raw) {
    // Same person if the hat anchor moved less than about one face width.
    const previous = [...this.faceStates].map(([id, { transform: t }]) => [id, { x: t.x, y: t.y, size: t.width }]);
    const ids = matchNearest(raw.map(t => ({ x: t.x, y: t.y, size: t.width })), previous, 0.9);
    return ids.map(id => id ?? this.nextTrackId++);
  }

  smooth(id, t) {
    const previous = this.faceStates.get(id)?.transform;
    let transform = { ...t };
    if (previous) {
      // Follow the shortest arc across ±π rather than rotating through a full turn.
      const angleDelta = Math.atan2(Math.sin(t.angle - previous.angle), Math.cos(t.angle - previous.angle));
      const angle = previous.angle + SMOOTHING_ALPHA * angleDelta;
      transform = {
        x: previous.x + SMOOTHING_ALPHA * (t.x - previous.x),
        y: previous.y + SMOOTHING_ALPHA * (t.y - previous.y),
        width: previous.width + SMOOTHING_ALPHA * (t.width - previous.width),
        noseX: previous.noseX + SMOOTHING_ALPHA * (t.noseX - previous.noseX),
        noseY: previous.noseY + SMOOTHING_ALPHA * (t.noseY - previous.noseY),
        angle: Math.atan2(Math.sin(angle), Math.cos(angle)),
      };
    }
    this.faceStates.set(id, { transform, lastSeen: this.detectionFrame });
    return transform;
  }

  // Draws in mirrored space so the preview behaves like a selfie camera.
  paint(ctx, { video = true, accessories = true, effects = true, ui = false } = {}) {
    const { width: w, height: h } = this.canvas;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    if (video) ctx.drawImage(this.video, 0, 0, w, h);
    if (accessories) {
      for (const t of this.transforms) {
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle);
        drawAccessory(ctx, t.width, this.accessory, t);
        ctx.restore();
      }
    }
    if (this.debug && ui) {
      ctx.fillStyle = '#b8e7a4';
      for (const face of this.faces) {
        for (let i = 0; i < face.length; i += 4) ctx.fillRect(face[i].x * w - 1, face[i].y * h - 1, 2, 2);
      }
    }
    ctx.restore();
    // Effects and labels are drawn unmirrored, so text reads the right way round.
    if (effects && this.gestures) this.fx.draw(ctx);
    if (ui && this.gestures) {
      if (this.debug) {
        this.drawHandLines(ctx);
        // What the gesture detector sees right now, to help get a pose right.
        const text = `hands: ${this.hands.length}${this.poses?.length ? ` · ${this.poses.join(', ')}` : ''}`;
        ctx.save();
        ctx.font = '600 13px ui-monospace, monospace';
        ctx.fillStyle = '#10231ee6';
        ctx.fillRect(12, this.canvas.height - 64, ctx.measureText(text).width + 16, 22);
        ctx.fillStyle = '#c4efaf';
        ctx.fillText(text, 20, this.canvas.height - 48);
        ctx.restore();
      }
      this.fx.drawHolding(ctx, this.holding);
    }
  }

  drawHandLines(ctx) {
    const bones = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]];
    ctx.save();
    ctx.strokeStyle = '#f2c14ecc';
    ctx.lineWidth = 2;
    for (const { p } of this.hands) {
      for (const bone of bones) {
        ctx.beginPath();
        bone.forEach((i, n) => (n ? ctx.lineTo(p[i].x, p[i].y) : ctx.moveTo(p[i].x, p[i].y)));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Landmarks in display pixels (mirrored like the preview).
  toDisplay(points) {
    const { width: w, height: h } = this.canvas;
    return points.map(q => ({ x: (1 - q.x) * w, y: q.y * h }));
  }

  readFaces(result, trackIds = []) {
    const shapes = result.faceBlendshapes || [];
    const faces = result.faceLandmarks.map((landmarks, i) => {
      const p = this.toDisplay(landmarks);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of p) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      const score = name => shapes[i]?.categories?.find(c => c.categoryName === name)?.score ?? 0;
      return {
        id: trackIds[i],
        box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
        mouth: { x: (p[13].x + p[14].x) / 2, y: (p[13].y + p[14].y) / 2 },
        pucker: score('mouthPucker'),
        funnel: score('mouthFunnel'),
      };
    });
    const area = f => f.box.w * f.box.h;
    faces.sort((a, b) => area(b) - area(a));
    // The first face is the "main" one for effects. Keep the same person there
    // unless someone else is clearly bigger, so effects don't flicker between two
    // similar-sized faces.
    const current = faces.findIndex(f => f.id != null && f.id === this.primaryTrack);
    if (current > 0 && area(faces[current]) > area(faces[0]) * 0.75) faces.unshift(...faces.splice(current, 1));
    this.primaryTrack = faces[0]?.id ?? null;
    this.faceInfo = faces;
    this.fx.face = this.faceInfo[0]?.box ?? null;
  }

  // Hands get ids that follow them between frames (matched by wrist position),
  // so with several people in frame each hand keeps its own pose timers.
  readHands(result) {
    this.handFrame++;
    const hands = result.landmarks.map(landmarks => this.toDisplay(landmarks));
    const now = hands.map(p => ({ x: p[0].x, y: p[0].y, size: Math.hypot(p[0].x - p[9].x, p[0].y - p[9].y) }));
    const ids = matchNearest(now, [...this.handTracks], 1.5).map(id => id ?? this.nextHandId++);
    ids.forEach((id, i) => this.handTracks.set(id, { ...now[i], lastSeen: this.handFrame }));
    for (const [id, track] of this.handTracks) if (this.handFrame - track.lastSeen > 10) this.handTracks.delete(id);
    this.hands = hands.map((p, i) => ({ key: `hand${ids[i]}`, p }));
  }

  /** Run a gesture's effect, as if it had just been recognized. */
  trigger(type, x = this.canvas.width / 2, y = this.canvas.height / 2, extra = {}) {
    this.handleGesture({ type, x, y, ...extra });
  }

  handleGesture(event) {
    const { fx } = this;
    const face = this.faceInfo[0]?.box;
    switch (event.type) {
      case 'heart': sfx.chime(); fx.heart(event.x, event.y); break;
      case 'palms': sfx.whoosh(); fx.palms(); break;
      case 'thumbs': sfx.clink(); fx.cheers(event.x, event.y); break;
      case 'tree': sfx.whoosh(); fx.showTree(); break;
      case 'kiss': fx.kiss(event.x, event.y, event.dir); break;
      // Over whoever raised their hand (the event is at their face); a tapped demo uses the main face.
      case 'mistletoe': if (fx.hangMistletoe(event.who ? event.x : face ? face.x + face.w / 2 : event.x)) sfx.chime(); break;
      case 'caught': sfx.chime(); fx.caught(event.x, event.y); break;
      case 'shake': sfx.shimmer(); fx.snowGlobe(); break;
      default: break;
    }
    this.onGesture(event);
  }

  loop() {
    if (!this.running) return;
    const { video } = this;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      const now = performance.now();
      // On slower devices, track faces and hands on alternate frames.
      this.frameNo = (this.frameNo || 0) + 1;
      const handsReady = this.gestures && this.handLandmarker;
      const doFace = !this.slow || !handsReady || this.frameNo % 2 === 0;
      const doHands = handsReady && (!this.slow || this.frameNo % 2 === 1);
      const detectStart = performance.now();
      if (this.faceLandmarker && doFace) {
        const result = this.faceLandmarker.detectForVideo(video, now);
        this.faces = result.faceLandmarks;
        this.detectionFrame++;
        const raw = this.faces.map(landmarks => computeHatTransform(landmarks, this.canvas.width, this.canvas.height));
        const trackIds = this.assignTracks(raw);
        if (this.gestures) this.readFaces(result, trackIds);
        this.transforms = raw.map((t, i) => this.smooth(trackIds[i], t));
        for (const [id, state] of this.faceStates) {
          if (this.detectionFrame - state.lastSeen > 10) this.faceStates.delete(id);
        }
        if (this.faces.length !== this.lastFaceCount) {
          this.lastFaceCount = this.faces.length;
          this.onStatus({ state: 'live', faces: this.faces.length });
        }
      }
      if (this.gestures) {
        if (doHands) this.readHands(this.handLandmarker.detectForVideo(video, now));
        const took = performance.now() - detectStart;
        this.detectMs = this.detectMs == null ? took : this.detectMs * 0.9 + took * 0.1;
        if (this.detectMs > 45) this.slow = true;
        else if (this.detectMs < 25) this.slow = false;
        const { events, holding, poses } = this.engine.update(this.hands, this.faceInfo, now);
        this.holding = holding;
        this.poses = poses;
        // Any two faces leaning in under the mistletoe.
        if (this.fx.mistletoeUp(now) && !this.fx.mistletoe.caught && !this.engine.suppressed.has('mistletoe')) {
          const faces = this.faceInfo;
          outer: for (let i = 0; i < faces.length; i++) {
            for (let j = i + 1; j < faces.length; j++) {
              const a = faces[i].box, b = faces[j].box;
              const ax = a.x + a.w / 2, bx = b.x + b.w / 2;
              const ay = a.y + a.h / 2, by = b.y + b.h / 2;
              const mx = (ax + bx) / 2;
              // Near each other, and the mistletoe hangs over the pair.
              if (Math.hypot(ax - bx, ay - by) < ((a.w + b.w) / 2) * 1.35 && Math.abs(this.fx.mistletoe.x - mx) < (a.w + b.w) * 1.5) {
                events.push({ type: 'caught', x: mx, y: Math.min(a.y, b.y) });
                break outer;
              }
            }
          }
        }
        for (const event of events) this.handleGesture(event);
        this.fx.update(now - this.lastFrameAt, now);
        this.lastFrameAt = now;
      }
      this.paint(this.ctx, { ui: true });
      this.fpsFrames++;
      const elapsed = performance.now() - this.fpsStartedAt;
      if (elapsed > 1000) {
        this.fps = Math.round(this.fpsFrames * 1000 / elapsed);
        this.fpsFrames = 0;
        this.fpsStartedAt = performance.now();
      }
    }
    this.animationId = requestAnimationFrame(() => this.loop());
  }

  // Bounding box of the largest face, in mirrored image coordinates (0..1).
  primaryFace() {
    let best = null;
    for (const landmarks of this.faces) {
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const p of landmarks) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
      const box = { x: 1 - maxX, y: minY, w: maxX - minX, h: maxY - minY };
      if (!best || box.w * box.h > best.w * best.h) best = box;
    }
    return best;
  }

  /** @returns {Promise<{photo: string, cutout: string|null, face: object|null, width: number, height: number}>} */
  async capture({ cutout: wantCutout = true } = {}) {
    if (!this.running) throw new Error('Turn on the camera first.');
    const { width: w, height: h } = this.canvas;
    const make = () => Object.assign(document.createElement('canvas'), { width: w, height: h });

    const photoCanvas = make();
    this.paint(photoCanvas.getContext('2d'));
    const photo = photoCanvas.toDataURL('image/jpeg', 0.88);
    const face = this.primaryFace();

    let cutout = null;
    if (wantCutout) try {
      const raw = make();
      const rawCtx = raw.getContext('2d', { willReadFrequently: true });
      this.paint(rawCtx, { accessories: false, effects: false });
      const accessoryLayer = make();
      this.paint(accessoryLayer.getContext('2d'), { video: false, effects: false });
      // Keep the cut-out and accessories on the captured frame while the model loads.
      const segmenter = await Promise.race([loadSegmenter(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))]);
      const result = segmenter.segment(raw);
      const masks = result.confidenceMasks || [];
      const values = masks.length ? masks[0].getAsFloat32Array() : null;
      // One mask = person confidence; several = category 0 is background.
      const personIsInverse = masks.length > 1;
      const maskW = masks[0]?.width;
      const maskH = masks[0]?.height;
      if (values && maskW && maskH) {
        const image = rawCtx.getImageData(0, 0, w, h);
        let personPixels = 0;
        for (let y = 0; y < h; y++) {
          const row = Math.min(maskH - 1, Math.floor(y * maskH / h)) * maskW;
          for (let x = 0; x < w; x++) {
            const value = values[row + Math.min(maskW - 1, Math.floor(x * maskW / w))];
            const confidence = personIsInverse ? 1 - value : value;
            // Soft but decisive edge.
            const alpha = Math.max(0, Math.min(255, (confidence - 0.25) * 2 * 255));
            image.data[(y * w + x) * 4 + 3] = alpha;
            if (alpha > 128) personPixels++;
          }
        }
        // No one in the shot? Skip the cut-out so the "together" picture uses the photo-booth layout.
        if (personPixels < w * h * 0.03) throw new Error('No person found for the cut-out');
        const cut = make();
        const cutCtx = cut.getContext('2d');
        cutCtx.putImageData(image, 0, 0);
        cutCtx.drawImage(accessoryLayer, 0, 0);
        cutout = cut.toDataURL('image/png');
      }
      result.close?.();
    } catch (error) {
      console.warn('Cut-out unavailable for this photo:', error);
    }
    return { photo, cutout, face, width: w, height: h };
  }
}
