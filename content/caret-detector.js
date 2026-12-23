// caret-detector.js — Detect pixel position of the text caret

const CaretDetector = (() => {
  let _mirror = null;

  const MIRROR_STYLE_PROPS = [
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch',
    'fontKerning', 'fontFeatureSettings', 'letterSpacing',
    'wordSpacing', 'textTransform', 'textIndent', 'textDecoration',
    'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'direction', 'textAlign', 'whiteSpace', 'wordWrap',
    'overflowWrap', 'wordBreak', 'lineBreak', 'tabSize'
  ];

  // Not password: particles would show how long it is and how fast it is typed.
  // Not checkbox, range, date and so on: they fire input events without any typing.
  const TEXT_INPUT_TYPES = ['text', 'search', 'url', 'tel', 'email', 'number'];

  function _getMirror() {
    if (_mirror && _mirror.isConnected) return _mirror;
    _mirror = document.createElement('div');
    _mirror.id = '__tp_mirror';
    Object.assign(_mirror.style, {
      position: 'absolute',
      top: '-9999px',
      left: '-9999px',
      visibility: 'hidden',
      whiteSpace: 'pre-wrap',
      wordWrap: 'break-word',
      overflow: 'hidden',
      boxSizing: 'border-box'
    });
    // The mirror holds typed text, so keep it out of the page's DOM: inside a closed
    // shadow root, and outside <body>, which may be edited or styled by `body > :last-child`.
    // !important: page rules such as `body > div { min-height: 100vh }` must not show it.
    const host = document.createElement('div');
    host.style.cssText = 'all:initial!important;position:absolute!important;top:0!important;' +
      'left:0!important;width:0!important;height:0!important;overflow:hidden!important;' +
      'visibility:hidden!important;pointer-events:none!important';
    host.attachShadow({ mode: 'closed' }).appendChild(_mirror);
    document.documentElement.appendChild(host);
    return _mirror;
  }

  /**
   * Check if a point is reasonably inside (or near) an element's bounds
   */
  function _isInsideElement(r, elRect, margin) {
    margin = margin || 30;
    const px = r.left ?? r.x;
    const py = r.top ?? r.y;
    if (px == null || py == null) return false;
    return px >= elRect.left - margin && px <= elRect.right + margin &&
           py >= elRect.top  - margin && py <= elRect.bottom + margin;
  }

  /**
   * Check if an element is visible and within the viewport.
   * Filters out hidden proxy inputs (e.g. Google Docs hidden textarea).
   */
  function _isElementVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    // Entirely outside viewport
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
    if (rect.right <= 0 || rect.left >= window.innerWidth) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.opacity === '0' || cs.visibility === 'hidden') return false;
    } catch (_) {
      return false;
    }
    return true;
  }

  /** Screen pixels per layout pixel: not 1 under a CSS transform or zoom. */
  function _scale(screenSize, layoutSize) {
    // Layout sizes are rounded to whole pixels, so a small difference is not a scale
    return Math.abs(screenSize - layoutSize) < 1 ? 1 : screenSize / layoutSize;
  }

  /**
   * Get caret coordinates for <input> or <textarea>
   */
  function _getCaretFromInputable(el) {
    const rect = el.getBoundingClientRect();

    // Safely access selectionStart (throws for some input types like email)
    let selStart;
    try {
      selStart = el.selectionStart;
    } catch (_) {
      selStart = null;
    }

    try {
      const mirror = _getMirror();
      if (!mirror) return null;

      const cs = window.getComputedStyle(el);

      // Copy styles
      for (const prop of MIRROR_STYLE_PROPS) {
        mirror.style[prop] = cs[prop];
      }

      // The mirror stands for the padding box, so that text wraps at the same place.
      // In a <textarea> the client box is just that, without the scrollbar. In an <input>
      // Chrome leaves the padding out of it, so work from the borders there.
      const singleLine = el.tagName === 'INPUT';
      const px = v => parseFloat(v) || 0;
      const left = singleLine ? px(cs.borderLeftWidth) : el.clientLeft;
      const top = singleLine ? px(cs.borderTopWidth) : el.clientTop;
      const width = singleLine ? el.offsetWidth - left - px(cs.borderRightWidth) : el.clientWidth;
      mirror.style.width = width + 'px';
      if (singleLine) mirror.style.whiteSpace = 'pre';

      // Build content up to caret position
      const val = el.value || '';
      const pos = selStart ?? val.length;
      const textBefore = val.substring(0, pos);
      // At the very end the marker stays empty, except on an empty line, which needs some
      // character to get a height. A zero-width one, so that centred text does not shift.
      const textAfter = val.substring(pos) || (/(^|\n)$/.test(val) ? '\u200B' : '');

      mirror.textContent = '';
      const beforeNode = document.createTextNode(textBefore);
      const marker = document.createElement('span');
      marker.textContent = textAfter.charAt(0);
      const afterNode = document.createTextNode(textAfter.substring(1));

      mirror.appendChild(beforeNode);
      mirror.appendChild(marker);
      mirror.appendChild(afterNode);

      // Note: do NOT set mirror.scrollTop/scrollLeft here.
      // The el.scrollLeft/scrollTop subtraction below handles scroll offset.
      // Setting both would double-subtract the scroll amount.
      const markerRect = marker.getBoundingClientRect();
      const mirrorRect = mirror.getBoundingClientRect();

      // Position inside the padding box, in layout pixels
      const mirrorScale = _scale(mirrorRect.width, mirror.offsetWidth);
      const markerX = cs.direction === 'rtl' ? markerRect.right : markerRect.left;
      // Spaces at the end of a full line stick out of the box, but the caret never does
      const innerX = Math.max(px(cs.paddingLeft), Math.min(width - px(cs.paddingRight),
        (markerX - mirrorRect.left) / mirrorScale - el.scrollLeft));
      let innerY;
      if (singleLine) {
        // The browser centres the only line in the content box
        const height = el.offsetHeight - top - px(cs.borderBottomWidth);
        innerY = (height + px(cs.paddingTop) - px(cs.paddingBottom)) / 2;
      } else {
        innerY = (markerRect.top + markerRect.height / 2 - mirrorRect.top) / mirrorScale - el.scrollTop;
      }

      const result = {
        x: rect.left + (left + innerX) * _scale(rect.width, el.offsetWidth),
        y: rect.top + (top + innerY) * _scale(rect.height, el.offsetHeight)
      };

      // Validate: the caret should be within (or very near) the element
      if (_isInsideElement(result, rect, 30)) {
        return result;
      }
    } catch (_) {
      // Mirror technique failed
    }

    return null;
  }

  /** Box of a node next to the caret: first box of the next node, last box of the previous one. */
  function _siblingRect(node, last) {
    let src = node;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      src = document.createRange();
      src.selectNode(node);
    }
    const rects = Array.from(src.getClientRects()).filter(r => r.height > 0);
    return rects[last ? rects.length - 1 : 0] || null;
  }

  /**
   * Read-only position for carets Chrome gives no rect for (empty line, next to
   * an image or chip, start of a text node). Never writes to the page.
   */
  function _caretFromNeighbours(range) {
    let node = range.startContainer;
    let offset = range.startOffset;
    const parentOf = n => n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement;
    const px = v => parseFloat(v) || 0; // 'normal' -> 0
    const lineOf = cs => px(cs.lineHeight) || px(cs.fontSize) * 1.2;
    const style = getComputedStyle(parentOf(node));
    const rtl = style.direction === 'rtl';
    const line = lineOf(style);
    const at = (r, after, el) => {
      let y = r.top + r.height / 2;
      if (r.height > line * 1.5) {
        // Taller than the line. An image stands on the text baseline, just below the
        // caret's middle; before a block of text the caret belongs to its first line.
        const image = el && /^(img|svg|video|canvas)$/i.test(el.nodeName);
        y = image || after ? r.bottom - px(style.fontSize) * 0.35 : r.top + line / 2;
      }
      return { x: after !== rtl ? r.right : r.left, y };
    };

    if (node.nodeType === Node.TEXT_NODE) {
      if (offset < node.length) {
        const next = document.createRange();
        next.setStart(node, offset);
        next.setEnd(node, offset + 1);
        const r = next.getClientRects()[0];
        if (r && r.height > 0) return at(r, false);
      }
      offset = Array.prototype.indexOf.call(node.parentNode.childNodes, node) + (offset > 0 ? 1 : 0);
      node = node.parentNode;
    }

    const kids = node.childNodes;
    for (let i = offset; i < kids.length; i++) {
      const r = _siblingRect(kids[i], false);
      if (r) return at(r, false, kids[i]);
    }
    for (let i = offset - 1; i >= 0; i--) {
      const r = _siblingRect(kids[i], true);
      if (r) return at(r, true, kids[i]);
    }

    // Nothing rendered in the container: start of its first line
    const box = parentOf(node);
    if (!box) return null;
    const cs = getComputedStyle(box);
    const b = box.getBoundingClientRect();
    const left = b.left + px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const right = b.right - px(cs.borderRightWidth) - px(cs.paddingRight);
    const align = cs.textAlign.replace('-webkit-', '');
    const atRight = align === 'right' || align === (rtl ? 'start' : 'end') || (rtl && align === 'justify');
    return {
      x: align === 'center' ? (left + right) / 2 : atRight ? right : left,
      y: b.top + px(cs.borderTopWidth) + px(cs.paddingTop) + lineOf(cs) / 2
    };
  }

  /**
   * Get caret coordinates for contenteditable elements.
   * Each method validates that the result is inside the element,
   * so a bad (0,0) from one method falls through to the next.
   * Only reads: changing the page's DOM or selection here breaks typing.
   */
  function _getCaretFromContentEditable(el) {
    // Inside a shadow root, window.getSelection() only reports a position outside it
    const root = el.getRootNode();
    const sel = root.getSelection ? root.getSelection() : window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0).cloneRange();
    if (!el.contains(range.startContainer)) return null;
    range.collapse(true);

    const elRect = el.getBoundingClientRect();

    // Accept a rect only if it has height and is within the element bounds
    function _accept(r) {
      return r && r.height > 0 && _isInsideElement(r, elRect, 30);
    }

    // Method 1: getClientRects() — most reliable for collapsed ranges
    const rects = range.getClientRects();
    if (rects.length > 0 && _accept(rects[0])) {
      return { x: rects[0].left, y: rects[0].top + rects[0].height * 0.5 };
    }

    // Method 2: measure the character before the caret.
    // Non-collapsed ranges give more reliable coordinates than collapsed ones
    // (fixes Windows Chrome returning (0,0) for collapsed ranges).
    if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
      try {
        const charRange = document.createRange();
        charRange.setStart(range.startContainer, range.startOffset - 1);
        charRange.setEnd(range.startContainer, range.startOffset);
        const charRects = charRange.getClientRects();
        if (charRects.length > 0) {
          const cr = charRects[charRects.length - 1];
          if (cr.height > 0 && _isInsideElement({ left: cr.right, top: cr.top }, elRect, 30)) {
            return { x: cr.right, y: cr.top + cr.height * 0.5 };
          }
        }
      } catch (_) { /* ignore */ }
    }

    // Method 3: getBoundingClientRect()
    const bRect = range.getBoundingClientRect();
    if (_accept(bRect)) {
      return { x: bRect.left, y: bRect.top + bRect.height * 0.5 };
    }

    // Method 4: measure what is next to the caret
    const near = _caretFromNeighbours(range);
    if (near && _isInsideElement(near, elRect, 30)) return near;

    return null;
  }

  /**
   * Fallback: approximate caret position from element bounds.
   * Used when mirror / range methods all fail but element is clearly visible.
   */
  function _getElementFallback(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    // Reject likely hidden proxy inputs (tiny, positioned at viewport origin)
    if (rect.left <= 1 && rect.top <= 1 && rect.width < 50) return null;
    return {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5
    };
  }

  /**
   * The user's own caret in Google Docs. Other people in the document have a .kix-cursor
   * too, so there is no guessing without the id: better no effect than one at their cursor.
   */
  function findDocsCaret() {
    const own = document.getElementById('kix-current-user-cursor-caret');
    const cursor = own && (own.closest('.kix-cursor') || own.parentElement);
    if (!cursor) return null;
    return Array.from(cursor.querySelectorAll('.kix-cursor-caret'))
      .find(c => c.getBoundingClientRect().height > 0) || null;
  }

  // ---- Custom editor cursor selectors ----
  // Each entry: { selector, container (optional), getPosition }
  const CUSTOM_CURSORS = [
    {
      // Google Docs (canvas-rendered)
      name: 'google-docs',
      match: () => location.hostname.includes('docs.google.com') && location.pathname.includes('/document/'),
      getElement: findDocsCaret
    },
    {
      // Google Sheets
      name: 'google-sheets',
      match: () => location.hostname.includes('docs.google.com') && location.pathname.includes('/spreadsheets/'),
      selector: '.active-cell-border'
    },
    {
      // CodeMirror 5
      name: 'codemirror5',
      selector: '.CodeMirror-cursor'
    },
    {
      // CodeMirror 6
      name: 'codemirror6',
      selector: '.cm-cursor'
    },
    {
      // Monaco Editor (VS Code web, etc.)
      name: 'monaco',
      selector: '.monaco-editor .cursor'
    }
  ];

  /**
   * Try to locate a visible custom-editor cursor element and return its position.
   * Used as a fallback when the actual focused element is a hidden proxy.
   */
  function _getCaretFromCustomEditor() {
    for (const cur of CUSTOM_CURSORS) {
      if (cur.match && !cur.match()) continue;

      let el;
      if (cur.getElement) {
        // Direct element lookup (e.g. by ID)
        el = cur.getElement();
      } else {
        const els = document.querySelectorAll(cur.selector);
        if (els.length === 0) continue;
        if (cur.filter) {
          el = cur.filter(Array.from(els));
        } else {
          el = Array.from(els).find(e => {
            const r = e.getBoundingClientRect();
            return r.width + r.height > 0;
          });
        }
      }
      if (!el) continue;

      const rect = el.getBoundingClientRect();
      // Ensure the cursor element is on-screen
      if (rect.width + rect.height === 0) continue;
      if (rect.top < -10 || rect.top > window.innerHeight + 10) continue;
      if (rect.left < -10 || rect.left > window.innerWidth + 10) continue;

      return {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.5,
        _customEditor: cur.name
      };
    }
    return null;
  }

  /**
   * Main entry: detect caret position for the given element.
   * Returns { x, y } in viewport coordinates, or null.
   */
  function detect(el) {
    if (!el) return null;

    if (el.tagName === 'INPUT' && !TEXT_INPUT_TYPES.includes(el.type)) return null;
    if (el.tagName === 'SELECT') return null;

    // If the element is hidden (e.g. proxy input in Google Docs), try custom cursors
    if (!_isElementVisible(el)) {
      return _getCaretFromCustomEditor();
    }

    // input / textarea — before contenteditable: inside an editable host they also
    // report isContentEditable, but their caret is not in the document selection
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const pos = _getCaretFromInputable(el);
      if (pos) return pos;
      return _getElementFallback(el);
    }

    // contenteditable
    if (el.isContentEditable) {
      const pos = _getCaretFromContentEditable(el);
      if (pos) return pos;
      // Fallback only for small contenteditable areas (e.g. search boxes)
      const rect = el.getBoundingClientRect();
      if (rect.height < 200) return _getElementFallback(el);
      return null;
    }

    // Element is visible but not an input/contenteditable (e.g. keydown on <body>
    // in Google Docs).  Try custom editor cursors as last resort.
    return _getCaretFromCustomEditor();
  }

  return { detect, findDocsCaret };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CaretDetector;
}
