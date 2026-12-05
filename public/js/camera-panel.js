import { ACCESSORIES, drawAccessory, HatCamera } from '/js/hat-camera.js';
import { icon } from '/js/ui.js';
import { sfx, sound } from '/js/fx/sounds.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createAccessoryPicker(camera) {
  const element = document.createElement('div');
  element.className = 'accessory-picker';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', 'Choose your festive look');
  const options = document.createElement('div');
  options.className = 'accessory-options';
  element.append(options);

  const buttons = ACCESSORIES.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'accessory-option';
    button.dataset.accessory = id;
    const thumbnail = document.createElement('canvas');
    thumbnail.className = 'accessory-icon';
    thumbnail.width = 120;
    thumbnail.height = 120;
    thumbnail.setAttribute('aria-hidden', 'true');
    const ctx = thumbnail.getContext('2d');
    ctx.save();
    ctx.translate(60, 76);
    drawAccessory(ctx, 70, id);
    ctx.restore();
    const label = document.createElement('span');
    label.className = 'accessory-name';
    label.textContent = name;
    const selected = document.createElement('span');
    selected.className = 'accessory-selected';
    selected.textContent = 'Selected';
    selected.setAttribute('aria-hidden', 'true');
    button.append(thumbnail, label, selected);
    button.addEventListener('click', () => {
      if (button.disabled) return;
      camera.setAccessory(id);
      syncSelection();
    });
    options.append(button);
    return button;
  });

  function syncSelection() {
    buttons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.accessory === camera.accessory));
    });
  }

  camera.setAccessory(camera.accessory);
  syncSelection();
  return {
    element,
    setDisabled(disabled) {
      buttons.forEach(button => { button.disabled = Boolean(disabled); });
    },
  };
}

export function createCameraPanel({ onChange = () => {}, snapLabel = 'Snap photo' } = {}) {
  const root = document.createElement('div');
  root.className = 'camera-panel';
  root.innerHTML = `
    <div class="cam-stage" data-live="false">
      <canvas width="640" height="480" aria-label="Mirrored camera preview with a festive look"></canvas>
      <img class="cam-result" alt="Your photo" hidden>
      <div class="cam-overlay">
        <p class="cam-message">Choose a festive look and say cheese.</p>
        <button class="btn btn-primary cam-start" type="button">${icon('camera')}<span>Turn on camera</span></button>
      </div>
      <span class="cam-status" hidden></span>
      <div class="cam-count" hidden></div>
      <div class="cam-flash"></div>
    </div>
    <p class="cam-tip" hidden>Try heart hands, a thumbs up, or both palms out. Hold a ✌ peace sign to snap hands-free.</p>
    <div class="cam-actions">
      <button class="btn btn-cream cam-snap" type="button" hidden>${icon('camera')} ${snapLabel}</button>
      <button class="btn btn-ghost cam-retake" type="button" hidden>Retake</button>
    </div>`;

  const stage = root.querySelector('.cam-stage');
  const canvas = root.querySelector('canvas');
  const result = root.querySelector('.cam-result');
  const overlay = root.querySelector('.cam-overlay');
  const message = root.querySelector('.cam-message');
  const startButton = root.querySelector('.cam-start');
  const status = root.querySelector('.cam-status');
  const snap = root.querySelector('.cam-snap');
  const retake = root.querySelector('.cam-retake');
  const count = root.querySelector('.cam-count');
  const tip = root.querySelector('.cam-tip');
  let capture = null;
  let busy = false;
  let captureVersion = 0;

  const camera = new HatCamera(canvas, {
    onStatus({ state, faces, message: text }) {
      status.hidden = state === 'off';
      stage.dataset.live = String(state === 'live' || state === 'loading' || state === 'nomodel');
      if (state === 'starting') status.textContent = 'Starting camera…';
      if (state === 'loading') status.textContent = 'Fetching your festive look…';
      if (state === 'live') status.textContent = faces ? 'Looking festive!' : 'Step into the frame';
      if (state === 'nomodel') status.textContent = text;
    },
    onGesture(event) {
      if (event.type === 'peace' && !busy && camera.live) takeShot({ countdown: true });
    },
  });
  // The photo booth lives on the Hat camera page; here a frame gesture does nothing.
  camera.engine.suppress(['frame']);
  const picker = createAccessoryPicker(camera);
  picker.element.classList.add('accessory-picker-panel');
  const pickerHeading = document.createElement('p');
  pickerHeading.className = 'accessory-heading';
  pickerHeading.textContent = 'Your festive look';
  const pickerHelp = document.createElement('p');
  pickerHelp.className = 'accessory-help';
  pickerHelp.textContent = 'Choose a look, then take your photo.';
  picker.element.prepend(pickerHeading);
  picker.element.append(pickerHelp);
  root.prepend(picker.element);

  function setCapture(value) {
    capture = value;
    picker.setDisabled(busy || Boolean(capture));
    pickerHelp.textContent = capture ? 'Photo captured. Retake to change your look.' : 'Choose a look, then take your photo.';
    onChange(capture);
  }

  async function start() {
    startButton.disabled = true;
    message.textContent = 'Allow camera access to continue.';
    try {
      await camera.start();
      overlay.hidden = true;
      snap.hidden = false;
      tip.hidden = false;
      stage.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
    } catch (error) {
      camera.stop();
      overlay.hidden = false;
      snap.hidden = true;
      tip.hidden = true;
      message.textContent = error.message;
      startButton.querySelector('span').textContent = 'Try again';
    } finally {
      startButton.disabled = false;
    }
  }

  async function takeShot({ countdown = false } = {}) {
    if (busy || capture || !camera.live) return;
    const version = ++captureVersion;
    busy = true;
    picker.setDisabled(true);
    snap.disabled = true;
    camera.engine.suppress(['frame', 'peace']);
    try {
      if (countdown) {
        count.hidden = false;
        for (let n = 3; n > 0; n--) {
          count.textContent = n;
          sfx.tick();
          await sleep(800);
          if (version !== captureVersion) return;
        }
        count.hidden = true;
        if (!camera.live) return;
      }
      stage.classList.remove('flash');
      void stage.offsetWidth;
      stage.classList.add('flash');
      sfx.shutter();
      const shot = await camera.capture();
      if (version !== captureVersion) return;
      result.src = shot.photo;
      result.hidden = false;
      camera.stop();
      snap.hidden = true;
      tip.hidden = true;
      retake.hidden = false;
      status.hidden = true;
      setCapture(shot);
    } catch (error) {
      if (version === captureVersion) {
        status.hidden = false;
        status.textContent = error.message;
      }
    } finally {
      if (version === captureVersion) {
        count.hidden = true;
        snap.disabled = false;
        busy = false;
        picker.setDisabled(Boolean(capture));
        camera.engine.suppress(['frame']);
      }
    }
  }

  function stop() {
    captureVersion++;
    camera.stop();
    busy = false;
    snap.disabled = false;
    snap.hidden = true;
    tip.hidden = true;
    count.hidden = true;
    overlay.hidden = Boolean(capture);
    picker.setDisabled(Boolean(capture));
    camera.engine.suppress(['frame']);
  }

  startButton.addEventListener('click', () => { sound.unlock(); start(); });
  snap.addEventListener('click', () => takeShot());
  retake.addEventListener('click', async () => {
    result.hidden = true;
    retake.hidden = true;
    setCapture(null);
    await start();
  });

  return {
    element: root,
    get capture() { return capture; },
    stop,
    reset() {
      stop();
      result.hidden = true;
      retake.hidden = true;
      snap.hidden = true;
      tip.hidden = true;
      overlay.hidden = false;
      message.textContent = 'Choose a festive look and say cheese.';
      startButton.querySelector('span').textContent = 'Turn on camera';
      setCapture(null);
    },
  };
}
