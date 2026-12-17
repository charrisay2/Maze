/*
 * Progress persistence (localStorage). Stores unlocked levels, best result
 * per level, the sound preference. Corrupt or unavailable storage degrades
 * gracefully to defaults.
 */
(function (root) {
  "use strict";
  var MO = (root.MazeOut = root.MazeOut || {});

  class SaveStore {
    constructor(key) {
      this.key = key || "mazeout.save.v1";
      this.data = this._load();
    }

    _defaults() {
      return {
        version: 1,
        unlocked: 1,
        unlockAll: false,
        completed: {},
        sound: true,
      };
    }

    _load() {
      var base = this._defaults();
      try {
        var raw = root.localStorage.getItem(this.key);
        if (!raw) return base;
        var d = JSON.parse(raw);
        if (!d || typeof d !== "object") return base;
        base.unlocked = Math.max(1, parseInt(d.unlocked, 10) || 1);
        base.unlockAll = !!d.unlockAll;
        base.sound = d.sound !== false;
        if (d.completed && typeof d.completed === "object") {
          Object.keys(d.completed).forEach(function (k) {
            var c = d.completed[k];
            if (
              c &&
              typeof c === "object" &&
              Number.isFinite(Number(c.bestTime))
            ) {
              base.completed[k] = {
                stars: Math.max(1, Math.min(3, parseInt(c.stars, 10) || 1)),
                bestTime: Math.max(0, Number(c.bestTime)),
              };
            }
          });
        }
      } catch (e) {
        return base;
      }
      return base;
    }

    save() {
      try {
        root.localStorage.setItem(this.key, JSON.stringify(this.data));
      } catch (e) {
        /* storage full / blocked */
      }
    }

    isUnlocked(index) {
      return this.data.unlockAll || index <= this.data.unlocked;
    }
    isCompleted(index) {
      return !!this.data.completed[index];
    }

    completedCount(total) {
      var n = 0;
      for (var i = 1; i <= total; i++) if (this.data.completed[i]) n++;
      return n;
    }

    allCompleted(total) {
      return total > 0 && this.completedCount(total) >= total;
    }

    markCompleted(index, stars, timeUsed, total) {
      var prev = this.data.completed[index];
      this.data.completed[index] = {
        stars: prev ? Math.max(prev.stars, stars) : stars,
        bestTime: prev ? Math.min(prev.bestTime, timeUsed) : timeUsed,
      };
      this.data.unlocked = Math.min(
        total,
        Math.max(this.data.unlocked, index + 1),
      );
      this.save();
    }

    /** First unlocked, not yet completed level (1-based); otherwise level 1. */
    nextLevelToPlay(total) {
      for (var i = 1; i <= total; i++) {
        if (this.isUnlocked(i) && !this.data.completed[i]) return i;
      }
      return 1;
    }

    hasProgress() {
      return (
        this.data.unlocked > 1 ||
        this.data.unlockAll ||
        Object.keys(this.data.completed).length > 0
      );
    }

    setSound(v) {
      this.data.sound = !!v;
      this.save();
    }
    unlockAll() {
      this.data.unlockAll = true;
      this.save();
    }

    resetProgress() {
      this.data.unlocked = 1;
      this.data.unlockAll = false;
      this.data.completed = {};
      this.save();
    }
  }

  MO.SaveStore = SaveStore;
})(typeof window !== "undefined" ? window : this);
