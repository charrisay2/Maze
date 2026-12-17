/*
 * Tiny WebAudio synth: no audio files needed.
 * Every effect is generated from oscillators so the game stays lightweight.
 */
(function (root) {
  "use strict";
  var MO = (root.MazeOut = root.MazeOut || {});

  class SoundManager {
    constructor(enabled) {
      this.enabled = enabled !== false;
      this.ctx = null;
      this.master = null;
    }

    setEnabled(v) {
      this.enabled = !!v;
      if (this.master) this.master.gain.value = this.enabled ? 0.6 : 0;
    }

    unlock() {
      if (!this.ctx) {
        var AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return;
        try {
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.enabled ? 0.6 : 0;
          this.master.connect(this.ctx.destination);
        } catch (e) {
          this.ctx = null;
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(function () {});
      }
    }

    tone(opt) {
      if (!this.ctx || !this.master) return;
      var t0 = this.ctx.currentTime + (opt.delay || 0);
      var dur = opt.dur || 0.12;
      var osc = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      osc.type = opt.type || "sine";
      osc.frequency.setValueAtTime(opt.from, t0);
      if (opt.to && opt.to !== opt.from) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, opt.to),
          t0 + dur,
        );
      }
      var v = opt.gain || 0.08;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + Math.min(0.02, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    }

    play(name) {
      if (!this.enabled) return;
      this.unlock();
      if (!this.ctx) return;
      var self = this;
      switch (name) {
        case "click":
          this.tone({
            from: 620,
            to: 520,
            type: "sine",
            dur: 0.05,
            gain: 0.04,
          });
          break;
        case "launch":
          this.tone({
            from: 420,
            to: 880,
            type: "triangle",
            dur: 0.18,
            gain: 0.085,
          });
          this.tone({
            from: 210,
            to: 440,
            type: "sine",
            dur: 0.16,
            gain: 0.04,
          });
          break;
        case "exit":
          this.tone({
            from: 1040,
            to: 1320,
            type: "sine",
            dur: 0.07,
            gain: 0.03,
          });
          break;
        case "queue":
          this.tone({
            from: 500,
            to: 560,
            type: "sine",
            dur: 0.06,
            gain: 0.035,
          });
          break;
        case "blocked":
          this.tone({
            from: 170,
            to: 90,
            type: "sawtooth",
            dur: 0.2,
            gain: 0.07,
          });
          this.tone({
            from: 120,
            to: 70,
            type: "square",
            dur: 0.16,
            gain: 0.028,
          });
          break;
        case "hint":
          this.tone({ from: 660, type: "sine", dur: 0.12, gain: 0.055 });
          this.tone({
            from: 880,
            type: "sine",
            dur: 0.16,
            gain: 0.055,
            delay: 0.1,
          });
          break;
        case "tick":
          this.tone({ from: 980, type: "sine", dur: 0.04, gain: 0.028 });
          break;
        case "win":
          [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
            self.tone({
              from: f,
              type: "triangle",
              dur: 0.26,
              gain: 0.075,
              delay: i * 0.09,
            });
          });
          break;
        case "lose":
          [392, 329.63, 261.63].forEach(function (f, i) {
            self.tone({
              from: f,
              to: f * 0.94,
              type: "sine",
              dur: 0.26,
              gain: 0.07,
              delay: i * 0.12,
            });
          });
          break;
        default:
          break;
      }
    }
  }

  MO.SoundManager = SoundManager;
})(typeof window !== "undefined" ? window : this);
