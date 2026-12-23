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

  const settings = { ...DEFAULT_SETTINGS };

  let _lastInputTime = 0;
  let _composing = false;

  let _colorCtx = null;
  let _lastColors = null;
  let _lastIsDark = false;

  /** Brightness 0-1 of colours painted over each other, first one at the bottom. */
  function _luminance(colors) {
    if (!_colorCtx) {
      // A canvas understands every CSS colour, including oklch(), lab() and color()
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      _colorCtx = canvas.getContext('2d', { willReadFrequently: true });
    }
    for (const color of colors) {
      _colorCtx.fillStyle = color;
      _colorCtx.fillRect(0, 0, 1, 1);
    }
    const [r, g, b] = _colorCtx.getImageData(0, 0, 1, 1).data;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function _detectIsDarkBg(el) {
    // Collect backgrounds from the element up to the first opaque one
    const colors = [];
    let opaque = false;
    let image = false;
    let node = el;
    while (node && !opaque && !image) {
      const cs = window.getComputedStyle(node);
      const color = cs.backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)') colors.unshift(color);
      opaque = !/^rgba|\//.test(color); // computed colours show alpha only when it is below 1
      image = !opaque && cs.backgroundImage !== 'none'; // cannot tell the colour of an image
      node = node.assignedSlot || node.parentElement || node.getRootNode().host;
    }

    // Nothing opaque found: light text means a dark background. On a page without any
    // background only near-white text does, as grey text is common on the default white.
    // The root's own text turns white when the browser default is dark (color-scheme).
    const hints = [];
    if (!opaque) hints.push(window.getComputedStyle(el).color);
    if (!opaque && !image) hints.push(window.getComputedStyle(document.documentElement).color);

    // Usually the same as for the previous key
    const key = [...colors, image, ...hints].join();
    if (key !== _lastColors) {
      if (!opaque) {
        const lightest = Math.max(...hints.map(color => _luminance(['#fff', color])));
        colors.unshift(lightest > (image ? 0.5 : 0.8) ? '#000' : '#fff');
      }
      _lastIsDark = _luminance(colors) < 0.5;
      _lastColors = key;
    }
    return _lastIsDark;
  }

  const _graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  /** Last character as people see it: an emoji can be many code units long. */
  function _lastChar(text) {
    let last = '';
    // The end is enough: a paste into an <input> arrives here as one long text
    for (const { segment } of _graphemes.segment(text.slice(-64))) last = segment;
    return last;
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

    // Throttle to ~1 per frame
    const now = performance.now();
    if (now - _lastInputTime < 16) return;
    _lastInputTime = now;

    // Measure after this event: only then does the browser scroll the caret into view
    const char = e.data;
    setTimeout(() => _spawnAtCaret(target, char));
  }

  function _spawnAtCaret(target, char) {
    if (!target.isConnected) return; // the page removed the field while handling the event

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
      context.char = _lastChar(char);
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

    let lastPos = null;      // inside its container, so that scrolling is not a move
    let cursorEl = null;
    let findTimer = null;
    let pendingChar = null;  // last character typed in the Docs iframe, for echo and diffuse
    let composedTimer = null;
    let typing = false;      // Docs also moves the cursor while the page loads

    function onKey(e) {
      typing = true;
      flushComposed(); // draw it before this key moves the cursor
      if (!cursorEl || !cursorEl.isConnected) watchCursor();
      if (!settings.enabled || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.isComposing || e.keyCode === 229) return; // raw IME key, onComposed gets the text
      if ([...e.key].length === 1) pendingChar = e.key; // not "Enter" and the like
    }

    function onComposed(e) {
      typing = true;
      if (!settings.enabled || !e.data) return;
      pendingChar = e.data;
      // Docs shows the text while it is being composed, so confirming it may not move
      // the cursor. Give a late move time to use the character, then spawn anyway.
      clearTimeout(composedTimer);
      composedTimer = setTimeout(flushComposed, 80);
    }

    function flushComposed() {
      if (composedTimer === null) return;
      clearTimeout(composedTimer);
      composedTimer = null;
      if (!pendingChar) return; // a cursor move already used it
      spawnAtCursor();
      _lastInputTime = 0; // the key that follows at once gets its own effect
    }

    // Docs types into a same-origin iframe. Listen to it from here: posting the keys
    // as messages would let the page, and any site embedding it, read them.
    // Can run repeatedly: adding the same listener again does nothing.
    function hookTypingFrame() {
      const frame = document.activeElement;
      const doc = frame && frame.tagName === 'IFRAME' ? frame.contentDocument : null; // null if cross-origin
      if (!doc) return;
      doc.addEventListener('keydown', onKey, true);
      doc.addEventListener('compositionstart', flushComposed, true);
      doc.addEventListener('compositionend', onComposed, true);
      // With EditContext, composition events go to that object and never reach the DOM
      const editContext = doc.activeElement && doc.activeElement.editContext;
      if (editContext) {
        editContext.addEventListener('compositionstart', flushComposed);
        editContext.addEventListener('compositionend', onComposed);
      }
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
        context.char = _lastChar(pendingChar);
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

    function cursorPos() {
      const rect = cursorEl.getBoundingClientRect();
      const cursor = cursorEl.closest('.kix-cursor') || cursorEl;
      const from = (cursor.parentElement || cursor).getBoundingClientRect();
      return Math.round(rect.left - from.left) + ',' + Math.round(rect.top - from.top);
    }

    const observer = new MutationObserver(() => {
      hookTypingFrame();
      if (!cursorEl.isConnected) watchCursor(); // Docs replaced it
      if (!settings.enabled || cursorEl.getBoundingClientRect().height <= 0) return;

      const pos = cursorPos();
      // Only spawn when position actually changed (skip blink toggling)
      if (pos === lastPos) return;
      lastPos = pos;
      if (typing) spawnAtCursor();
    });

    function watchCursor() {
      clearTimeout(findTimer);
      const found = CaretDetector.findDocsCaret();
      if (!found) {
        // Cursor not yet in DOM, retry
        findTimer = setTimeout(watchCursor, 500);
        return;
      }
      cursorEl = found;
      if (lastPos === null) lastPos = cursorPos();
      // Docs moves the .kix-cursor around the caret, and may recreate either of them
      const cursor = found.closest('.kix-cursor') || found;
      observer.disconnect();
      observer.observe(cursor, { attributes: true, childList: true, subtree: true });
      if (cursor.parentElement) observer.observe(cursor.parentElement, { childList: true });
    }

    watchCursor();
  }

  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
