// content.js — Entry point: event listening and input detection

(function () {
  'use strict';

  const EFFECTS = {
    burst: BurstEffect,
    echo: EchoEffect,
    vortex: VortexEffect,
    sparkle: SparkleEffect,
    firefly: FireflyEffect,
    confetti: ConfettiEffect,
    bubble: BubbleEffect,
    frost: FrostEffect,
    flame: FlameEffect,
    ripple: RippleEffect,
    electric: ElectricEffect,
    diffuse: DiffuseEffect
  };

  let settings = {
    enabled: true,
    effect: 'burst',
    intensity: 0.5
  };

  let _lastInputTime = 0;
  let _composing = false;

  function _detectIsDarkBg(el) {
    let current = el;
    while (current && current !== document.documentElement) {
      const bg = window.getComputedStyle(current).backgroundColor;
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (m) {
        const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        if (a < 0.1) { current = current.parentElement; continue; }
        const lum = (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
        return lum < 0.5;
      }
      current = current.parentElement;
    }
    return false;
  }

  // --- Initialization ---
  function init() {
    CanvasManager.init(true); // Use shadow DOM
    ParticleEngine.init(CanvasManager, 300);
    ParticleEngine.setEffect(EFFECTS[settings.effect]);

    // Load settings via bridge
    SettingsBridge.init((updated) => {
      Object.assign(settings, updated);

      if (settings.enabled) {
        ParticleEngine.setEffect(EFFECTS[settings.effect] || EFFECTS.burst);
      } else {
        ParticleEngine.clear();
      }
    });

    // Listen for input events in capture phase
    document.addEventListener('input', _onInput, true);

    // IME composition handling
    document.addEventListener('compositionstart', () => { _composing = true; }, true);
    document.addEventListener('compositionend', (e) => {
      _composing = false;
      // Trigger a burst for the composed text
      _onInput(e);
    }, true);

    // Google Docs: cursor DOM is in top frame, but input events fire in an
    // iframe. Use MutationObserver on the cursor element to detect movement.
    if (window === window.top) {
      _initCustomEditorObserver();
    }
  }

  function _onInput(e) {
    if (!settings.enabled) return;
    if (_composing) return;

    // Find the actual target (handle shadow DOM)
    const target = e.composedPath ? e.composedPath()[0] : e.target;
    if (!target) return;

    _spawnAtCaret(target, e.data);
  }

  function _spawnAtCaret(target, char) {
    // Throttle to ~1 per frame
    const now = performance.now();
    if (now - _lastInputTime < 16) return;
    _lastInputTime = now;

    if (!target) return;

    const pos = CaretDetector.detect(target);
    if (!pos) return;

    // For custom editors (Google Docs etc.), get context from the editing surface
    // rather than the hidden proxy input
    let contextEl = target;
    if (pos._customEditor) {
      const surface = document.querySelector('.kix-appview-editor')
        || document.querySelector('.CodeMirror')
        || document.querySelector('.cm-editor')
        || document.querySelector('.monaco-editor')
        || document.body;
      contextEl = surface;
    }

    const isDarkBg = _detectIsDarkBg(contextEl);
    let context = { isDarkBg };
    if (char) {
      const cs = window.getComputedStyle(contextEl);
      context.char = char.slice(-1);
      context.fontFamily = cs.fontFamily;
      context.fontSize = parseFloat(cs.fontSize) || 16;
      context.fontWeight = cs.fontWeight || '400';
    }

    ParticleEngine.spawn(pos.x, pos.y, settings.intensity, context);
  }

  /**
   * For custom editors (Google Docs) where input events fire in an iframe
   * but the cursor element is in the top frame: observe cursor position changes
   * via MutationObserver instead of relying on input events.
   */
  function _initCustomEditorObserver() {
    // Only activate on Google Docs for now
    if (!location.hostname.includes('docs.google.com')) return;
    if (!location.pathname.includes('/document/')) return;

    let lastX = -1, lastY = -1;
    let cursorEl = null;
    let observer = null;
    let pendingChar = null;  // last character typed in the Docs iframe, for echo and diffuse

    function onKey(e) {
      if (!settings.enabled || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.isComposing || e.keyCode === 229) return; // raw IME key, onComposed gets the text
      if (e.key.length === 1) pendingChar = e.key;
    }

    function onComposed(e) {
      if (!settings.enabled || !e.data) return;
      pendingChar = e.data;
      // Docs shows the text while it is being composed, so confirming it may not move
      // the cursor. Give a late move time to use the character, then spawn anyway.
      setTimeout(() => { if (pendingChar === e.data) spawnAtCursor(); }, 80);
    }

    // Docs types into a same-origin iframe. Listen to it from here: posting the keys
    // as messages would let the page, and any site embedding it, read them.
    // Can run repeatedly: adding the same listener again does nothing.
    function hookTypingFrame() {
      const frame = document.activeElement;
      const doc = frame && frame.tagName === 'IFRAME' ? frame.contentDocument : null; // null if cross-origin
      if (!doc) return;
      doc.addEventListener('keydown', onKey, true);
      doc.addEventListener('compositionend', onComposed, true);
      // With EditContext, composition events go to that object and never reach the DOM
      const editContext = doc.activeElement && doc.activeElement.editContext;
      if (editContext) editContext.addEventListener('compositionend', onComposed);
    }
    window.addEventListener('blur', () => setTimeout(hookTypingFrame));
    hookTypingFrame();

    function spawnAtCursor() {
      if (!settings.enabled || !cursorEl) return;
      const rect = cursorEl.getBoundingClientRect();
      if (rect.height <= 0) return;

      // Throttle
      const now = performance.now();
      if (now - _lastInputTime < 16) return;
      _lastInputTime = now;

      const surface = document.querySelector('.kix-appview-editor') || document.body;
      const isDarkBg = _detectIsDarkBg(surface);
      const context = { isDarkBg };

      // Attach character info for text-based effects (echo, diffuse)
      if (pendingChar) {
        const cs = window.getComputedStyle(surface);
        context.char = pendingChar.slice(-1);
        context.fontFamily = cs.fontFamily || 'Arial';
        context.fontSize = parseFloat(cs.fontSize) || 14;
        context.fontWeight = cs.fontWeight || '400';
        pendingChar = null;
      }

      ParticleEngine.spawn(
        rect.left + rect.width * 0.5,
        rect.top + rect.height * 0.5,
        settings.intensity,
        context
      );
    }

    function findAndObserveCursor() {
      // Find a visible .kix-cursor-caret
      const carets = document.querySelectorAll('.kix-cursor-caret');
      let found = null;
      for (const c of carets) {
        if (c.getBoundingClientRect().height > 0) { found = c; break; }
      }
      if (!found) {
        // Cursor not yet in DOM, retry
        setTimeout(findAndObserveCursor, 500);
        return;
      }

      cursorEl = found;
      observer = new MutationObserver(() => {
        hookTypingFrame();
        if (!settings.enabled) return;
        const rect = cursorEl.getBoundingClientRect();
        if (rect.height <= 0) return;

        const x = Math.round(rect.left);
        const y = Math.round(rect.top);
        // Only spawn when position actually changed (skip blink toggling)
        if (x === lastX && y === lastY) return;
        lastX = x;
        lastY = y;
        spawnAtCursor();
      });

      // Observe style changes (cursor position) and parent changes (cursor recreated)
      observer.observe(cursorEl, { attributes: true });
      if (cursorEl.parentElement) {
        observer.observe(cursorEl.parentElement, { childList: true, subtree: true });
      }
    }

    findAndObserveCursor();
  }

  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
