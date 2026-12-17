/*
 * UI controller: screens, HUD, popups, input, progress and sound wiring.
 * Game rules live in game.js; drawing lives in renderer.js.
 */
(function (root) {
  "use strict";
  var MO = (root.MazeOut = root.MazeOut || {});

  function $(id) {
    return document.getElementById(id);
  }
  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec - 1e-6));
    return pad2(Math.floor(sec / 60)) + ":" + pad2(sec % 60);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function svgEl(cls, href) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("class", cls);
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    var u = document.createElementNS(ns, "use");
    u.setAttribute("href", href);
    s.appendChild(u);
    return s;
  }

  class App {
    constructor() {
      this.repo = new MO.LevelRepository();
      this.save = new MO.SaveStore();
      this.sound = new MO.SoundManager(this.save.data.sound);
      this.renderer = new MO.Renderer($("board-canvas"));
      this.levels = [];
      this.loadError = false;
      this.game = null;
      this.currentIndex = 0;
      this.playIndex = 0;
      this.screen = "menu";
      this.overlay = null;
      this.frozen = false;
      this.autoHintDone = false;
      this.tipDismissed = false;
      this.hud = {};
      this.toastTimer = null;
      this.resetArmed = false;
      this.lastFrame = 0;
    }

    init() {
      this.bindEvents();
      this.syncSoundUI();
      this.showScreen("menu");
      this.updateMenu();
      this.startLoop();
      var self = this;
      this.repo.load().then(function (levels) {
        self.levels = levels;
        if (!levels.length) {
          self.loadError = true;
          self.updateMenu();
          console.error("Maze Out: cannot load levels", self.repo.errors);
          return;
        }
        self.updateMenu();
        if (self.repo.errors.length)
          console.warn("Maze Out: level warnings", self.repo.errors);
      });
    }

    bindEvents() {
      var self = this;
      function on(id, ev, fn) {
        var el = $(id);
        if (el) el.addEventListener(ev, fn);
      }

      // Main menu
      on("btn-play", "click", function () {
        self.startLevel(self.playIndex);
      });
      on("btn-levels", "click", function () {
        self.sound.play("click");
        self.openLevelSelect();
      });
      on("btn-howto", "click", function () {
        self.sound.play("click");
        self.openOverlay("howto");
      });
      on("btn-menu-sound", "click", function () {
        self.toggleSound();
      });

      // Level select
      on("btn-levels-back", "click", function () {
        self.sound.play("click");
        self.showScreen("menu");
        self.updateMenu();
      });
      on("btn-unlock-all", "click", function () {
        self.save.unlockAll();
        self.renderLevels();
        self.sound.play("click");
        self.toast("Đã mở khoá tất cả màn chơi");
      });

      // HUD
      on("btn-pause", "click", function () {
        self.sound.play("click");
        self.openOverlay("pause");
      });
      on("btn-settings", "click", function () {
        self.sound.play("click");
        self.openOverlay("settings");
      });
      on("btn-hint", "click", function () {
        self.useHint();
      });
      on("btn-restart", "click", function () {
        self.restartLevel();
      });

      // Pause popup
      on("btn-resume", "click", function () {
        self.sound.play("click");
        self.closeOverlay();
      });
      on("btn-pause-restart", "click", function () {
        self.closeOverlay();
        self.restartLevel();
      });
      on("btn-pause-levels", "click", function () {
        self.closeOverlay();
        self.leaveToLevels();
      });
      on("btn-pause-sound", "click", function () {
        self.toggleSound();
      });

      // Win popup
      on("btn-win-next", "click", function () {
        self.sound.play("click");
        var next = self.currentIndex + 1;
        self.closeOverlay();
        if (next < self.levels.length) {
          self.startLevel(next);
        } else {
          self.game = null;
          self.frozen = false;
          self.showScreen("menu");
          self.updateMenu();
        }
      });
      on("btn-win-replay", "click", function () {
        self.closeOverlay();
        self.restartLevel();
      });
      on("btn-win-levels", "click", function () {
        self.closeOverlay();
        self.leaveToLevels();
      });

      // Lose popup
      on("btn-lose-retry", "click", function () {
        self.closeOverlay();
        self.restartLevel();
      });
      on("btn-lose-levels", "click", function () {
        self.closeOverlay();
        self.leaveToLevels();
      });

      // Settings popup
      on("btn-settings-close", "click", function () {
        self.closeOverlay();
      });
      on("btn-settings-done", "click", function () {
        self.closeOverlay();
      });
      on("switch-sound", "click", function () {
        self.toggleSound();
      });
      on("btn-reset-progress", "click", function () {
        self.handleResetProgress();
      });

      // How-to popup
      on("btn-howto-close", "click", function () {
        self.closeOverlay();
      });
      on("btn-howto-done", "click", function () {
        self.closeOverlay();
      });

      // Backdrop click closes dismissible overlays
      ["pause", "settings", "howto"].forEach(function (name) {
        var el = $("overlay-" + name);
        if (el)
          el.addEventListener("pointerdown", function (e) {
            if (e.target === el) self.closeOverlay();
          });
      });

      // Board input
      var canvas = $("board-canvas");
      canvas.addEventListener("pointerdown", function (e) {
        self.onBoardPointerDown(e);
      });
      canvas.addEventListener("contextmenu", function (e) {
        e.preventDefault();
      });

      // Keyboard shortcut
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          if (
            self.overlay === "pause" ||
            self.overlay === "settings" ||
            self.overlay === "howto"
          ) {
            self.closeOverlay();
          } else if (
            !self.overlay &&
            self.screen === "game" &&
            self.game &&
            self.game.state === "playing"
          ) {
            self.openOverlay("pause");
          }
        }
      });

      // Auto-pause when the tab goes to background
      document.addEventListener("visibilitychange", function () {
        if (
          document.hidden &&
          self.screen === "game" &&
          self.game &&
          !self.overlay &&
          self.game.state === "playing"
        ) {
          self.openOverlay("pause");
        }
      });
    }

    /* ---------------- screens & overlays ---------------- */

    showScreen(name) {
      this.screen = name;
      var screens = ["menu", "levels", "game"];
      for (var i = 0; i < screens.length; i++) {
        var el = $("screen-" + screens[i]);
        if (el) el.classList.toggle("is-active", screens[i] === name);
      }
      if (name === "game") {
        var self = this;
        requestAnimationFrame(function () {
          self.renderer.resize();
        });
      }
    }

    openLevelSelect() {
      this.showScreen("levels");
      this.renderLevels();
    }

    openOverlay(name) {
      if (name === "pause") {
        if (
          this.screen !== "game" ||
          !this.game ||
          this.game.state !== "playing"
        )
          return;
        $("pause-sub").textContent =
          "Màn " + (this.currentIndex + 1) + " · " + this.game.level.name;
      }
      if (this.overlay && this.overlay !== name) {
        var prev = $("overlay-" + this.overlay);
        if (prev) prev.classList.remove("is-open");
      }
      this.overlay = name;
      var el = $("overlay-" + name);
      if (el) el.classList.add("is-open");
      if (this.screen === "game" && this.game) {
        if (name === "pause" || name === "settings" || name === "howto")
          this.frozen = true;
      }
      if (name === "settings") {
        this.resetArmed = false;
        $("btn-reset-progress").textContent = "Xoá";
      }
      this.syncSoundUI();
    }

    closeOverlay() {
      if (!this.overlay) return;
      var el = $("overlay-" + this.overlay);
      if (el) el.classList.remove("is-open");
      var was = this.overlay;
      this.overlay = null;
      if (this.screen === "game" && this.game) {
        if (was === "pause" || was === "settings" || was === "howto") {
          if (this.game.state === "playing" || this.game.state === "losing")
            this.frozen = false;
        }
      }
    }

    closeAllOverlays() {
      var names = ["pause", "win", "lose", "settings", "howto"];
      for (var i = 0; i < names.length; i++) {
        var el = $("overlay-" + names[i]);
        if (el) el.classList.remove("is-open");
      }
      this.overlay = null;
    }

    /* ---------------- menu & level select ---------------- */

    updateMenu() {
      var total = this.levels.length;
      var label = $("btn-play-label");
      var btn = $("btn-play");
      if (!total) {
        btn.disabled = true;
        label.textContent = this.loadError
          ? "Không tải được màn chơi"
          : "Đang tải…";
        return;
      }
      btn.disabled = false;
      var next = this.save.nextLevelToPlay(total);
      this.playIndex = Math.max(0, Math.min(total - 1, next - 1));
      if (this.save.allCompleted(total))
        label.textContent = "Chơi lại từ màn 1";
      else if (this.save.hasProgress())
        label.textContent = "Tiếp tục · Màn " + next;
      else label.textContent = "Chơi ngay";
      $("menu-foot-text").textContent = total + " màn chơi · 3 mạng · 1 lối đi";
    }

    renderLevels() {
      var list = $("levels-list");
      list.innerHTML = "";
      var total = this.levels.length;
      var self = this;
      this.levels.forEach(function (lv, i) {
        var idx = i + 1;
        var unlocked = self.save.isUnlocked(idx);
        var comp = self.save.data.completed[idx];
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className =
          "level-row" +
          (unlocked ? "" : " is-locked") +
          (comp ? " is-done" : "");
        btn.disabled = !unlocked;
        var meta;
        if (!unlocked) meta = "Chưa mở khoá";
        else if (comp)
          meta =
            "Hoàn thành · " +
            fmtTime(comp.bestTime) +
            " · " +
            (lv.subtitle || "");
        else meta = lv.subtitle || lv.stats.arrowCount + " mũi tên";
        btn.innerHTML =
          '<span class="level-num">' +
          pad2(idx) +
          "</span>" +
          '<span class="level-info">' +
          '<span class="level-name">' +
          esc(lv.name) +
          "</span>" +
          '<span class="level-meta">' +
          esc(meta) +
          "</span>" +
          "</span>";
        var side = document.createElement("span");
        side.className = "level-side";
        if (!unlocked) {
          side.appendChild(svgEl("icon", "#i-lock"));
        } else if (comp) {
          var stars = document.createElement("span");
          stars.className = "stars-mini";
          for (var s = 0; s < 3; s++)
            stars.appendChild(
              svgEl("icon" + (s < comp.stars ? " is-on" : ""), "#i-star"),
            );
          side.appendChild(stars);
        } else {
          side.appendChild(svgEl("icon", "#i-play"));
        }
        btn.appendChild(side);
        btn.addEventListener("click", function () {
          if (!self.save.isUnlocked(idx)) return;
          self.sound.play("click");
          self.startLevel(i);
        });
        list.appendChild(btn);
      });
      $("levels-progress-label").textContent =
        "Đã hoàn thành " +
        this.save.completedCount(total) +
        "/" +
        total +
        " màn";
      $("btn-unlock-all").style.display = this.save.data.unlockAll
        ? "none"
        : "";
    }

    /* ---------------- gameplay ---------------- */

    startLevel(index) {
      if (!this.levels.length) return;
      index = Math.max(0, Math.min(this.levels.length - 1, index));
      this.currentIndex = index;
      var level = this.levels[index];
      this.closeAllOverlays();
      this.frozen = false;
      this.autoHintDone = false;
      this.tipDismissed = !level.tip;
      this.hud = {};
      this.game = new MO.Game(level, this.makeGameEvents());
      this.renderer.setLevel(level);
      this.showScreen("game");
      this.renderer.resize();
      this.syncHud(true);
      this.updateTip();
      this.sound.play("click");
    }

    restartLevel() {
      this.startLevel(this.currentIndex);
    }

    leaveToLevels() {
      this.game = null;
      this.frozen = false;
      this.showScreen("levels");
      this.renderLevels();
    }

    updateTip() {
      var g = this.game;
      var el = $("tip-banner");
      if (!g || this.tipDismissed || !g.level.tip) {
        el.classList.add("is-hidden");
        return;
      }
      $("tip-text").textContent = g.level.tip;
      el.classList.remove("is-hidden");
    }

    makeGameEvents() {
      var self = this;
      return {
        onLaunch: function (arrow) {
          self.sound.play("launch");
          self.renderer.spawnLaunch(arrow);
          if (!self.tipDismissed) {
            self.tipDismissed = true;
            self.updateTip();
          }
        },
        onQueue: function () {
          self.sound.play("queue");
        },
        onBlocked: function (arrow, blocker, cell) {
          self.sound.play("blocked");
          self.renderer.addRing(cell, [229, 72, 77], 0.85);
          self.renderer.addShake(6);
          self.syncHud();
        },
        onExit: function () {
          self.sound.play("exit");
        },
        onHint: function () {
          self.sound.play("hint");
        },
        onTick: function () {
          self.sound.play("tick");
        },
        onWin: function (stats) {
          self.handleWin(stats);
        },
        onLose: function (reason) {
          self.handleLose(reason);
        },
      };
    }

    syncHud(force) {
      var g = this.game;
      if (!g) return;
      var hud = this.hud;
      if (force) {
        $("hud-level-num").textContent =
          "Màn " + g.level.index + "/" + this.levels.length;
        $("hud-level-name").textContent = g.level.name;
        var hearts = $("hud-hearts");
        hearts.innerHTML = "";
        for (var i = 0; i < g.maxLives; i++)
          hearts.appendChild(svgEl("icon heart", "#i-heart"));
        hud.lives = g.maxLives;
        hud.removed = -1;
        hud.timeText = "";
        hud.low = null;
      }
      if (hud.lives !== g.lives) {
        var lostNow = g.lives < hud.lives;
        hud.lives = g.lives;
        var nodes = $("hud-hearts").children;
        for (var k = 0; k < nodes.length; k++) {
          nodes[k].classList.toggle("is-lost", k >= g.lives);
          if (lostNow && k === g.lives) {
            nodes[k].classList.remove("is-breaking");
            void nodes[k].getBoundingClientRect();
            nodes[k].classList.add("is-breaking");
          }
        }
      }
      if (hud.removed !== g.removed) {
        hud.removed = g.removed;
        var pct = g.total > 0 ? (g.removed / g.total) * 100 : 0;
        $("hud-progress-fill").style.width = pct + "%";
        $("hud-progress-label").textContent = g.removed + "/" + g.total;
      }
      var tText = fmtTime(g.timeLeft);
      if (hud.timeText !== tText) {
        hud.timeText = tText;
        $("hud-timer-text").textContent = tText;
      }
      var low =
        g.timeLeft <= 10 && (g.state === "playing" || g.state === "losing");
      if (hud.low !== low) {
        hud.low = low;
        $("hud-timer").classList.toggle("is-low", low);
      }
    }

    useHint() {
      if (
        !this.game ||
        this.overlay ||
        this.frozen ||
        this.game.state !== "playing"
      )
        return;
      var a = this.game.requestHint(false);
      if (a) this.game.tappedOnce = true;
    }

    onBoardPointerDown(e) {
      if (this.screen !== "game" || !this.game || this.overlay || this.frozen)
        return;
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      var g = this.game;
      if (g.state !== "playing") return;
      g.tappedOnce = true;
      var cell = this.renderer.toCell(e.clientX, e.clientY);
      if (!cell) return;
      var id = g.occ[cell.y * g.cols + cell.x];
      if (!id) return;
      g.tapArrow(id);
      this.syncHud();
    }

    handleWin(stats) {
      var g = this.game;
      var lv = g.level;
      var isLast = this.currentIndex >= this.levels.length - 1;
      this.save.markCompleted(
        lv.index,
        stats.stars,
        stats.timeUsed,
        this.levels.length,
      );
      this.updateMenu();
      this.sound.play("win");
      this.renderer.celebrate();

      var starsEl = $("win-stars");
      starsEl.innerHTML = "";
      for (var i = 0; i < 3; i++) {
        var s = svgEl(
          "icon star" + (i < stats.stars ? " is-on" : ""),
          "#i-star",
        );
        if (i < stats.stars) s.style.animationDelay = 0.18 + i * 0.13 + "s";
        starsEl.appendChild(s);
      }
      $("win-title").textContent = isLast ? "Xuất sắc!" : "Hoàn thành!";
      $("win-sub").textContent = isLast
        ? "Bạn đã chinh phục toàn bộ " + this.levels.length + " màn chơi."
        : "Màn " + lv.index + " · " + lv.name + " đã được giải phóng.";
      $("win-time").textContent = fmtTime(stats.timeUsed);
      $("win-lives").textContent = stats.lives + "/" + stats.maxLives;
      $("btn-win-next-label").textContent = isLast
        ? "Về màn hình chính"
        : "Màn tiếp theo";
      $("win-next-icon").innerHTML =
        '<use href="' + (isLast ? "#i-home" : "#i-next") + '"/>';
      this.openOverlay("win");
    }

    handleLose(reason) {
      var g = this.game;
      this.sound.play("lose");
      var byLives = reason === "lives";
      $("lose-icon-use").setAttribute(
        "href",
        byLives ? "#i-heartbreak" : "#i-hourglass",
      );
      $("lose-title").textContent = byLives ? "Hết mạng!" : "Hết giờ!";
      $("lose-sub").textContent = byLives
        ? "Bạn đã chạm vào mũi tên bị chặn. Hãy quan sát kỹ đường ra trước khi chạm nhé."
        : "Đồng hồ đã về 0 khi vẫn còn mũi tên trên bàn. Thử nhanh hơn ở lần sau!";
      $("lose-remaining").textContent = g.remaining + "/" + g.total;
      $("lose-time").textContent = fmtTime(g.elapsed);
      this.openOverlay("lose");
    }

    /* ---------------- sound & settings ---------------- */

    syncSoundUI() {
      var on = this.sound.enabled;
      var mi = $("menu-sound-icon");
      if (mi) mi.setAttribute("href", on ? "#i-sound-on" : "#i-sound-off");
      var pi = $("pause-sound-icon");
      if (pi) pi.setAttribute("href", on ? "#i-sound-on" : "#i-sound-off");
      var pl = $("pause-sound-label");
      if (pl) pl.textContent = on ? "Âm thanh: Bật" : "Âm thanh: Tắt";
      var sw = $("switch-sound");
      if (sw) sw.setAttribute("aria-checked", on ? "true" : "false");
    }

    toggleSound() {
      this.sound.setEnabled(!this.sound.enabled);
      this.save.setSound(this.sound.enabled);
      this.syncSoundUI();
      if (this.sound.enabled) this.sound.play("click");
    }

    handleResetProgress() {
      var btn = $("btn-reset-progress");
      if (!this.resetArmed) {
        this.resetArmed = true;
        btn.textContent = "Chắc chắn?";
        return;
      }
      this.resetArmed = false;
      btn.textContent = "Xoá";
      this.save.resetProgress();
      this.updateMenu();
      if (this.screen === "levels") this.renderLevels();
      this.sound.play("click");
      this.toast("Đã xoá tiến trình");
    }

    toast(msg) {
      var el = $("toast");
      el.textContent = msg;
      el.classList.add("is-show");
      var self = this;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(function () {
        el.classList.remove("is-show");
      }, 1900);
    }

    /* ---------------- main loop ---------------- */

    startLoop() {
      var self = this;
      function frame(now) {
        if (!self.lastFrame) self.lastFrame = now;
        var dtRaw = (now - self.lastFrame) / 1000;
        self.lastFrame = now;
        var dt = Math.min(Math.max(dtRaw, 0), 0.05);
        var realDt = Math.min(Math.max(dtRaw, 0), 0.25);
        if (self.screen === "game" && self.game) {
          var g = self.game;
          if (!self.frozen) {
            g.update(dt, realDt);
            // Gentle onboarding: after a couple of idle seconds on level 1,
            // softly glow a free arrow once.
            if (
              self.currentIndex === 0 &&
              !self.autoHintDone &&
              !g.tappedOnce &&
              g.state === "playing" &&
              g.elapsed > 2.6
            ) {
              self.autoHintDone = true;
              g.requestHint(true);
            }
          }
          self.syncHud();
          self.renderer.render(g, dt);
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }
  }

  MO.App = App;

  function boot() {
    var app = new App();
    root.MazeOutApp = app; // handy for debugging / automated tests
    app.init();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : this);
