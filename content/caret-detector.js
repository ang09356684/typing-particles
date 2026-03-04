// caret-detector.js — Detect pixel position of the text caret

const CaretDetector = (() => {
  let _mirror = null;

  const MIRROR_STYLE_PROPS = [
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
    'wordSpacing', 'textTransform', 'textIndent', 'textDecoration',
    'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'boxSizing', 'direction', 'textAlign', 'whiteSpace', 'wordWrap',
    'overflowWrap', 'tabSize'
  ];

  function _getMirror() {
    if (_mirror && document.body && document.body.contains(_mirror)) return _mirror;
    if (!document.body) return null;
    _mirror = document.createElement('div');
    _mirror.id = '__tp_mirror';
    Object.assign(_mirror.style, {
      position: 'absolute',
      top: '-9999px',
      left: '-9999px',
      visibility: 'hidden',
      whiteSpace: 'pre-wrap',
      wordWrap: 'break-word',
      overflow: 'hidden'
    });
    document.body.appendChild(_mirror);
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

      // Set mirror dimensions to match element
      mirror.style.width = rect.width + 'px';
      if (el.tagName === 'INPUT') {
        mirror.style.whiteSpace = 'nowrap';
        mirror.style.height = 'auto';
      } else {
        mirror.style.height = rect.height + 'px';
      }

      // Build content up to caret position
      const val = el.value || '';
      const pos = selStart ?? val.length;
      const textBefore = val.substring(0, pos);
      const textAfter = val.substring(pos) || ' ';

      mirror.textContent = '';
      const beforeNode = document.createTextNode(textBefore);
      const marker = document.createElement('span');
      marker.textContent = textAfter.charAt(0) || '|';
      const afterNode = document.createTextNode(textAfter.substring(1));

      mirror.appendChild(beforeNode);
      mirror.appendChild(marker);
      mirror.appendChild(afterNode);

      // Note: do NOT set mirror.scrollTop/scrollLeft here.
      // The el.scrollLeft/scrollTop subtraction below handles scroll offset.
      // Setting both would double-subtract the scroll amount.
      const markerRect = marker.getBoundingClientRect();
      const mirrorRect = mirror.getBoundingClientRect();

      // Convert back to page coordinates relative to the element
      const x = rect.left + (markerRect.left - mirrorRect.left) - el.scrollLeft;
      const y = rect.top + (markerRect.top - mirrorRect.top) - el.scrollTop;
      const result = { x, y: y + markerRect.height * 0.5 };

      // Validate: the caret should be within (or very near) the element
      if (_isInsideElement(result, rect, 30)) {
        return result;
      }
    } catch (_) {
      // Mirror technique failed
    }

    return null;
  }

  /**
   * Get caret coordinates for contenteditable elements.
   * Each method validates that the result is inside the element,
   * so a bad (0,0) from one method falls through to the next.
   */
  function _getCaretFromContentEditable(el) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0).cloneRange();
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

    // Method 4: insert a temporary zero-width space to force layout
    const temp = document.createElement('span');
    temp.textContent = '\u200B';
    try {
      range.insertNode(temp);
      const tempRect = temp.getBoundingClientRect();
      temp.parentNode.removeChild(temp);
      // Restore selection
      sel.removeAllRanges();
      sel.addRange(range);
      if (_accept(tempRect)) {
        return { x: tempRect.left, y: tempRect.top + tempRect.height * 0.5 };
      }
    } catch (_) {
      if (temp.parentNode) temp.parentNode.removeChild(temp);
      sel.removeAllRanges();
      sel.addRange(range);
    }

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

  // ---- Custom editor cursor selectors ----
  // Each entry: { selector, container (optional), getPosition }
  const CUSTOM_CURSORS = [
    {
      // Google Docs (canvas-rendered)
      // The ID element has zero dimensions; use .kix-cursor-caret with actual size.
      // Identify current user's cursor via the #kix-current-user-cursor-caret marker.
      name: 'google-docs',
      match: () => location.hostname.includes('docs.google.com') && location.pathname.includes('/document/'),
      getElement: () => {
        // Strategy: find the marker ID, go up to container, find visible caret inside
        const marker = document.getElementById('kix-current-user-cursor-caret');
        if (marker) {
          const container = marker.closest('.kix-cursor') || marker.parentElement;
          if (container) {
            const carets = container.querySelectorAll('.kix-cursor-caret');
            for (const c of carets) {
              if (c.getBoundingClientRect().height > 0) return c;
            }
          }
        }
        // Fallback: first visible .kix-cursor-caret
        const all = document.querySelectorAll('.kix-cursor-caret');
        for (const c of all) {
          if (c.getBoundingClientRect().height > 0) return c;
        }
        return null;
      }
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

    // Skip password fields
    if (el.tagName === 'INPUT' && el.type === 'password') return null;

    // If the element is hidden (e.g. proxy input in Google Docs), try custom cursors
    if (!_isElementVisible(el)) {
      return _getCaretFromCustomEditor();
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

    // input / textarea
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const pos = _getCaretFromInputable(el);
      if (pos) return pos;
      return _getElementFallback(el);
    }

    // Element is visible but not an input/contenteditable (e.g. keydown on <body>
    // in Google Docs).  Try custom editor cursors as last resort.
    return _getCaretFromCustomEditor();
  }

  return { detect };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CaretDetector;
}
