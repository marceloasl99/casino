/**
 * xCyber MatriX Casino — motor de áudio.
 *
 * Tudo é sintetizado com a Web Audio API: não há arquivos de som para baixar.
 * Cada efeito combina osciladores, ruído filtrado e envelopes; os sinais passam por barramentos
 * de categoria (interface, jogo, prêmio, música), uma reverberação compartilhada e um limitador,
 * de modo que vários sons juntos nunca distorcem.
 *
 * Os nomes públicos antigos (`playClick`, `playChip`, `playWin`…) continuam valendo.
 */

type Bus = 'ui' | 'game' | 'win' | 'music';
type Filter = { type: BiquadFilterType; freq: number; to?: number; q?: number };

interface Routing {
  bus?: Bus;
  /** Quanto do sinal vai para a reverberação (0 a 1). */
  send?: number;
  /** Posição estéreo, de -1 (esquerda) a 1 (direita). */
  pan?: number;
}

interface ToneOptions extends Routing {
  freq: number;
  dur: number;
  type?: OscillatorType;
  /** Atraso em segundos a partir de agora. */
  at?: number;
  gain?: number;
  attack?: number;
  /** Frequência final de um deslize. */
  glide?: number;
  glideTime?: number;
  detune?: number;
  filter?: Filter;
}

interface NoiseOptions extends Routing {
  dur: number;
  at?: number;
  gain?: number;
  attack?: number;
  filter?: Filter;
}

interface Loop {
  stop: (fade?: number) => void;
  set?: (value: number) => void;
}

const BUS_LEVEL: Record<Bus, number> = { ui: 0.6, game: 0.95, win: 1, music: 0.5 };
const PENTATONIC = [392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0, 987.77, 1174.66];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export class SoundEngine {
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private buses: Record<Bus, GainNode> | null = null;
  private reverb: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastAt = new Map<string, number>();
  private loops = new Map<string, Loop>();
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextChordAt = 0;
  private chordIndex = 0;
  private unlocked = false;

  public volume = 0.5;
  public isMuted = false;
  public musicEnabled = false;

  // ── Infraestrutura ────────────────────────────────────────────────────────

  /** Monta o grafo em um contexto já existente. Usado pelos testes com OfflineAudioContext. */
  public bind(ctx: BaseAudioContext) {
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    limiter.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.isMuted ? 0 : this.volume;
    master.connect(limiter);
    this.master = master;

    const buses = {} as Record<Bus, GainNode>;
    (Object.keys(BUS_LEVEL) as Bus[]).forEach((name) => {
      const bus = ctx.createGain();
      bus.gain.value = BUS_LEVEL[name];
      bus.connect(master);
      buses[name] = bus;
    });
    this.buses = buses;

    // Ruído branco reaproveitado por todos os efeitos percussivos.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noise;

    // Reverberação curta de sala: ruído com decaimento e agudos amortecidos.
    const length = Math.floor(ctx.sampleRate * 1.7);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      let previous = 0;
      for (let i = 0; i < length; i++) {
        const decay = (1 - i / length) ** 2.6;
        previous = previous * 0.72 + (Math.random() * 2 - 1) * 0.28;
        data[i] = previous * decay;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 1.6;
    convolver.connect(wet);
    wet.connect(master);
    const send = ctx.createGain();
    send.connect(convolver);
    this.reverb = send;
  }

  /** Cria o contexto no primeiro som e o retoma se o navegador o tiver suspendido. */
  private ready(): BaseAudioContext | null {
    if (this.isMuted || this.volume === 0) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.bind(new AudioCtx());
      } catch {
        return null;
      }
    }
    const ctx = this.ctx;
    if (ctx && 'resume' in ctx && ctx.state === 'suspended') (ctx as AudioContext).resume().catch(() => {});
    return ctx;
  }

  /** Limita a repetição de um mesmo efeito: devolve falso se ele tocou há menos de `interval` segundos. */
  private gate(key: string, interval: number) {
    const now = this.ctx?.currentTime ?? 0;
    if (now - (this.lastAt.get(key) ?? -1) < interval) return false;
    this.lastAt.set(key, now);
    return true;
  }

  private route(node: AudioNode, { bus = 'game', send = 0, pan = 0 }: Routing) {
    const ctx = this.ctx!;
    let output = node;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      node.connect(panner);
      output = panner;
    }
    output.connect(this.buses![bus]);
    if (send > 0 && this.reverb) {
      const amount = ctx.createGain();
      amount.gain.value = send;
      output.connect(amount);
      amount.connect(this.reverb);
    }
  }

  private shape(source: AudioNode, at: number, dur: number, peak: number, attack: number, filter: Filter | undefined, routing: Routing) {
    const ctx = this.ctx!;
    let node = source;
    if (filter) {
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter.type;
      biquad.frequency.setValueAtTime(filter.freq, at);
      if (filter.to) biquad.frequency.exponentialRampToValueAtTime(Math.max(20, filter.to), at + dur);
      biquad.Q.value = filter.q ?? 0.8;
      node.connect(biquad);
      node = biquad;
    }
    // Ataque linear, queda exponencial até 2% do pico e um fecho curto: o som não some cedo demais nem termina em estalo.
    const envelope = ctx.createGain();
    const level = Math.max(0.0005, peak);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + attack);
    envelope.gain.exponentialRampToValueAtTime(level * 0.02, at + attack + (dur - attack) * 0.86);
    envelope.gain.linearRampToValueAtTime(0, at + dur);
    node.connect(envelope);
    this.route(envelope, routing);
  }

  private tone(options: ToneOptions) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + (options.at ?? 0);
    const oscillator = ctx.createOscillator();
    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(Math.max(20, options.freq), at);
    if (options.glide) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, options.glide), at + (options.glideTime ?? options.dur));
    }
    if (options.detune) oscillator.detune.value = options.detune;
    this.shape(oscillator, at, options.dur, options.gain ?? 0.2, Math.min(options.attack ?? 0.004, options.dur / 2), options.filter, options);
    oscillator.start(at);
    oscillator.stop(at + options.dur + 0.03);
  }

  private noise(options: NoiseOptions) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + (options.at ?? 0);
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    this.shape(source, at, options.dur, options.gain ?? 0.2, Math.min(options.attack ?? 0.003, options.dur / 2), options.filter, options);
    source.start(at, Math.random() * 1.5);
    source.stop(at + options.dur + 0.03);
  }

  /** Timbre de sino: parciais inarmônicos que decaem em tempos diferentes. */
  private bell(freq: number, at: number, gain: number, routing: Routing & { dur?: number } = {}) {
    const dur = routing.dur ?? 0.7;
    const partials: [number, number, number][] = [[1, 0.8, 1], [2, 0.32, 0.62], [2.76, 0.2, 0.42], [5.4, 0.085, 0.24], [8.93, 0.04, 0.14]];
    for (const [ratio, level, decay] of partials) {
      if (freq * ratio > 15000) continue;
      this.tone({ freq: freq * ratio, at, dur: dur * decay, gain: gain * level, attack: 0.002, bus: 'win', send: 0.22, ...routing });
    }
  }

  /** Chuva de moedas: pingos agudos espalhados no tempo e no estéreo. */
  private coins(count: number, from: number, span: number, gain = 0.045) {
    for (let i = 0; i < count; i++) {
      const at = from + (i / count) * span + Math.random() * 0.03;
      const freq = 3300 + Math.random() * 2600;
      this.tone({ freq, glide: freq * 0.82, at, dur: 0.07, gain, type: 'triangle', bus: 'win', send: 0.15, pan: Math.random() * 1.4 - 0.7 });
    }
  }

  private startLoop(key: string, build: (ctx: BaseAudioContext, output: GainNode) => { nodes: AudioScheduledSourceNode[]; set?: (value: number) => void }, level: number, bus: Bus = 'game') {
    const ctx = this.ready();
    if (!ctx || this.loops.has(key)) return;
    const output = ctx.createGain();
    output.gain.setValueAtTime(0.0001, ctx.currentTime);
    output.gain.exponentialRampToValueAtTime(level, ctx.currentTime + 0.12);
    output.connect(this.buses![bus]);
    const { nodes, set } = build(ctx, output);
    nodes.forEach((node) => node.start());
    this.loops.set(key, {
      set,
      stop: (fade = 0.15) => {
        const now = ctx.currentTime;
        output.gain.cancelScheduledValues(now);
        output.gain.setValueAtTime(Math.max(0.0001, output.gain.value), now);
        output.gain.exponentialRampToValueAtTime(0.0001, now + fade);
        nodes.forEach((node) => { try { node.stop(now + fade + 0.05); } catch { /* já parado */ } });
        this.loops.delete(key);
      },
    });
  }

  private stopLoop(key: string, fade?: number) {
    this.loops.get(key)?.stop(fade);
  }

  private stopAllLoops() {
    Array.from(this.loops.values()).forEach((loop) => loop.stop(0.05));
  }

  // ── Preferências ──────────────────────────────────────────────────────────

  public setVolume(volume: number) {
    this.volume = clamp(volume, 0, 1);
    if (this.master && this.ctx && !this.isMuted) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    if (this.volume === 0) this.stopAllLoops();
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    if (muted) {
      this.stopAllLoops();
      this.stopMusic();
    } else if (this.musicEnabled) {
      this.startMusic();
    }
  }

  public setMusic(enabled: boolean) {
    this.musicEnabled = enabled;
    if (enabled && !this.isMuted) this.startMusic();
    else this.stopMusic();
  }

  /** Chamado no primeiro gesto do jogador: a partir daí o navegador permite iniciar áudio sem clique. */
  public unlock() {
    this.unlocked = true;
    if (this.musicEnabled && !this.isMuted) this.startMusic();
  }

  // ── Interface ─────────────────────────────────────────────────────────────

  public playClick(freq = 800) {
    if (!this.ready() || !this.gate('click', 0.02)) return;
    this.tone({ freq: freq * 1.35, glide: freq * 0.7, dur: 0.06, gain: 0.3, attack: 0.002, bus: 'ui' });
    this.noise({ dur: 0.016, gain: 0.07, filter: { type: 'highpass', freq: 3200 }, bus: 'ui' });
  }

  public playToggle(on: boolean) {
    if (!this.ready()) return;
    this.tone({ freq: on ? 620 : 880, glide: on ? 930 : 560, dur: 0.1, gain: 0.3, type: 'triangle', bus: 'ui' });
  }

  public playNotify() {
    if (!this.ready() || !this.gate('notify', 0.25)) return;
    this.bell(880, 0, 0.1, { bus: 'ui', dur: 0.5 });
    this.bell(1174.66, 0.1, 0.1, { bus: 'ui', dur: 0.6 });
  }

  public playError() {
    if (!this.ready() || !this.gate('error', 0.2)) return;
    this.tone({ freq: 220, glide: 196, dur: 0.12, gain: 0.14, type: 'triangle', bus: 'ui', filter: { type: 'lowpass', freq: 1200 } });
    this.tone({ freq: 185, glide: 165, at: 0.13, dur: 0.16, gain: 0.14, type: 'triangle', bus: 'ui', filter: { type: 'lowpass', freq: 1100 } });
  }

  /** Estalo curto que acompanha contadores de valor. */
  public playCountTick() {
    if (!this.ready() || !this.gate('count', 0.05)) return;
    this.tone({ freq: 2500, glide: 2100, dur: 0.03, gain: 0.14, attack: 0.002, type: 'triangle', bus: 'ui' });
  }

  // ── Fichas e cartas ───────────────────────────────────────────────────────

  public playChip() {
    if (!this.ready() || !this.gate('chip', 0.03)) return;
    for (const [at, pitch] of [[0, 1], [0.03, 0.93]] as const) {
      this.tone({ freq: 2350 * pitch, glide: 1750 * pitch, at, dur: 0.055, gain: 0.15, type: 'triangle', send: 0.08 });
      this.tone({ freq: 3950 * pitch, at, dur: 0.03, gain: 0.06 });
      this.noise({ at, dur: 0.02, gain: 0.11, filter: { type: 'highpass', freq: 2600 } });
    }
  }

  public playCardDeal(pan = 0) {
    if (!this.ready() || !this.gate('deal', 0.04)) return;
    this.noise({ dur: 0.12, gain: 0.2, attack: 0.025, filter: { type: 'bandpass', freq: 1700, to: 5200, q: 1.1 }, pan });
    this.tone({ freq: 175, glide: 95, at: 0.075, dur: 0.07, gain: 0.15, pan });
    this.noise({ at: 0.078, dur: 0.02, gain: 0.07, filter: { type: 'highpass', freq: 2200 }, pan });
  }

  public playCardFlip(pan = 0) {
    if (!this.ready() || !this.gate('flip', 0.04)) return;
    this.noise({ dur: 0.085, gain: 0.3, attack: 0.012, filter: { type: 'bandpass', freq: 3400, to: 1500, q: 1.4 }, pan });
    this.tone({ freq: 880, glide: 1320, at: 0.035, dur: 0.05, gain: 0.12, type: 'triangle', pan });
  }

  // ── Caça-níqueis ──────────────────────────────────────────────────────────

  /** Batida seca de um rolo ao parar. Também serve de tique genérico. */
  public playSpinTick() {
    this.playReelStop(0, 1);
  }

  public playReelStop(index = 0, total = 5) {
    if (!this.ready() || !this.gate(`reel${index}`, 0.04)) return;
    const pan = total > 1 ? (index / (total - 1)) * 1.1 - 0.55 : 0;
    const pitch = 1 + index * 0.07;
    this.tone({ freq: 150 * pitch, glide: 68 * pitch, dur: 0.11, gain: 0.34, pan });
    this.noise({ dur: 0.045, gain: 0.26, filter: { type: 'bandpass', freq: 1500 * pitch, q: 2 }, pan });
    this.tone({ freq: 1250 * pitch, dur: 0.04, gain: 0.11, type: 'triangle', pan });
  }

  /** Zumbido mecânico dos rolos girando. Pare com `stopReelSpin`. */
  public startReelSpin() {
    this.startLoop('reels', (ctx, output) => {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 760;
      band.Q.value = 0.9;
      const chop = ctx.createGain();
      chop.gain.value = 0.6;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 17;
      const depth = ctx.createGain();
      depth.gain.value = 0.4;
      lfo.connect(depth);
      depth.connect(chop.gain);
      source.connect(band);
      band.connect(chop);
      chop.connect(output);
      const hum = ctx.createOscillator();
      hum.type = 'triangle';
      hum.frequency.value = 62;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.5;
      hum.connect(humGain);
      humGain.connect(output);
      return { nodes: [source, lfo, hum] };
    }, 0.09);
  }

  public stopReelSpin() {
    this.stopLoop('reels', 0.12);
  }

  /** Tensão crescente quando falta um símbolo para o bônus. */
  public playAnticipation(seconds = 1.1) {
    if (!this.ready() || !this.gate('anticipation', 0.5)) return;
    this.tone({ freq: 196, glide: 392, dur: seconds, gain: 0.07, type: 'sawtooth', attack: seconds * 0.6, filter: { type: 'lowpass', freq: 500, to: 2600, q: 3 }, send: 0.2 });
    this.tone({ freq: 294, glide: 587, dur: seconds, gain: 0.05, type: 'triangle', attack: seconds * 0.7 });
  }

  public playGlitch() {
    this.playCascade(0);
  }

  /** Estouro de símbolos em cascata; cada etapa sobe de tom. */
  public playCascade(step = 0) {
    if (!this.ready() || !this.gate('cascade', 0.05)) return;
    const pitch = 2 ** (Math.min(step, 6) / 6);
    this.tone({ freq: 190 * pitch, glide: 1250 * pitch, glideTime: 0.05, dur: 0.13, gain: 0.11, type: 'sawtooth', filter: { type: 'bandpass', freq: 1500 * pitch, q: 3 } });
    this.tone({ freq: 96, glide: 58, at: 0.05, dur: 0.11, gain: 0.1, type: 'square', filter: { type: 'lowpass', freq: 900 } });
    this.noise({ at: 0.01, dur: 0.06, gain: 0.1, filter: { type: 'highpass', freq: 4200 } });
    this.bell(660 * pitch, 0.06, 0.07, { dur: 0.35 });
  }

  public playFreeSpin() {
    if (!this.ready()) return;
    [440, 554.37, 659.25, 880, 1108.73, 1318.51].forEach((freq, index) => this.bell(freq, index * 0.07, 0.13, { dur: 0.6 }));
    this.noise({ dur: 0.6, gain: 0.07, attack: 0.3, filter: { type: 'bandpass', freq: 900, to: 7500, q: 1.6 }, bus: 'win', send: 0.3 });
    this.coins(8, 0.45, 0.5);
  }

  // ── Roleta ────────────────────────────────────────────────────────────────

  public playBallTick(pitch = 950) {
    if (!this.ready() || !this.gate('ball', 0.028)) return;
    this.tone({ freq: pitch, glide: pitch * 0.62, dur: 0.04, gain: 0.24, attack: 0.002, type: 'triangle' });
    this.noise({ dur: 0.014, gain: 0.12, filter: { type: 'highpass', freq: 2200 } });
  }

  /** Bola correndo na pista. `setRouletteRoll` ajusta a intensidade conforme ela perde velocidade. */
  public startRouletteRoll() {
    this.startLoop('roulette', (ctx, output) => {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1500;
      band.Q.value = 1.3;
      const level = ctx.createGain();
      level.gain.value = 1;
      source.connect(band);
      band.connect(level);
      level.connect(output);
      return {
        nodes: [source],
        set: (speed: number) => {
          const value = clamp(speed, 0, 1);
          level.gain.setTargetAtTime(0.15 + value * 0.85, ctx.currentTime, 0.05);
          band.frequency.setTargetAtTime(600 + value * 1500, ctx.currentTime, 0.05);
        },
      };
    }, 0.075);
  }

  public setRouletteRoll(speed: number) {
    this.loops.get('roulette')?.set?.(speed);
  }

  public stopRouletteRoll() {
    this.stopLoop('roulette', 0.2);
  }

  /** Bola caindo na casa: quiques cada vez mais curtos e o encaixe. */
  public playBallDrop() {
    if (!this.ready()) return;
    [[0, 1, 0.14], [0.11, 0.9, 0.11], [0.19, 0.82, 0.08], [0.25, 0.76, 0.05]].forEach(([at, pitch, gain]) => {
      this.tone({ freq: 1150 * pitch, glide: 700 * pitch, at, dur: 0.035, gain, type: 'triangle' });
      this.noise({ at, dur: 0.012, gain: gain * 0.6, filter: { type: 'highpass', freq: 2000 } });
    });
    this.tone({ freq: 240, glide: 120, at: 0.3, dur: 0.09, gain: 0.16 });
  }

  // ── Mines ─────────────────────────────────────────────────────────────────

  public playSafeNode(stepIndex = 0) {
    if (!this.ready()) return;
    const octave = 1 + Math.floor(stepIndex / PENTATONIC.length) * 0.5;
    const freq = PENTATONIC[stepIndex % PENTATONIC.length] * Math.min(octave, 2) * 2;
    this.bell(freq, 0, 0.17, { dur: 0.55, send: 0.3 });
    this.tone({ freq: freq * 4, dur: 0.07, gain: 0.025, bus: 'win' });
    this.noise({ dur: 0.05, gain: 0.04, filter: { type: 'highpass', freq: 6000 }, bus: 'win' });
  }

  public playExplosion() {
    if (!this.ready() || !this.gate('explosion', 0.2)) return;
    this.noise({ dur: 0.05, gain: 0.32, filter: { type: 'highpass', freq: 3000 } });
    this.noise({ dur: 0.65, gain: 0.42, attack: 0.004, filter: { type: 'lowpass', freq: 2600, to: 70, q: 0.7 }, send: 0.35 });
    this.tone({ freq: 135, glide: 30, dur: 0.55, gain: 0.38 });
    this.tone({ freq: 62, glide: 38, at: 0.02, dur: 0.4, gain: 0.22, type: 'triangle' });
  }

  // ── Crash ─────────────────────────────────────────────────────────────────

  public playLaunch() {
    if (!this.ready()) return;
    this.noise({ dur: 0.55, gain: 0.16, attack: 0.25, filter: { type: 'bandpass', freq: 300, to: 2400, q: 1.4 }, send: 0.2 });
    this.tone({ freq: 80, glide: 220, dur: 0.5, gain: 0.14, type: 'sawtooth', attack: 0.2, filter: { type: 'lowpass', freq: 500, to: 1500 } });
  }

  /** Motor que sobe de tom com o multiplicador. Atualize com `setEngine` e encerre com `stopEngine`. */
  public startEngine() {
    this.startLoop('engine', (ctx, output) => {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 320;
      lowpass.Q.value = 5;
      const oscillators = [0, 9].map((detune) => {
        const oscillator = ctx.createOscillator();
        oscillator.type = 'sawtooth';
        oscillator.frequency.value = 55;
        oscillator.detune.value = detune;
        oscillator.connect(lowpass);
        return oscillator;
      });
      const air = ctx.createBufferSource();
      air.buffer = this.noiseBuffer;
      air.loop = true;
      const airBand = ctx.createBiquadFilter();
      airBand.type = 'bandpass';
      airBand.frequency.value = 500;
      airBand.Q.value = 0.8;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.35;
      air.connect(airBand);
      airBand.connect(airGain);
      airGain.connect(output);
      lowpass.connect(output);
      return {
        nodes: [...oscillators, air],
        set: (multiplier: number) => {
          const value = Math.max(1, multiplier);
          const freq = Math.min(520, 55 * value ** 0.62);
          oscillators.forEach((oscillator) => oscillator.frequency.setTargetAtTime(freq, ctx.currentTime, 0.08));
          lowpass.frequency.setTargetAtTime(Math.min(3400, 320 * value ** 0.7), ctx.currentTime, 0.08);
          airBand.frequency.setTargetAtTime(Math.min(4000, 500 * value ** 0.6), ctx.currentTime, 0.08);
        },
      };
    }, 0.085);
  }

  public setEngine(multiplier: number) {
    this.loops.get('engine')?.set?.(multiplier);
  }

  public stopEngine(fade = 0.25) {
    this.stopLoop('engine', fade);
  }

  public playCrashBoom() {
    if (!this.ready()) return;
    this.stopEngine(0.06);
    this.tone({ freq: 640, glide: 42, dur: 0.55, gain: 0.2, type: 'sawtooth', filter: { type: 'lowpass', freq: 1500, to: 110 } });
    this.playExplosion();
  }

  // ── Plinko ────────────────────────────────────────────────────────────────

  /** Peça batendo em um pino. `progress` vai de 0 (topo) a 1 (base). */
  public playPeg(progress = 0, pan = 0) {
    if (!this.ready() || !this.gate('peg', 0.018)) return;
    const freq = 760 + clamp(progress, 0, 1) * 980;
    this.tone({ freq, glide: freq * 0.78, dur: 0.05, gain: 0.22, attack: 0.002, type: 'triangle', pan });
    this.noise({ dur: 0.012, gain: 0.07, filter: { type: 'highpass', freq: 3500 }, pan });
  }

  /** Peça caindo na faixa: sino para multiplicador que paga, baque surdo para o que devolve menos. */
  public playBinLand(multiplier = 1, pan = 0) {
    if (!this.ready()) return;
    if (multiplier >= 1) {
      const freq = 660 * 2 ** Math.min(1.6, Math.log2(Math.max(1, multiplier)) / 3);
      this.bell(freq, 0, 0.16, { dur: 0.5, pan });
      if (multiplier >= 5) this.bell(freq * 1.5, 0.08, 0.12, { dur: 0.6, pan });
    } else {
      this.tone({ freq: 210, glide: 120, dur: 0.13, gain: 0.26, pan });
      this.noise({ dur: 0.04, gain: 0.1, filter: { type: 'lowpass', freq: 900 }, pan });
    }
  }

  // ── Resultados ────────────────────────────────────────────────────────────

  public playCashout() {
    if (!this.ready()) return;
    this.bell(1318.51, 0, 0.2, { dur: 0.7 });
    this.bell(1975.53, 0.09, 0.19, { dur: 0.9 });
    this.coins(7, 0.14, 0.3);
  }

  public playLoss() {
    if (!this.ready() || !this.gate('loss', 0.2)) return;
    this.tone({ freq: 311.13, glide: 277.18, dur: 0.2, gain: 0.11, type: 'triangle', filter: { type: 'lowpass', freq: 950 } });
    this.tone({ freq: 233.08, glide: 196, at: 0.17, dur: 0.32, gain: 0.11, type: 'triangle', filter: { type: 'lowpass', freq: 800 }, send: 0.15 });
  }

  public playWin() {
    if (!this.ready()) return;
    [1046.5, 1318.51, 1567.98, 2093].forEach((freq, index) => this.bell(freq, index * 0.085, index === 3 ? 0.17 : 0.14, { dur: index === 3 ? 0.9 : 0.5 }));
  }

  public playBigWin() {
    if (!this.ready()) return;
    this.tone({ freq: 82, glide: 48, dur: 0.45, gain: 0.26 });
    for (const freq of [523.25, 659.25, 783.99]) {
      this.tone({ freq, dur: 0.55, gain: 0.07, type: 'sawtooth', attack: 0.01, filter: { type: 'lowpass', freq: 2600, to: 900 }, bus: 'win', send: 0.25 });
      this.tone({ freq, dur: 0.6, gain: 0.08, type: 'triangle', bus: 'win' });
    }
    [1046.5, 1318.51, 1567.98, 2093, 2637.02].forEach((freq, index) => this.bell(freq, 0.14 + index * 0.09, 0.15, { dur: 0.8 }));
    this.coins(16, 0.5, 1.1);
    this.bell(2093, 0.75, 0.16, { dur: 1.3, send: 0.4 });
  }

  /** Fanfarra longa do jackpot. */
  public playJackpot() {
    if (!this.ready()) return;
    const stab = (notes: number[], at: number, dur: number) => notes.forEach((freq) => {
      this.tone({ freq, at, dur, gain: 0.075, type: 'sawtooth', attack: 0.012, filter: { type: 'lowpass', freq: 3000, to: 1000 }, bus: 'win', send: 0.3 });
      this.tone({ freq: freq * 2, at, dur: dur * 0.8, gain: 0.04, type: 'triangle', bus: 'win' });
    });
    this.tone({ freq: 90, glide: 45, dur: 0.6, gain: 0.3 });
    stab([261.63, 329.63, 392, 523.25], 0, 0.5);
    stab([349.23, 440, 523.25, 698.46], 0.5, 0.45);
    stab([392, 493.88, 587.33, 783.99], 0.95, 0.45);
    stab([523.25, 659.25, 783.99, 1046.5], 1.4, 1.4);
    [1046.5, 1318.51, 1567.98, 2093, 2637.02, 3135.96].forEach((freq, index) => {
      this.bell(freq, 0.1 + index * 0.075, 0.13, { dur: 0.7 });
      this.bell(freq, 1.45 + index * 0.07, 0.14, { dur: 1 });
    });
    this.noise({ at: 1.3, dur: 1.5, gain: 0.06, attack: 0.5, filter: { type: 'bandpass', freq: 1500, to: 9000, q: 1.2 }, bus: 'win', send: 0.4 });
    this.coins(34, 0.6, 2.6, 0.05);
    this.bell(2093, 2.1, 0.18, { dur: 1.6, send: 0.5 });
  }

  // ── Música ambiente ───────────────────────────────────────────────────────

  private startMusic() {
    if (this.musicTimer || typeof window === 'undefined') return;
    const chords = [
      [110, 164.81, 261.63, 329.63, 392],
      [87.31, 130.81, 220, 261.63, 329.63],
      [130.81, 196, 246.94, 329.63, 392],
      [98, 146.83, 246.94, 293.66, 440],
    ];
    const melody = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    let busOpen = false;
    const schedule = () => {
      // Sem gesto prévio o navegador recusa o áudio; espera o primeiro toque ou tecla.
      if (!this.unlocked || document.hidden) return;
      const ctx = this.ready();
      if (!ctx || !('state' in ctx) || ctx.state !== 'running') return;
      if (!busOpen) {
        const bus = this.buses!.music.gain;
        bus.cancelScheduledValues(ctx.currentTime);
        bus.setTargetAtTime(BUS_LEVEL.music, ctx.currentTime, 0.6);
        busOpen = true;
      }
      if (this.nextChordAt < ctx.currentTime) this.nextChordAt = ctx.currentTime + 0.1;
      while (this.nextChordAt < ctx.currentTime + 1.5) {
        const at = this.nextChordAt - ctx.currentTime;
        const chord = chords[this.chordIndex % chords.length];
        for (const freq of chord) {
          for (const detune of [-7, 7]) {
            this.tone({ freq, at, dur: 9, gain: 0.021, type: 'sawtooth', attack: 3, detune, filter: { type: 'lowpass', freq: 520, to: 880, q: 0.6 }, bus: 'music', send: 0.5 });
          }
        }
        const notes = Math.floor(Math.random() * 3);
        for (let i = 0; i < notes; i++) {
          this.bell(melody[Math.floor(Math.random() * melody.length)], at + 1 + Math.random() * 5.5, 0.035, { dur: 1.6, bus: 'music', send: 0.7, pan: Math.random() - 0.5 });
        }
        this.nextChordAt += 6.5;
        this.chordIndex++;
      }
    };
    this.musicTimer = setInterval(schedule, 500);
    schedule();
  }

  private stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.nextChordAt = 0;
    if (this.buses && this.ctx) {
      // As notas já agendadas somem com o barramento, que reabre quando a música voltar.
      const bus = this.buses.music.gain;
      bus.cancelScheduledValues(this.ctx.currentTime);
      bus.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    }
  }
}

export const sounds = new SoundEngine();

if (typeof window !== 'undefined') {
  // Navegadores suspendem o áudio até o primeiro gesto: retoma o contexto e a música quando ele acontece.
  const unlock = () => sounds.unlock();
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true });

  // Ganchos de diagnóstico, ativos só com `localStorage.matrix_debug = '1'`: permitem renderizar
  // qualquer efeito fora do tempo real para medir pico e duração nos testes automatizados.
  try {
    if (window.localStorage.getItem('matrix_debug') === '1') {
      (window as unknown as { __matrixAudio: unknown }).__matrixAudio = { sounds, SoundEngine };
    }
  } catch {
    // Armazenamento indisponível: segue sem os ganchos.
  }
}

export default sounds;
