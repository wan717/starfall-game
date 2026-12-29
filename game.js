(() => {
  'use strict';

  // ---------- 工具函数 ----------
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;
  const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;

  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  // willReadFrequently 强制 CPU 光栅化，规避部分安卓 WebView 的 GPU Canvas 纵向拖影/花屏
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const withAlpha = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  };

  const ui = {
    hud: $('hud'),
    score: $('hud-score'),
    combo: $('hud-combo'),
    wave: $('hud-wave'),
    bossBar: $('boss-bar'),
    bossName: $('boss-name'),
    bossFill: $('boss-fill'),
    waveBanner: $('wave-banner'),
    hullFill: $('hull-fill'),
    shieldFill: $('shield-fill'),
    weapon: $('hud-weapon'),
    missile: $('hud-missile'),
    start: $('screen-start'),
    pause: $('screen-pause'),
    over: $('screen-over'),
    startBest: $('start-best'),
    overScore: $('over-score'),
    overWave: $('over-wave'),
    overKills: $('over-kills'),
    overCombo: $('over-combo'),
    overRecord: $('over-record'),
    btnSound: $('btn-sound'),
    btnPause: $('btn-pause'),
    touchControls: $('touch-controls'),
    touchStick: $('touch-stick'),
    touchKnob: $('touch-knob'),
  };

  // ---------- 音效合成 ----------
  class Sound {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem('starfall.muted') === '1';
      this.noise = null;
      this.updateIcon();
    }
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = this.ctx.sampleRate * 0.6;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
    toggle() {
      this.muted = !this.muted;
      localStorage.setItem('starfall.muted', this.muted ? '1' : '0');
      this.updateIcon();
      if (!this.muted) this.play('pickup');
    }
    updateIcon() { ui.btnSound.textContent = this.muted ? '🔇' : '🔊'; }
    tone(freq, endFreq, dur, type = 'sine', vol = 0.08, delay = 0) {
      if (this.muted || !this.ctx) return;
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
    burst(dur, vol = 0.12, cutoff = 900) {
      if (this.muted || !this.ctx || !this.noise) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, t);
      filter.frequency.exponentialRampToValueAtTime(80, t + dur);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.02);
    }
    play(name) {
      if (this.muted) return;
      this.init();
      this.resume();
      if (!this.ctx) return;
      switch (name) {
        case 'shoot': this.tone(880, 260, 0.09, 'sawtooth', 0.045); break;
        case 'enemyShoot': this.tone(340, 140, 0.1, 'square', 0.025); break;
        case 'missile': this.tone(220, 760, 0.22, 'triangle', 0.06); break;
        case 'hit': this.tone(520, 180, 0.07, 'square', 0.035); break;
        case 'explode': this.burst(0.35, 0.14, 1100); this.tone(140, 40, 0.3, 'sine', 0.1); break;
        case 'bigExplode': this.burst(0.8, 0.22, 1600); this.tone(110, 28, 0.7, 'sawtooth', 0.12); break;
        case 'playerHit': this.burst(0.28, 0.2, 700); this.tone(200, 70, 0.25, 'sawtooth', 0.1); break;
        case 'pickup':
          this.tone(520, 780, 0.1, 'sine', 0.07);
          this.tone(780, 1170, 0.14, 'sine', 0.07, 0.08);
          break;
        case 'dash': this.tone(180, 900, 0.18, 'triangle', 0.06); break;
        case 'emp':
          this.tone(1200, 80, 0.55, 'sawtooth', 0.1);
          this.burst(0.5, 0.14, 2200);
          break;
        case 'boss':
          this.tone(160, 90, 0.5, 'sawtooth', 0.1);
          this.tone(240, 120, 0.5, 'sawtooth', 0.09, 0.45);
          break;
        case 'over':
          this.tone(440, 220, 0.3, 'triangle', 0.09);
          this.tone(300, 90, 0.6, 'sawtooth', 0.09, 0.25);
          break;
      }
    }
  }
  const sound = new Sound();

  // ---------- 输入 ----------
  const input = {
    keys: Object.create(null),
    mouseDown: false,
    mouseX: 0,
    mouseY: 0,
    mouseActive: false,
    mode: 'key',
    touch: { active: false, dx: 0, dy: 0, fire: false, dash: false, missile: false },
  };

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    input.keys[k] = true;
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) input.mode = 'key';
    if (k === 'p' || k === 'escape') game.togglePause();
    if (k === 'shift') input.touch.dash = true;
    if (k === 'e') input.touch.missile = true;
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    input.keys[k] = false;
    if (k === 'shift') input.touch.dash = false;
    if (k === 'e') input.touch.missile = false;
  });
  window.addEventListener('blur', () => {
    input.keys = Object.create(null);
    input.mouseDown = false;
    input.touch = { active: false, dx: 0, dy: 0, fire: false, dash: false, missile: false };
    if (game.state === 'playing') game.pause();
  });

  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouseX = e.clientX - r.left;
    input.mouseY = e.clientY - r.top;
    if (game.state === 'playing') input.mode = 'mouse';
  });
  canvas.addEventListener('mousedown', (e) => {
    sound.init(); sound.resume();
    if (e.button === 0) input.mouseDown = true;
    if (e.button === 2) input.touch.missile = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) input.mouseDown = false;
    if (e.button === 2) input.touch.missile = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // 触控摇杆
  let stickId = null;
  const updateStick = (e) => {
    const r = ui.touchStick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const max = r.width * 0.36;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const d = Math.hypot(dx, dy) || 1;
    if (d > max) { dx = (dx / d) * max; dy = (dy / d) * max; }
    ui.touchKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    input.touch.dx = dx / max;
    input.touch.dy = dy / max;
  };
  ui.touchStick.addEventListener('touchstart', (e) => {
    e.preventDefault(); sound.init(); sound.resume();
    stickId = e.changedTouches[0].identifier;
    input.touch.active = true;
    input.mode = 'key';
    updateStick(e.changedTouches[0]);
  }, { passive: false });
  ui.touchStick.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === stickId) updateStick(t);
  }, { passive: false });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) {
        stickId = null;
        input.touch.active = false;
        input.touch.dx = input.touch.dy = 0;
        ui.touchKnob.style.transform = '';
      }
    }
  };
  ui.touchStick.addEventListener('touchend', endStick);
  ui.touchStick.addEventListener('touchcancel', endStick);

  const bindTouchBtn = (el, prop) => {
    const on = (e) => { e.preventDefault(); sound.init(); sound.resume(); input.touch[prop] = true; };
    const off = (e) => { e.preventDefault(); input.touch[prop] = false; };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('touchend', off, { passive: false });
    el.addEventListener('touchcancel', off, { passive: false });
    el.addEventListener('mousedown', on);
    el.addEventListener('mouseup', off);
    el.addEventListener('mouseleave', off);
  };
  bindTouchBtn($('touch-fire'), 'fire');
  bindTouchBtn($('touch-dash'), 'dash');
  bindTouchBtn($('touch-missile'), 'missile');

  // ---------- 游戏主体 ----------
  class Game {
    constructor() {
      this.W = 0; this.H = 0; this.dpr = 1;
      this.state = 'menu'; // menu | playing | paused | over
      this.time = 0;
      this.last = 0;
      this.sparks = [];
      this.rings = [];
      this.texts = [];
      this.afterimages = [];
      this.bg = document.createElement('canvas');
      this.resize();
      window.addEventListener('resize', () => this.resize());
      window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
      if (window.visualViewport) window.visualViewport.addEventListener('resize', () => this.resize());
      this.initStars();
      this.bindUI();
      ui.startBest.textContent = this.best();
      requestAnimationFrame((t) => this.loop(t));
    }

    best() { return Number(localStorage.getItem('starfall.best') || 0); }
    saveBest(v) { localStorage.setItem('starfall.best', String(v)); }

    resize() {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.W === W && this.H === H && this.dpr === dpr && canvas.width) return;
      this.W = W;
      this.H = H;
      this.dpr = dpr;
      canvas.width = Math.floor(this.W * this.dpr);
      canvas.height = Math.floor(this.H * this.dpr);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawBackground();
      if (this.stars) this.initStars();
      if (this.player) {
        this.player.x = clamp(this.player.x, 20, this.W - 20);
        this.player.y = clamp(this.player.y, 20, this.H - 20);
      }
    }

    drawBackground() {
      const b = this.bg;
      b.width = Math.floor(this.W * this.dpr);
      b.height = Math.floor(this.H * this.dpr);
      const g = b.getContext('2d', { willReadFrequently: true });
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const grad = g.createLinearGradient(0, 0, 0, this.H);
      grad.addColorStop(0, '#030713');
      grad.addColorStop(0.55, '#060d22');
      grad.addColorStop(1, '#0a0c24');
      g.fillStyle = grad;
      g.fillRect(0, 0, this.W, this.H);
      const nebulae = [
        [this.W * 0.2, this.H * 0.25, Math.max(this.W, this.H) * 0.45, 'rgba(47, 123, 255, 0.16)'],
        [this.W * 0.82, this.H * 0.7, Math.max(this.W, this.H) * 0.42, 'rgba(255, 75, 216, 0.11)'],
        [this.W * 0.55, this.H * 0.95, Math.max(this.W, this.H) * 0.35, 'rgba(77, 232, 255, 0.08)'],
      ];
      for (const [x, y, r, color] of nebulae) {
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, color);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg;
        g.fillRect(0, 0, this.W, this.H);
      }
      // 星云中的远景行星
      const px = this.W * 0.85, py = this.H * 0.18, pr = Math.min(this.W, this.H) * 0.11;
      const pg = g.createRadialGradient(px - pr * 0.35, py - pr * 0.35, pr * 0.1, px, py, pr);
      pg.addColorStop(0, 'rgba(110, 160, 255, 0.24)');
      pg.addColorStop(0.7, 'rgba(35, 55, 130, 0.18)');
      pg.addColorStop(1, 'rgba(8, 12, 32, 0.05)');
      g.fillStyle = pg;
      g.beginPath(); g.arc(px, py, pr, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(140, 200, 255, 0.14)';
      g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(px, py, pr * 1.7, pr * 0.34, -0.35, 0, TAU); g.stroke();
    }

    initStars() {
      this.stars = [];
      const count = Math.min(220, Math.floor((this.W * this.H) / 5200));
      for (let i = 0; i < count; i++) {
        const layer = randInt(0, 2);
        this.stars.push({
          x: rand(0, this.W), y: rand(0, this.H),
          layer,
          size: layer === 0 ? rand(0.5, 1) : layer === 1 ? rand(1, 1.8) : rand(1.6, 2.6),
          alpha: rand(0.25, 0.9),
          speed: [22, 55, 105][layer],
          hue: Math.random() < 0.18 ? '#ffd9f4' : Math.random() < 0.3 ? '#b6e8ff' : '#ffffff',
        });
      }
    }

    bindUI() {
      const bind = (el, fn) => el.addEventListener('click', (e) => {
        e.currentTarget.blur();
        fn();
      });
      bind($('btn-start'), () => this.start());
      bind($('btn-retry'), () => this.start());
      bind($('btn-resume'), () => this.resume());
      bind($('btn-restart-pause'), () => this.start());
      bind(ui.btnPause, () => this.togglePause());
      bind(ui.btnSound, () => sound.toggle());
      const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      if (isTouch) ui.touchControls.classList.remove('hidden');
    }

    start() {
      sound.init(); sound.resume();
      this.state = 'playing';
      this.time = 0;
      this.score = 0;
      this.wave = 0;
      this.kills = 0;
      this.combo = 0;
      this.comboTimer = 0;
      this.maxComboMult = 1;
      this.shake = 0;
      this.flash = 0;
      this.hitFlash = 0;
      this.bannerTimer = 0;
      this.boss = null;
      this.spawnQueue = [];
      this.spawnTimer = 0;
      this.waveDelay = 1.2;
      this.enemies = [];
      this.bullets = [];
      this.enemyBullets = [];
      this.pickups = [];
      this.sparks = [];
      this.rings = [];
      this.texts = [];
      this.afterimages = [];
      this.player = {
        x: this.W / 2, y: this.H * 0.78,
        vx: 0, vy: 0, r: 13,
        hull: 100, maxHull: 100,
        shield: 60, maxShield: 60,
        shieldDelay: 0,
        weaponLevel: 1,
        fireTimer: 0,
        missiles: 3, maxMissiles: 8, missileTimer: 0,
        dashTimer: 0, dashCooldown: 0, dashDirX: 0, dashDirY: -1,
        invuln: 1.2,
        angle: 0,
        thruster: 0,
      };
      ui.start.classList.add('hidden');
      ui.pause.classList.add('hidden');
      ui.over.classList.add('hidden');
      ui.hud.classList.remove('hidden');
      ui.btnPause.classList.remove('hidden');
      ui.bossBar.classList.add('hidden');
      this.nextWave();
      this.updateHUD();
    }

    pause() {
      if (this.state !== 'playing') return;
      this.state = 'paused';
      ui.pause.classList.remove('hidden');
      ui.btnPause.textContent = '▶';
    }
    resume() {
      if (this.state !== 'paused') return;
      this.state = 'playing';
      ui.pause.classList.add('hidden');
      ui.btnPause.textContent = '⏸';
      this.last = performance.now();
    }
    togglePause() {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    }
    gameOver() {
      this.state = 'over';
      sound.play('over');
      this.explode(this.player.x, this.player.y, '#4de8ff', 55, 260);
      this.shake = 22;
      ui.hud.classList.add('hidden');
      ui.btnPause.classList.add('hidden');
      ui.bossBar.classList.add('hidden');
      ui.over.classList.remove('hidden');
      const b = this.best();
      const isRecord = this.score > b;
      if (isRecord) this.saveBest(this.score);
      ui.startBest.textContent = this.best();
      ui.overScore.textContent = this.score.toLocaleString();
      ui.overWave.textContent = this.wave;
      ui.overKills.textContent = this.kills;
      ui.overCombo.textContent = `x${this.maxComboMult.toFixed(1)}`;
      ui.overRecord.classList.toggle('hidden', !isRecord);
    }

    // ---------- 波次 ----------
    nextWave() {
      this.wave++;
      this.waveDelay = 0;
      this.spawnQueue = [];
      const w = this.wave;
      const isBoss = w % 5 === 0;
      this.showBanner(isBoss ? `⚠ 第 ${w} 波 · 旗舰来袭` : `第 ${w} 波 · 敌舰接近`);
      ui.wave.textContent = `第 ${w} 波`;

      if (isBoss) {
        this.spawnQueue.push('boss');
        for (let i = 0; i < 4 + Math.floor(w / 5) * 2; i++) this.spawnQueue.push('scout');
        this.spawnTimer = 0.6;
        sound.play('boss');
      } else {
        const total = 8 + w * 2;
        for (let i = 0; i < total; i++) {
          const r = Math.random();
          let type;
          if (w === 1) type = r < 0.72 ? 'scout' : 'asteroid';
          else if (w === 2) type = r < 0.45 ? 'scout' : r < 0.75 ? 'fighter' : 'asteroid';
          else type = r < 0.3 ? 'scout' : r < 0.55 ? 'fighter' : r < 0.72 ? 'interceptor' : r < 0.88 ? 'asteroid' : 'cruiser';
          this.spawnQueue.push(type);
        }
        this.spawnTimer = 0.4;
      }
    }

    showBanner(text) {
      ui.waveBanner.textContent = text;
      ui.waveBanner.classList.remove('hidden');
      this.bannerTimer = 2.3;
    }

    spawnEnemy(type, x, y) {
      const scale = 1 + (this.wave - 1) * 0.11;
      const spd = 1 + Math.min((this.wave - 1) * 0.025, 0.6);
      const base = {
        type, x: x ?? rand(40, this.W - 40), y: y ?? -40,
        vx: 0, vy: 0, t: rand(0, TAU),
        flash: 0, angle: 0, rot: rand(-2, 2),
        fireTimer: rand(0.7, 1.8),
      };
      let e;
      switch (type) {
        case 'scout':
          e = { ...base, r: 12, hp: 18 * scale, maxHp: 18 * scale, speed: 185 * spd, score: 100, color: '#ff9b54' };
          break;
        case 'fighter':
          e = { ...base, r: 15, hp: 42 * scale, maxHp: 42 * scale, speed: 125 * spd, score: 180, color: '#ff5c8a', hoverY: rand(this.H * 0.14, this.H * 0.42) };
          break;
        case 'interceptor':
          e = { ...base, r: 11, hp: 28 * scale, maxHp: 28 * scale, speed: 255 * spd, score: 150, color: '#c46bff', dashTimer: rand(0.9, 1.7) };
          break;
        case 'cruiser':
          e = { ...base, r: 25, hp: 130 * scale, maxHp: 130 * scale, speed: 68 * spd, score: 420, color: '#ff4d6d', hoverY: rand(this.H * 0.12, this.H * 0.3) };
          break;
        case 'asteroid':
          e = { ...base, r: rand(17, 28), hp: 52 * scale, maxHp: 52 * scale, speed: 105 * spd, score: 80, color: '#8fa6c4', angle: rand(0, TAU), rot: rand(-1.6, 1.6) };
          e.verts = Array.from({ length: randInt(7, 10) }, () => rand(0.72, 1.15));
          break;
        case 'boss':
          e = {
            ...base, x: this.W / 2, y: -90, r: 56,
            hp: 850 + this.wave * 190, maxHp: 850 + this.wave * 190,
            speed: 70, score: 3500 + this.wave * 500,
            color: '#ff4bd8', phase: 1, entered: false,
            attackTimer: 1.4, spiralAngle: 0, hoverY: 115,
          };
          this.boss = e;
          ui.bossName.textContent = `旗舰 · ${['湮灭者', '虚空之主', '深渊方舟', '星蚀裁决'][Math.floor(this.wave / 5 - 1) % 4]}`;
          ui.bossBar.classList.remove('hidden');
          break;
      }
      this.enemies.push(e);
      return e;
    }

    // ---------- 特效 ----------
    particles(x, y, count, color, speed = 140, size = 2.5, life = 0.5) {
      for (let i = 0; i < count; i++) {
        const a = rand(0, TAU), s = rand(speed * 0.2, speed);
        this.sparks.push({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: rand(life * 0.5, life), maxLife: life,
          size: rand(size * 0.5, size), color,
        });
      }
    }
    ring(x, y, maxR, color, width = 3, life = 0.4) {
      this.rings.push({ x, y, r: 4, maxR, color, width, life, maxLife: life });
    }
    floatText(x, y, text, color = '#ffc24d', size = 14) {
      this.texts.push({ x, y, text, color, size, life: 0.9, maxLife: 0.9 });
    }
    explode(x, y, color, count = 22, speed = 180) {
      this.particles(x, y, count, color, speed, 3, 0.6);
      this.particles(x, y, Math.floor(count / 2), '#fff5d6', speed * 0.65, 2, 0.35);
      this.ring(x, y, count * 2.2, color, 3, 0.35);
    }

    addScore(amount, x, y) {
      const mult = 1 + Math.min(this.combo, 20) * 0.1;
      this.maxComboMult = Math.max(this.maxComboMult, mult);
      const total = Math.round(amount * mult);
      this.score += total;
      this.combo++;
      this.comboTimer = 3.6;
      if (x !== undefined) this.floatText(x, y, `+${total}`, mult > 1.3 ? '#ffc24d' : '#9ceeff', mult > 1.3 ? 15 : 12);
    }

    spawnPickup(x, y, forced) {
      const pool = ['weapon', 'shield', 'repair', 'missile', 'emp'];
      const weights = [0.24, 0.24, 0.2, 0.22, 0.1];
      let type = forced;
      if (!type) {
        let r = Math.random(), acc = 0;
        for (let i = 0; i < pool.length; i++) { acc += weights[i]; if (r < acc) { type = pool[i]; break; } }
      }
      this.pickups.push({ x, y, type, r: 12, t: rand(0, TAU), life: 12 });
    }

    applyPickup(p) {
      const pl = this.player;
      sound.play('pickup');
      this.ring(pl.x, pl.y, 55, '#4de8ff', 2.5, 0.35);
      switch (p.type) {
        case 'weapon':
          if (pl.weaponLevel < 5) { pl.weaponLevel++; this.floatText(pl.x, pl.y - 24, `武器 LV.${pl.weaponLevel}`, '#4de8ff', 15); }
          else { this.score += 500; this.floatText(pl.x, pl.y - 24, '+500', '#4de8ff', 15); }
          break;
        case 'shield':
          pl.shield = Math.min(pl.maxShield, pl.shield + 35);
          this.floatText(pl.x, pl.y - 24, '护盾 +35', '#4de8ff', 14);
          break;
        case 'repair':
          pl.hull = Math.min(pl.maxHull, pl.hull + 28);
          this.floatText(pl.x, pl.y - 24, '装甲 +28', '#4dff9e', 14);
          break;
        case 'missile':
          pl.missiles = Math.min(pl.maxMissiles, pl.missiles + 2);
          this.floatText(pl.x, pl.y - 24, '导弹 +2', '#ffc24d', 14);
          break;
        case 'emp':
          sound.play('emp');
          this.ring(pl.x, pl.y, Math.max(this.W, this.H), '#4de8ff', 6, 0.65);
          this.enemyBullets.length = 0;
          for (const e of this.enemies) {
            e.hp -= e.type === 'boss' ? 90 : 999;
            e.flash = 0.2;
            this.particles(e.x, e.y, 10, '#4de8ff', 120, 2, 0.4);
          }
          this.floatText(pl.x, pl.y - 24, 'EMP 脉冲！', '#4de8ff', 16);
          this.shake = 8;
          break;
      }
    }

    // ---------- 更新 ----------
    loop(now) {
      const dt = Math.min((now - this.last) / 1000 || 0, 0.05);
      this.last = now;
      if (this.state === 'playing') this.update(dt);
      this.draw();
      requestAnimationFrame((t) => this.loop(t));
    }

    update(dt) {
      this.time += dt;
      this.shake = Math.max(0, this.shake - dt * 28);
      this.flash = Math.max(0, this.flash - dt * 2.5);
      this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
      if (this.bannerTimer > 0) {
        this.bannerTimer -= dt;
        if (this.bannerTimer <= 0) ui.waveBanner.classList.add('hidden');
      }
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 0;
      }

      for (const s of this.stars) {
        s.y += s.speed * dt;
        if (s.y > this.H + 4) { s.y = -4; s.x = rand(0, this.W); }
      }

      this.updatePlayer(dt);
      this.updateSpawns(dt);
      this.updateEnemies(dt);
      this.updateBullets(dt);
      this.updatePickups(dt);
      this.updateEffects(dt);
      this.checkCollisions();
      this.updateHUD();

      if (this.waveDelay > 0) {
        this.waveDelay -= dt;
        if (this.waveDelay <= 0) this.nextWave();
      }
    }

    updatePlayer(dt) {
      const pl = this.player;
      const k = input.keys;
      let dx = 0, dy = 0;
      if (k['a'] || k['arrowleft']) dx -= 1;
      if (k['d'] || k['arrowright']) dx += 1;
      if (k['w'] || k['arrowup']) dy -= 1;
      if (k['s'] || k['arrowdown']) dy += 1;
      if (input.touch.active) { dx += input.touch.dx; dy += input.touch.dy; }
      const d = Math.hypot(dx, dy);
      if (d > 1) { dx /= d; dy /= d; }

      if (input.mode === 'mouse' && d === 0) {
        const tx = input.mouseX - pl.x, ty = input.mouseY - pl.y - 18;
        const td = Math.hypot(tx, ty);
        if (td > 4) {
          const speed = Math.min(td * 7, 460);
          pl.vx = (tx / td) * speed;
          pl.vy = (ty / td) * speed;
        } else { pl.vx = pl.vy = 0; }
        pl.angle = lerp(pl.angle, clamp((tx / Math.max(80, Math.abs(ty))) * 0.35, -0.35, 0.35), 0.18);
      } else {
        const speed = 340;
        pl.vx = dx * speed;
        pl.vy = dy * speed;
        pl.angle = lerp(pl.angle, dx * 0.32, 0.18);
      }

      // 冲刺
      pl.dashCooldown = Math.max(0, pl.dashCooldown - dt);
      if (input.touch.dash && pl.dashCooldown <= 0 && pl.dashTimer <= 0) {
        pl.dashTimer = 0.2;
        pl.dashCooldown = 2.4;
        pl.invuln = Math.max(pl.invuln, 0.35);
        const mag = Math.hypot(pl.vx, pl.vy);
        pl.dashDirX = mag > 30 ? pl.vx / mag : 0;
        pl.dashDirY = mag > 30 ? pl.vy / mag : -1;
        sound.play('dash');
        this.ring(pl.x, pl.y, 46, '#ff4bd8', 2, 0.28);
      }
      if (pl.dashTimer > 0) {
        pl.dashTimer -= dt;
        pl.x += pl.dashDirX * 920 * dt;
        pl.y += pl.dashDirY * 920 * dt;
        this.afterimages.push({ x: pl.x, y: pl.y, angle: pl.angle, life: 0.24, maxLife: 0.24 });
        this.particles(pl.x, pl.y + 8, 2, '#ff4bd8', 60, 2.5, 0.22);
      } else {
        pl.x += pl.vx * dt;
        pl.y += pl.vy * dt;
        if (Math.random() < 0.7) {
          this.particles(pl.x + rand(-4, 4), pl.y + 15, 1, Math.random() < 0.5 ? '#4de8ff' : '#2f7bff', 40, 2.2, 0.22);
        }
      }
      pl.x = clamp(pl.x, 18, this.W - 18);
      pl.y = clamp(pl.y, 24, this.H - 20);
      pl.invuln = Math.max(0, pl.invuln - dt);
      pl.shieldDelay = Math.max(0, pl.shieldDelay - dt);
      if (pl.shieldDelay === 0 && pl.shield < pl.maxShield) {
        pl.shield = Math.min(pl.maxShield, pl.shield + 9 * dt);
      }

      // 主炮
      pl.fireTimer -= dt;
      const firing = k[' '] || input.mouseDown || input.touch.fire;
      if (firing && pl.fireTimer <= 0) {
        this.firePlayer();
        pl.fireTimer = Math.max(0.085, 0.165 - (pl.weaponLevel - 1) * 0.014);
      }

      // 追踪导弹
      pl.missileTimer -= dt;
      if (input.touch.missile && pl.missiles > 0 && pl.missileTimer <= 0) {
        this.fireMissile();
      }
      input.touch.missile = false;
    }

    firePlayer() {
      const pl = this.player;
      const lv = pl.weaponLevel;
      const add = (ox, oy, angle, dmg, pierce = 0) => {
        const s = 780;
        this.bullets.push({
          x: pl.x + ox, y: pl.y + oy,
          vx: Math.sin(angle) * s, vy: -Math.cos(angle) * s,
          r: 3.5, damage: dmg, pierce, color: lv >= 4 ? '#ff4bd8' : '#4de8ff',
          life: 1.6, type: 'laser',
        });
      };
      add(0, -16, 0, 12);
      if (lv >= 2) { add(-9, -10, 0, 11); add(9, -10, 0, 11); }
      if (lv >= 3) { add(0, -14, -0.14, 10); add(0, -14, 0.14, 10); }
      if (lv >= 4) { add(-9, -8, -0.32, 9); add(9, -8, 0.32, 9); }
      if (lv >= 5) { add(0, -12, -0.26, 10, 1); add(0, -12, 0.26, 10, 1); }
      sound.play('shoot');
      this.particles(pl.x, pl.y - 16, 2, '#b6f4ff', 70, 1.6, 0.14);
    }

    fireMissile() {
      const pl = this.player;
      pl.missiles--;
      pl.missileTimer = 0.42;
      const target = this.nearestEnemy(pl.x, pl.y);
      for (const side of [-1, 1]) {
        this.bullets.push({
          x: pl.x + side * 12, y: pl.y - 4,
          vx: side * 140, vy: -260,
          r: 5, damage: 65, pierce: 0, color: '#ffc24d',
          life: 3, type: 'missile', target, side,
          angle: 0, trailTimer: 0,
        });
      }
      sound.play('missile');
    }

    nearestEnemy(x, y) {
      let best = null, bd = Infinity;
      for (const e of this.enemies) {
        const d = dist2(x, y, e.x, e.y);
        if (d < bd) { bd = d; best = e; }
      }
      return best;
    }

    updateSpawns(dt) {
      if (this.spawnQueue.length > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          const type = this.spawnQueue.shift();
          this.spawnEnemy(type);
          this.spawnTimer = type === 'boss' ? 1.4 : Math.max(0.34, 0.95 - this.wave * 0.045);
        }
      } else if (this.enemies.length === 0 && this.waveDelay <= 0) {
        this.waveDelay = 2.2;
        this.score += 200 + this.wave * 50;
        this.player.hull = Math.min(this.player.maxHull, this.player.hull + 10);
        this.floatText(this.player.x, this.player.y - 30, '波次肃清 +奖励', '#4dff9e', 15);
      }
    }

    updateEnemies(dt) {
      const pl = this.player;
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        e.t += dt;
        e.flash = Math.max(0, e.flash - dt);
        e.fireTimer -= dt;

        if (e.type === 'boss') {
          this.updateBoss(e, dt);
        } else {
          switch (e.type) {
            case 'scout':
              e.x += Math.sin(e.t * 3.1) * 95 * dt;
              e.y += e.speed * dt;
              e.angle = clamp(Math.cos(e.t * 3.1) * 0.3, -0.3, 0.3);
              break;
            case 'fighter':
              if (e.y < e.hoverY) e.y += e.speed * dt;
              else e.x += Math.sin(e.t * 0.9 + e.r) * 85 * dt;
              e.x = clamp(e.x, 30, this.W - 30);
              e.angle = clamp((pl.x - e.x) / 500, -0.4, 0.4);
              if (e.fireTimer <= 0 && e.y > 20) {
                this.enemyShot(e.x, e.y + 14, pl.x, pl.y, 240, '#ff5c8a');
                e.fireTimer = Math.max(0.9, 1.7 - this.wave * 0.04);
              }
              break;
            case 'interceptor':
              e.dashTimer -= dt;
              if (e.dashTimer <= 0) {
                e.vx = (pl.x - e.x) * 1.15;
                e.vy = (pl.y - e.y) * 1.15;
                const m = Math.hypot(e.vx, e.vy) || 1;
                e.vx = (e.vx / m) * e.speed * 1.55;
                e.vy = (e.vy / m) * e.speed * 1.55;
                e.dashTimer = rand(1.3, 2.1);
                this.particles(e.x, e.y, 5, '#c46bff', 70, 2, 0.3);
              }
              e.x += e.vx * dt;
              e.y += e.vy * dt;
              e.angle = Math.atan2(e.vy, e.vx) - Math.PI / 2;
              break;
            case 'cruiser':
              if (e.y < e.hoverY) e.y += e.speed * dt;
              else e.x += Math.sin(e.t * 0.55) * 45 * dt;
              e.x = clamp(e.x, 50, this.W - 50);
              if (e.fireTimer <= 0 && e.y > 20) {
                const a = Math.atan2(pl.y - e.y, pl.x - e.x);
                for (const off of [-0.28, 0, 0.28]) {
                  this.enemyShot(e.x, e.y + 20, e.x + Math.cos(a + off) * 200, e.y + Math.sin(a + off) * 200, 210, '#ff4d6d');
                }
                e.fireTimer = Math.max(1.0, 2.0 - this.wave * 0.04);
              }
              break;
            case 'asteroid':
              e.x += Math.sin(e.t * 0.8 + e.rot) * 35 * dt;
              e.y += e.speed * dt;
              e.angle += e.rot * dt;
              break;
          }
        }
        if (e.y > this.H + 70 || e.x < -90 || e.x > this.W + 90) {
          if (e.type === 'boss') { this.boss = null; ui.bossBar.classList.add('hidden'); }
          this.enemies.splice(i, 1);
        }
      }
    }

    updateBoss(e, dt) {
      const pl = this.player;
      if (!e.entered) {
        e.y += 110 * dt;
        if (e.y >= e.hoverY) { e.entered = true; e.y = e.hoverY; }
        return;
      }
      e.x = this.W / 2 + Math.sin(e.t * 0.7) * Math.min(this.W * 0.3, 260);
      const hpRatio = e.hp / e.maxHp;
      const phase = hpRatio > 0.66 ? 1 : hpRatio > 0.33 ? 2 : 3;
      if (phase !== e.phase) {
        e.phase = phase;
        this.shake = 12;
        this.ring(e.x, e.y, 180, '#ff4bd8', 5, 0.6);
        this.floatText(e.x, e.y + 50, '阶段转换！', '#ff4bd8', 18);
        sound.play('boss');
      }
      e.attackTimer -= dt;
      if (e.attackTimer <= 0) {
        const a = Math.atan2(pl.y - e.y, pl.x - e.x);
        if (phase === 1) {
          for (const off of [-0.3, -0.15, 0, 0.15, 0.3]) this.enemyShot(e.x, e.y + 36, e.x + Math.cos(a + off) * 200, e.y + Math.sin(a + off) * 200, 250, '#ff4bd8');
          e.attackTimer = 1.15;
        } else if (phase === 2) {
          e.spiralAngle += 0.45;
          for (let i = 0; i < 10; i++) {
            const ang = e.spiralAngle + (i / 10) * TAU;
            this.enemyShot(e.x, e.y, e.x + Math.cos(ang) * 200, e.y + Math.sin(ang) * 200, 200, '#ff8ae8');
          }
          e.attackTimer = 0.72;
        } else {
          for (const off of [-0.42, -0.21, 0, 0.21, 0.42]) this.enemyShot(e.x, e.y + 36, e.x + Math.cos(a + off) * 200, e.y + Math.sin(a + off) * 200, 290, '#ff4d6d');
          e.spiralAngle += 0.33;
          for (let i = 0; i < 6; i++) {
            const ang = e.spiralAngle + (i / 6) * TAU;
            this.enemyShot(e.x, e.y, e.x + Math.cos(ang) * 200, e.y + Math.sin(ang) * 200, 185, '#ff4bd8');
          }
          if (this.enemies.length < 5 && Math.random() < 0.35) {
            this.spawnEnemy('scout', e.x - 55, e.y + 20);
            this.spawnEnemy('scout', e.x + 55, e.y + 20);
          }
          e.attackTimer = 0.95;
        }
        sound.play('enemyShoot');
      }
    }

    enemyShot(x, y, tx, ty, speed, color) {
      const a = Math.atan2(ty - y, tx - x);
      this.enemyBullets.push({
        x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        r: 5, color, damage: 12, life: 4.5,
      });
    }

    updateBullets(dt) {
      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const b = this.bullets[i];
        b.life -= dt;
        if (b.type === 'missile') {
          let target = b.target && b.target.hp > 0 && this.enemies.includes(b.target) ? b.target : this.nearestEnemy(b.x, b.y);
          if (target) {
            const desired = Math.atan2(target.y - b.y, target.x - b.x);
            const cur = Math.atan2(b.vy, b.vx);
            let diff = desired - cur;
            while (diff > Math.PI) diff -= TAU;
            while (diff < -Math.PI) diff += TAU;
            const next = cur + clamp(diff, -7 * dt, 7 * dt);
            const speed = Math.min(520, Math.hypot(b.vx, b.vy) + 420 * dt);
            b.vx = Math.cos(next) * speed;
            b.vy = Math.sin(next) * speed;
            b.angle = next + Math.PI / 2;
          } else {
            b.angle = Math.atan2(b.vy, b.vx) + Math.PI / 2;
          }
          b.trailTimer -= dt;
          if (b.trailTimer <= 0) {
            b.trailTimer = 0.025;
            this.particles(b.x, b.y, 1, '#ffc24d', 30, 2.4, 0.3);
          }
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.life <= 0 || b.x < -30 || b.x > this.W + 30 || b.y < -30 || b.y > this.H + 30) this.bullets.splice(i, 1);
      }
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        b.life -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.life <= 0 || b.x < -30 || b.x > this.W + 30 || b.y < -30 || b.y > this.H + 30) this.enemyBullets.splice(i, 1);
      }
    }

    updatePickups(dt) {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const p = this.pickups[i];
        p.t += dt;
        p.life -= dt;
        p.y += 55 * dt;
        if (p.life <= 0 || p.y > this.H + 30) this.pickups.splice(i, 1);
      }
    }

    updateEffects(dt) {
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i];
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 1 - dt * 1.8; p.vy *= 1 - dt * 1.8;
        if (p.life <= 0) this.sparks.splice(i, 1);
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        r.r = lerp(r.maxR, 4, r.life / r.maxLife);
        if (r.life <= 0) this.rings.splice(i, 1);
      }
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.life -= dt;
        t.y -= 32 * dt;
        if (t.life <= 0) this.texts.splice(i, 1);
      }
      for (let i = this.afterimages.length - 1; i >= 0; i--) {
        this.afterimages[i].life -= dt;
        if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
      }
    }

    checkCollisions() {
      const pl = this.player;
      // 玩家子弹 vs 敌人
      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const b = this.bullets[i];
        let removed = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          const rr = b.r + e.r;
          if (dist2(b.x, b.y, e.x, e.y) > rr * rr) continue;
          e.hp -= b.damage;
          e.flash = 0.09;
          this.particles(b.x, b.y, b.type === 'missile' ? 12 : 4, b.type === 'missile' ? '#ffc24d' : '#9ceeff', 110, 2, 0.28);
          if (b.type === 'missile') {
            this.explode(b.x, b.y, '#ffc24d', 14, 140);
            this.shake = Math.max(this.shake, 3);
          }
          sound.play('hit');
          if (e.hp <= 0) {
            this.killEnemy(e, j);
          }
          if (b.pierce > 0) { b.pierce--; b.damage *= 0.8; }
          else { this.bullets.splice(i, 1); removed = true; break; }
        }
        if (removed) continue;
      }

      // 敌弹 vs 玩家
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        const rr = b.r + pl.r - 2;
        if (dist2(b.x, b.y, pl.x, pl.y) < rr * rr) {
          this.enemyBullets.splice(i, 1);
          this.damagePlayer(b.damage);
        }
      }

      // 敌人撞击玩家
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        const rr = e.r + pl.r - 3;
        if (dist2(e.x, e.y, pl.x, pl.y) < rr * rr) {
          this.damagePlayer(e.type === 'boss' ? 24 : 16);
          if (e.type !== 'boss') { this.explode(e.x, e.y, e.color, 14, 140); this.enemies.splice(j, 1); }
          else e.x += (e.x < pl.x ? -1 : 1) * 40;
        }
      }

      // 道具拾取
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const p = this.pickups[i];
        const rr = p.r + pl.r + 8;
        if (dist2(p.x, p.y, pl.x, pl.y) < rr * rr) {
          this.applyPickup(p);
          this.pickups.splice(i, 1);
        }
      }
    }

    killEnemy(e, index) {
      this.enemies.splice(index, 1);
      this.kills++;
      const big = e.type === 'boss' || e.type === 'cruiser';
      this.explode(e.x, e.y, e.color, big ? 46 : 20, big ? 260 : 170);
      this.addScore(e.score, e.x, e.y);
      sound.play(big ? 'bigExplode' : 'explode');
      this.shake = Math.max(this.shake, big ? 14 : 3);
      if (e.type === 'boss') {
        this.boss = null;
        ui.bossBar.classList.add('hidden');
        this.flash = 0.5;
        this.spawnPickup(e.x - 20, e.y, 'weapon');
        this.spawnPickup(e.x + 20, e.y, 'repair');
        this.showBanner('旗舰击毁 · 取得制空权！');
      }

      // 掉落
      const chance = e.type === 'asteroid' ? 0.28 : e.type === 'cruiser' ? 0.75 : 0.14;
      if (Math.random() < chance) this.spawnPickup(e.x, e.y);
      if (e.type === 'asteroid' && Math.random() < 0.25) this.spawnPickup(e.x + 12, e.y, 'missile');
    }

    damagePlayer(amount) {
      const pl = this.player;
      if (pl.invuln > 0 || pl.dashTimer > 0) return;
      pl.shieldDelay = 3.2;
      pl.invuln = 0.55;
      if (pl.shield > 0) {
        const absorbed = Math.min(pl.shield, amount);
        pl.shield -= absorbed;
        amount -= absorbed;
        this.ring(pl.x, pl.y, 38, '#4de8ff', 2, 0.25);
      }
      if (amount > 0) {
        pl.hull -= amount;
        this.hitFlash = 0.75;
      }
      this.shake = Math.max(this.shake, 9);
      sound.play('playerHit');
      this.particles(pl.x, pl.y, 12, '#ff4d6d', 140, 2.4, 0.35);
      if (pl.hull <= 0) { pl.hull = 0; this.gameOver(); }
    }

    updateHUD() {
      const pl = this.player;
      if (!pl) return;
      ui.score.textContent = this.score.toLocaleString();
      ui.combo.classList.toggle('hidden', this.combo < 2);
      if (this.combo >= 2) ui.combo.textContent = `x${(1 + Math.min(this.combo, 20) * 0.1).toFixed(1)} 连击`;
      ui.hullFill.style.width = `${(pl.hull / pl.maxHull) * 100}%`;
      ui.shieldFill.style.width = `${(pl.shield / pl.maxShield) * 100}%`;
      ui.weapon.textContent = `武器 LV.${pl.weaponLevel}`;
      ui.missile.textContent = `导弹 ×${pl.missiles}`;
      ui.bossFill.style.width = this.boss ? `${Math.max(0, (this.boss.hp / this.boss.maxHp) * 100)}%` : '0%';
    }

    // ---------- 绘制 ----------
    draw() {
      // 每帧重置变换与状态并整屏不透明清屏，避免安卓 WebView 偶发的画布状态/残影累积
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#030713';
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.drawImage(this.bg, 0, 0, this.W, this.H);
      ctx.save();
      if (this.shake > 0) ctx.translate(rand(-this.shake, this.shake), rand(-this.shake, this.shake));
      this.drawStars();
      if (this.state !== 'menu') {
        this.drawPickups();
        this.drawEnemies();
        this.drawBullets();
        this.drawEffects();
        if (this.state !== 'over') this.drawPlayer();
      } else {
        this.drawEffects();
      }
      ctx.restore();
      if (this.hitFlash > 0) {
        ctx.fillStyle = `rgba(255, 45, 85, ${this.hitFlash * 0.22})`;
        ctx.fillRect(0, 0, this.W, this.H);
      }
      if (this.flash > 0) {
        ctx.fillStyle = `rgba(180, 240, 255, ${this.flash * 0.3})`;
        ctx.fillRect(0, 0, this.W, this.H);
      }
    }

    drawStars() {
      for (const s of this.stars) {
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = s.hue;
        ctx.fillRect(s.x, s.y, s.size, s.size * (s.layer === 2 ? 2.4 : 1));
      }
      ctx.globalAlpha = 1;
    }

    drawPlayer() {
      const pl = this.player;
      for (const a of this.afterimages) {
        ctx.save();
        ctx.globalAlpha = (a.life / a.maxLife) * 0.45;
        this.shipPath(a.x, a.y, a.angle, 1);
        ctx.fillStyle = '#ff4bd8';
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(pl.x, pl.y);
      ctx.rotate(pl.angle);
      const blink = pl.invuln > 0 && Math.floor(this.time * 18) % 2 === 0;
      ctx.globalAlpha = blink ? 0.45 : 1;

      // 尾焰
      const flame = 12 + Math.sin(this.time * 32) * 5 + (pl.dashTimer > 0 ? 16 : 0);
      const fg = ctx.createLinearGradient(0, 10, 0, 10 + flame);
      fg.addColorStop(0, '#ffffff');
      fg.addColorStop(0.35, '#4de8ff');
      fg.addColorStop(1, 'rgba(47,123,255,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-6, 11); ctx.lineTo(0, 11 + flame); ctx.lineTo(6, 11);
      ctx.closePath(); ctx.fill();

      // 机身
      this.shipPath(0, 0, 0, 1);
      const body = ctx.createLinearGradient(0, -20, 0, 16);
      body.addColorStop(0, '#e8fbff');
      body.addColorStop(0.5, '#6dd9ff');
      body.addColorStop(1, '#1c5bd6');
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = '#b6f4ff';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 机翼装饰与驾驶舱
      ctx.fillStyle = '#ff4bd8';
      ctx.fillRect(-13, 2, 4, 7);
      ctx.fillRect(9, 2, 4, 7);
      ctx.fillStyle = '#081836';
      ctx.beginPath(); ctx.ellipse(0, -4, 3.5, 7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4de8ff';
      ctx.beginPath(); ctx.ellipse(0, -5, 2, 4.5, 0, 0, TAU); ctx.fill();
      ctx.restore();

      // 护盾泡
      if (pl.shield > 1) {
        ctx.save();
        ctx.globalAlpha = 0.18 + (pl.shield / pl.maxShield) * 0.15 + Math.sin(this.time * 6) * 0.04;
        ctx.strokeStyle = '#4de8ff';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r + 9, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(77, 232, 255, 0.08)';
        ctx.fill();
        ctx.restore();
      }
    }

    shipPath(x, y, angle, s) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(s, s);
      ctx.beginPath();
      ctx.moveTo(0, -19);
      ctx.lineTo(5, -6);
      ctx.lineTo(16, 7);
      ctx.lineTo(14, 14);
      ctx.lineTo(5, 10);
      ctx.lineTo(0, 14);
      ctx.lineTo(-5, 10);
      ctx.lineTo(-14, 14);
      ctx.lineTo(-16, 7);
      ctx.lineTo(-5, -6);
      ctx.closePath();
      ctx.restore();
    }

    drawEnemies() {
      for (const e of this.enemies) {
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.angle);
        const flash = e.flash > 0;
        const col = flash ? '#ffffff' : e.color;
        // 用低透明度径向光晕代替 shadowBlur（移动端 GPU/CPU 上都更稳定、更快）
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, e.r * 2.2);
        glow.addColorStop(0, withAlpha(e.color, 0.28));
        glow.addColorStop(1, withAlpha(e.color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(0, 0, e.r * 2.2, 0, TAU); ctx.fill();
        ctx.fillStyle = col;
        ctx.strokeStyle = flash ? '#ffffff' : 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.6;

        switch (e.type) {
          case 'scout':
            ctx.beginPath();
            ctx.moveTo(0, 14); ctx.lineTo(-12, -6); ctx.lineTo(-5, -3);
            ctx.lineTo(0, -11); ctx.lineTo(5, -3); ctx.lineTo(12, -6);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            break;
          case 'fighter':
            ctx.beginPath();
            ctx.moveTo(0, 17); ctx.lineTo(9, 4); ctx.lineTo(16, 10);
            ctx.lineTo(12, -12); ctx.lineTo(0, -7); ctx.lineTo(-12, -12);
            ctx.lineTo(-16, 10); ctx.lineTo(-9, 4);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#1b0a22';
            ctx.beginPath(); ctx.arc(0, 2, 4, 0, TAU); ctx.fill();
            break;
          case 'interceptor':
            ctx.beginPath();
            ctx.moveTo(0, 15); ctx.lineTo(10, -10); ctx.lineTo(0, -4); ctx.lineTo(-10, -10);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            break;
          case 'cruiser':
            ctx.beginPath();
            ctx.moveTo(0, 28); ctx.lineTo(12, 14); ctx.lineTo(26, 8);
            ctx.lineTo(22, -16); ctx.lineTo(8, -22); ctx.lineTo(-8, -22);
            ctx.lineTo(-22, -16); ctx.lineTo(-26, 8); ctx.lineTo(-12, 14);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#280a1c';
            ctx.fillRect(-9, -8, 18, 16);
            ctx.fillStyle = '#ffc24d';
            ctx.fillRect(-4, -4, 8, 8);
            break;
          case 'asteroid':
            ctx.beginPath();
            e.verts.forEach((v, i) => {
              const a = (i / e.verts.length) * TAU;
              const r = e.r * v;
              if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
              else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            });
            ctx.closePath();
            ctx.fillStyle = flash ? '#fff' : '#4a5a76';
            ctx.fill(); ctx.stroke();
            if (!flash) {
              ctx.fillStyle = '#2b3850';
              ctx.beginPath(); ctx.arc(-e.r * 0.25, -e.r * 0.2, e.r * 0.18, 0, TAU); ctx.fill();
              ctx.beginPath(); ctx.arc(e.r * 0.28, e.r * 0.18, e.r * 0.13, 0, TAU); ctx.fill();
            }
            break;
          case 'boss':
            this.drawBossShape(e, col, flash);
            break;
        }
        ctx.restore();

        if (e.type === 'cruiser' && e.hp < e.maxHp) {
          this.miniHP(e.x, e.y - e.r - 12, 48, e.hp / e.maxHp, '#ff4d6d');
        }
      }
    }

    drawBossShape(e, col, flash) {
      ctx.beginPath();
      ctx.moveTo(0, 52); ctx.lineTo(24, 28); ctx.lineTo(54, 34);
      ctx.lineTo(66, 4); ctx.lineTo(44, -24); ctx.lineTo(20, -44);
      ctx.lineTo(-20, -44); ctx.lineTo(-44, -24); ctx.lineTo(-66, 4);
      ctx.lineTo(-54, 34); ctx.lineTo(-24, 28);
      ctx.closePath();
      ctx.fillStyle = flash ? '#ffffff' : '#2a0e36';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.stroke();

      // 核心
      const pulse = 1 + Math.sin(this.time * 8) * 0.12;
      const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, 22 * pulse);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(0.4, e.phase === 3 ? '#ff4d6d' : '#ff4bd8');
      cg.addColorStop(1, 'rgba(255,75,216,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(0, 0, 22 * pulse, 0, TAU); ctx.fill();

      // 炮台
      ctx.fillStyle = col;
      for (const sx of [-42, 42]) {
        ctx.fillRect(sx - 5, 18, 10, 20);
        ctx.fillRect(sx - 3, -28, 6, 14);
      }
      ctx.strokeStyle = 'rgba(255, 75, 216, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-20, -14); ctx.lineTo(20, -14); ctx.stroke();
    }

    miniHP(x, y, w, ratio, color) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(x - w / 2, y, w, 4);
      ctx.fillStyle = color;
      ctx.fillRect(x - w / 2, y, w * clamp(ratio, 0, 1), 4);
      ctx.restore();
    }

    drawBullets() {
      ctx.save();
      for (const b of this.bullets) {
        if (b.type === 'missile') {
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(b.angle);
          ctx.fillStyle = withAlpha(b.color, 0.28);
          ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.moveTo(0, -9); ctx.lineTo(4, 5); ctx.lineTo(-4, 5);
          ctx.closePath(); ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = withAlpha(b.color, 0.3);
          ctx.fillRect(b.x - 3.5, b.y - 10, 7, 18);
          ctx.fillStyle = b.color;
          ctx.fillRect(b.x - 1.5, b.y - 9, 3, 15);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(b.x - 0.8, b.y - 7, 1.6, 10);
        }
      }
      for (const b of this.enemyBullets) {
        ctx.fillStyle = withAlpha(b.color, 0.25);
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 2, 0, TAU); ctx.fill();
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.42, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    drawPickups() {
      const colors = { weapon: '#4de8ff', shield: '#69a8ff', repair: '#4dff9e', missile: '#ffc24d', emp: '#ff4bd8' };
      const labels = { weapon: 'W', shield: 'S', repair: '+', missile: 'M', emp: 'E' };
      for (const p of this.pickups) {
        const c = colors[p.type];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(p.t * 2) * 0.2);
        ctx.fillStyle = withAlpha(c, 0.18);
        ctx.beginPath();
        ctx.moveTo(0, -18); ctx.lineTo(17, 0); ctx.lineTo(0, 18); ctx.lineTo(-17, 0);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = c;
        ctx.fillStyle = 'rgba(6, 18, 40, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -13); ctx.lineTo(12, 0); ctx.lineTo(0, 13); ctx.lineTo(-12, 0);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = c;
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(labels[p.type], 0, 1);
        ctx.restore();
      }
    }

    drawEffects() {
      for (const r of this.rings) {
        ctx.save();
        ctx.globalAlpha = clamp(r.life / r.maxLife, 0, 1);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.width;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      for (const p of this.sparks) {
        ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
      for (const t of this.texts) {
        ctx.save();
        ctx.globalAlpha = clamp(t.life / t.maxLife, 0, 1);
        ctx.font = `bold ${t.size}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
        ctx.restore();
      }
    }
  }

  const game = new Game();
})();
