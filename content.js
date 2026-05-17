/*
 * YouTube Pitch Shifter
 *
 * Hooks the YouTube <video> element into the Web Audio API and routes audio
 * through a Jungle-style granular pitch shifter (Chris Wilson's algorithm) so
 * we can transpose audio in semitone steps WITHOUT changing playback speed.
 *
 * Best quality is within ±5 semitones. Anything further still works but will
 * have audible granular artefacts.
 */

(() => {
  if (window.__ytPitchShifterLoaded) return;
  window.__ytPitchShifterLoaded = true;

  // ---------------------------------------------------------------------------
  // Jungle pitch shifter (Chris Wilson, MIT) — adapted, no external deps.
  // Source: https://github.com/cwilso/Audio-Input-Effects/blob/main/js/jungle.js
  // ---------------------------------------------------------------------------
  const delayTime = 0.1;
  const fadeTime = 0.05;
  const bufferTime = 0.1;

  function createFadeBuffer(context, activeTime, fadeTime) {
    const length1 = activeTime * context.sampleRate;
    const length2 = (activeTime - 2 * fadeTime) * context.sampleRate;
    const length = length1 + length2;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const p = buffer.getChannelData(0);
    const fadeLength = fadeTime * context.sampleRate;
    const fadeIndex1 = fadeLength;
    const fadeIndex2 = length1 - fadeLength;
    for (let i = 0; i < fadeIndex1; ++i) p[i] = Math.sqrt(i / fadeLength);
    for (let i = fadeIndex1; i < fadeIndex2; ++i) p[i] = 1;
    for (let i = fadeIndex2; i < length1; ++i)
      p[i] = Math.sqrt(1 - (i - fadeIndex2) / fadeLength);
    for (let i = length1; i < length; ++i) p[i] = 0;
    return buffer;
  }

  function createDelayTimeBuffer(context, activeTime, fadeTime, shiftUp) {
    const length1 = activeTime * context.sampleRate;
    const length2 = (activeTime - 2 * fadeTime) * context.sampleRate;
    const length = length1 + length2;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const p = buffer.getChannelData(0);
    for (let i = 0; i < length1; ++i) {
      p[i] = shiftUp ? (length1 - i) / length : i / length1;
    }
    for (let i = length1; i < length; ++i) p[i] = 0;
    return buffer;
  }

  function Jungle(context) {
    this.context = context;
    const input = context.createGain();
    const output = context.createGain();
    this.input = input;
    this.output = output;

    const mod1 = context.createBufferSource();
    const mod2 = context.createBufferSource();
    const mod3 = context.createBufferSource();
    const mod4 = context.createBufferSource();
    this.shiftDownBuffer = createDelayTimeBuffer(context, bufferTime, fadeTime, false);
    this.shiftUpBuffer = createDelayTimeBuffer(context, bufferTime, fadeTime, true);
    mod1.buffer = this.shiftDownBuffer;
    mod2.buffer = this.shiftDownBuffer;
    mod3.buffer = this.shiftUpBuffer;
    mod4.buffer = this.shiftUpBuffer;
    mod1.loop = true;
    mod2.loop = true;
    mod3.loop = true;
    mod4.loop = true;

    // Per Chris Wilson's original wiring:
    //   delay1 modulation = mod1Gain (shift-down) + mod3Gain (shift-up)
    //   delay2 modulation = mod2Gain (shift-down) + mod4Gain (shift-up)
    // Only ONE direction's gains are open at a time (set by setPitchOffset),
    // so both delays always carry shifted audio. Crossing these wires causes
    // one delay line to emit dry/unshifted audio, which is exactly the
    // "I hear the clean original" symptom.
    const mod1Gain = context.createGain();
    const mod2Gain = context.createGain();
    mod2Gain.gain.value = 0;
    const mod3Gain = context.createGain();
    mod3Gain.gain.value = 0;
    const mod4Gain = context.createGain();

    mod1.connect(mod1Gain);
    mod2.connect(mod2Gain);
    mod3.connect(mod3Gain);
    mod4.connect(mod4Gain);

    const modGain1 = context.createGain();
    const modGain2 = context.createGain();
    const delay1 = context.createDelay();
    const delay2 = context.createDelay();
    mod1Gain.connect(modGain1);
    mod2Gain.connect(modGain2);
    mod3Gain.connect(modGain1);
    mod4Gain.connect(modGain2);
    modGain1.connect(delay1.delayTime);
    modGain2.connect(delay2.delayTime);

    const fade1 = context.createBufferSource();
    const fade2 = context.createBufferSource();
    const fadeBuffer = createFadeBuffer(context, bufferTime, fadeTime);
    fade1.buffer = fadeBuffer;
    fade2.buffer = fadeBuffer;
    fade1.loop = true;
    fade2.loop = true;

    const mix1 = context.createGain();
    const mix2 = context.createGain();
    mix1.gain.value = 0;
    mix2.gain.value = 0;

    fade1.connect(mix1.gain);
    fade2.connect(mix2.gain);

    input.connect(delay1);
    input.connect(delay2);
    delay1.connect(mix1);
    delay2.connect(mix2);
    mix1.connect(output);
    mix2.connect(output);

    const t = context.currentTime + 0.05;
    const t2 = t + bufferTime - fadeTime;
    mod1.start(t);
    mod2.start(t2);
    mod3.start(t);
    mod4.start(t2);
    fade1.start(t);
    fade2.start(t2);

    this.mod1Gain = mod1Gain;
    this.mod2Gain = mod2Gain;
    this.mod3Gain = mod3Gain;
    this.mod4Gain = mod4Gain;
    this.modGain1 = modGain1;
    this.modGain2 = modGain2;

    this.setDelay(delayTime);
  }

  Jungle.prototype.setDelay = function (d) {
    this.modGain1.gain.setTargetAtTime(0.5 * d, this.context.currentTime, 0.01);
    this.modGain2.gain.setTargetAtTime(0.5 * d, this.context.currentTime, 0.01);
  };

  // mult is a value roughly in [-1, +1] where ±1 ≈ one octave.
  Jungle.prototype.setPitchOffset = function (mult) {
    if (mult > 0) {
      this.mod1Gain.gain.value = 0;
      this.mod2Gain.gain.value = 0;
      this.mod3Gain.gain.value = 1;
      this.mod4Gain.gain.value = 1;
    } else {
      this.mod1Gain.gain.value = 1;
      this.mod2Gain.gain.value = 1;
      this.mod3Gain.gain.value = 0;
      this.mod4Gain.gain.value = 0;
    }
    this.setDelay(delayTime * Math.abs(mult));
  };

  // ---------------------------------------------------------------------------
  // Wiring: connect the YouTube <video> element through Jungle.
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let jungle = null;
  let mediaSource = null;
  let dryGain = null;
  let wetGain = null;
  let currentVideo = null;
  let semitones = 0;

  // 0 semitones → mult = 0. Jungle is approximately linear in octaves, so
  // semitones / 12 is a reasonable mapping that matches the standard ratio
  // closely enough for ±5 semitones.
  function semitonesToMult(s) {
    return s / 12;
  }

  function ensureAudioGraph(video) {
    if (mediaSource && currentVideo === video) return true;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
      }
      // createMediaElementSource can only be called once per element. If we
      // already wired this video, just keep using it.
      if (currentVideo !== video) {
        mediaSource = audioCtx.createMediaElementSource(video);
        jungle = new Jungle(audioCtx);
        // Wet/dry split so we can fully bypass Jungle when semitones === 0
        // (otherwise the granular processor adds faint artefacts even at 0).
        dryGain = audioCtx.createGain();
        wetGain = audioCtx.createGain();
        // Start in whichever state matches current semitones; applyPitch()
        // ramps these later but the initial value matters so we don't briefly
        // sum dry + wet (= 2x volume) on first hookup.
        const bypass = semitones === 0;
        dryGain.gain.value = bypass ? 1 : 0;
        wetGain.gain.value = bypass ? 0 : 1;
        mediaSource.connect(dryGain);
        mediaSource.connect(jungle.input);
        jungle.output.connect(wetGain);
        dryGain.connect(audioCtx.destination);
        wetGain.connect(audioCtx.destination);
        jungle.setPitchOffset(semitonesToMult(semitones));
        currentVideo = video;
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return true;
    } catch (err) {
      console.warn('[YT Pitch Shifter] failed to set up audio graph:', err);
      return false;
    }
  }

  function applyPitch() {
    if (!jungle || !dryGain || !wetGain) return;
    jungle.setPitchOffset(semitonesToMult(semitones));
    const now = audioCtx.currentTime;
    const bypass = semitones === 0;
    // Short ramp avoids a click when toggling the wet/dry split.
    dryGain.gain.setTargetAtTime(bypass ? 1 : 0, now, 0.01);
    wetGain.gain.setTargetAtTime(bypass ? 0 : 1, now, 0.01);
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------
  function buildUI() {
    if (document.getElementById('yt-pitch-shifter')) return;

    const panel = document.createElement('div');
    panel.id = 'yt-pitch-shifter';
    panel.innerHTML = `
      <div class="ytps-title">Pitch</div>
      <div class="ytps-row">
        <button class="ytps-btn" data-act="down" title="Down a semitone">−</button>
        <div class="ytps-value" id="ytps-value">0</div>
        <button class="ytps-btn" data-act="up" title="Up a semitone">+</button>
      </div>
      <button class="ytps-reset" data-act="reset" title="Reset to 0">reset</button>
      <button class="ytps-collapse" data-act="collapse" title="Hide">×</button>
    `;
    document.body.appendChild(panel);

    const valueEl = panel.querySelector('#ytps-value');
    const render = () => {
      const sign = semitones > 0 ? '+' : '';
      valueEl.textContent = `${sign}${semitones}`;
      valueEl.classList.toggle('ytps-pos', semitones > 0);
      valueEl.classList.toggle('ytps-neg', semitones < 0);
    };

    const change = (delta) => {
      const video = document.querySelector('video');
      if (!video) return;
      if (!ensureAudioGraph(video)) return;
      semitones = Math.max(-12, Math.min(12, semitones + delta));
      applyPitch();
      render();
    };

    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'up') change(+1);
      else if (act === 'down') change(-1);
      else if (act === 'reset') {
        const video = document.querySelector('video');
        if (!video) return;
        ensureAudioGraph(video);
        semitones = 0;
        applyPitch();
        render();
      } else if (act === 'collapse') {
        panel.classList.toggle('ytps-collapsed');
      }
    });

    // Keyboard shortcuts: Alt+Up / Alt+Down / Alt+0
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key === 'ArrowUp') {
          change(+1);
          e.preventDefault();
        } else if (e.key === 'ArrowDown') {
          change(-1);
          e.preventDefault();
        } else if (e.key === '0') {
          semitones = 0;
          const video = document.querySelector('video');
          if (video) ensureAudioGraph(video);
          applyPitch();
          render();
          e.preventDefault();
        }
      },
      true
    );

    render();
  }

  // Wait for both <body> and a <video> element to exist (YouTube is an SPA
  // and the video is created late).
  function waitForReady() {
    if (!document.body) {
      requestAnimationFrame(waitForReady);
      return;
    }
    buildUI();

    const tryHookVideo = () => {
      const video = document.querySelector('video');
      if (video && video !== currentVideo) {
        // First user interaction will unlock the AudioContext; we set the
        // graph up lazily on the first +/- click, but also do an opportunistic
        // setup once a video exists in case the user has already interacted.
        ensureAudioGraph(video);
      }
    };

    tryHookVideo();
    const obs = new MutationObserver(tryHookVideo);
    obs.observe(document.body, { childList: true, subtree: true });
  }

  waitForReady();
})();
