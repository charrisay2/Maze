/*
 * Game rules + state machine. Completely independent from rendering and from
 * the frame rate: update(dt, realDt) is driven by elapsed time.
 *
 * States: playing -> won -> finished
 *         playing -> losing (lives hit 0, waiting for the bump animation) -> lost
 *         playing -> lost (time out)
 */
(function (root) {
  "use strict";
  var MO = (root.MazeOut = root.MazeOut || {});

  class Game {
    constructor(level, events) {
      this.level = level;
      this.events = events || {};
      this.cols = level.cols;
      this.rows = level.rows;
      this.arrows = level.arrows.map(function (def, i) {
        return new MO.Arrow(def, i);
      });
      this.byId = new Map(
        this.arrows.map(function (a) {
          return [a.id, a];
        }),
      );
      this.reset();
    }

    reset() {
      this.occ = new Array(this.cols * this.rows).fill(null);
      for (var i = 0; i < this.arrows.length; i++) {
        var a = this.arrows[i];
        a.reset();
        for (var j = 0; j < a.cells.length; j++) {
          var c = a.cells[j];
          this.occ[c.y * this.cols + c.x] = a.id;
        }
      }
      this.state = "playing"; // playing | losing | won | finished | lost
      this.maxLives = this.level.lives;
      this.lives = this.maxLives;
      this.timeLeft = this.level.time;
      this.elapsed = 0;
      this.total = this.arrows.length;
      this.removed = 0;
      this.hintArrowId = null;
      this.winTimer = 0;
      this.loseReason = null;
      this.lastTickSecond = null;
      this.tappedOnce = false;
    }

    get remaining() {
      return this.total - this.removed;
    }

    /** First blocking cell (if any) for an arrow id. */
    inspectArrow(id) {
      var a = this.byId.get(id);
      if (!a) return null;
      return a.inspect(this.occ, this.cols, this.byId);
    }

    /**
     * Player tapped an arrow. Returns 'launch' | 'queue' | 'blocked' | 'ignored'.
     */
    tapArrow(id) {
      if (this.state !== "playing") return "ignored";
      var a = this.byId.get(id);
      if (!a || a.state !== "idle") return "ignored";

      var info = a.inspect(this.occ, this.cols, this.byId);
      if (!info.firstCell) {
        this._launch(a);
        return "launch";
      }
      if (!info.stationary && info.moving) {
        // Only arrows that are already leaving are in the way: wait behind
        // them, no penalty. This keeps rapid taps (and shared exit corridors)
        // fair.
        a.state = "queued";
        if (this.events.onQueue) this.events.onQueue(a, info.moving);
        return "queue";
      }
      // Blocked by an arrow resting on the board -> bump, flash, lose a life.
      a.state = "bumping";
      a.bumpT = 0;
      if (info.stationary) info.stationary.flashT = 0.55;
      this.lives = Math.max(0, this.lives - 1);
      if (this.events.onBlocked)
        this.events.onBlocked(a, info.stationary, info.firstCell);
      if (this.lives <= 0) {
        this.state = "losing";
        this.loseReason = "lives";
      }
      return "blocked";
    }

    _launch(a) {
      a.startFlying(this);
      if (this.hintArrowId === a.id) this.hintArrowId = null;
      if (this.events.onLaunch) this.events.onLaunch(a);
    }

    /**
     * Highlight one arrow that can leave right now. We follow the precomputed
     * solution order and return the first remaining arrow whose exit is clear.
     */
    requestHint(silent) {
      if (this.state !== "playing") return null;
      var order = this.level.solutionOrder;
      for (var i = 0; i < order.length; i++) {
        var a = this.byId.get(order[i]);
        if (!a || a.state !== "idle") continue;
        if (a.isFree(this.occ, this.cols)) {
          a.hintT = 2.8;
          this.hintArrowId = a.id;
          if (!silent && this.events.onHint) this.events.onHint(a);
          return a;
        }
      }
      return null;
    }

    update(dt, realDt) {
      var i, a;
      var anyBump = false;

      // Arrows always animate (even during the "losing" pause).
      for (i = 0; i < this.arrows.length; i++) {
        a = this.arrows[i];
        if (a.update(dt, this)) {
          this.removed++;
          if (this.events.onExit) this.events.onExit(a);
        }
        if (a.state === "bumping") anyBump = true;
      }

      if (this.state === "playing") {
        // Launch queued arrows whose corridor is clear now (FIFO order).
        for (i = 0; i < this.arrows.length; i++) {
          a = this.arrows[i];
          if (a.state !== "queued") continue;
          if (!a.inspect(this.occ, this.cols, this.byId).firstCell)
            this._launch(a);
        }

        var t = realDt == null ? dt : realDt;
        this.timeLeft -= t;
        this.elapsed += t;
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          this.state = "lost";
          this.loseReason = "time";
          if (this.events.onLose) this.events.onLose("time");
          return;
        }
        var sec = Math.ceil(this.timeLeft);
        if (sec <= 10 && sec !== this.lastTickSecond) {
          this.lastTickSecond = sec;
          if (this.events.onTick) this.events.onTick(sec);
        }
        if (this.removed >= this.total) {
          this.state = "won";
          this.winTimer = 0.35;
        }
      } else if (this.state === "won") {
        this.winTimer -= dt;
        if (this.winTimer <= 0) {
          this.state = "finished";
          if (this.events.onWin) this.events.onWin(this.getStats());
        }
      } else if (this.state === "losing") {
        if (!anyBump) {
          this.state = "lost";
          if (this.events.onLose)
            this.events.onLose(this.loseReason || "lives");
        }
      }
    }

    getStats() {
      var totalTime = this.level.time;
      var timeUsed = Math.max(0, totalTime - this.timeLeft);
      var livesLost = this.maxLives - this.lives;
      var stars = 3;
      if (livesLost > 0) stars--;
      if (this.timeLeft < totalTime * 0.25) stars--;
      return {
        timeUsed: timeUsed,
        timeLeft: this.timeLeft,
        lives: this.lives,
        maxLives: this.maxLives,
        stars: Math.max(1, stars),
      };
    }
  }

  MO.Game = Game;
})(typeof window !== "undefined" ? window : this);
