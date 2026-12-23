// canvas-manager.js — Full-screen Canvas overlay lifecycle

const CanvasManager = (() => {
  let _host = null;   // Shadow host element
  let _shadow = null;  // Closed shadow root
  let _canvas = null;
  let _ctx = null;
  let _visible = false;
  let _dpr = 1;

  function init(useShadowDOM = true) {
    if (_canvas) return;

    _dpr = window.devicePixelRatio || 1;

    if (useShadowDOM && typeof document.createElement('div').attachShadow === 'function') {
      _host = document.createElement('div');
      _host.id = '__typing-particles-host';
      _host.style.cssText = 'all:initial!important;position:fixed!important;top:0!important;' +
        'left:0!important;width:0!important;height:0!important;overflow:visible!important;' +
        'pointer-events:none!important;z-index:2147483647!important';
      _shadow = _host.attachShadow({ mode: 'closed' });
    } else {
      _shadow = null;
    }

    _canvas = document.createElement('canvas');
    Object.assign(_canvas.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100vw',
      height: '100vh',
      pointerEvents: 'none',
      zIndex: '2147483647',
      display: 'none',
      // Undo the browser's default popover box
      margin: '0',
      padding: '0',
      border: '0',
      background: 'transparent'
    });
    // A popover can be drawn above dialogs and fullscreen elements. "manual" leaves the
    // page's own popovers, focus and Esc alone. It is the canvas and not the host, so that
    // page CSS for [popover] or ::backdrop cannot reach it inside the shadow root.
    if (_canvas.showPopover) _canvas.setAttribute('popover', 'manual');

    // Before the first resize: it applies the devicePixelRatio scale to the context
    _ctx = _canvas.getContext('2d');
    _resizeCanvas();

    if (_shadow) _shadow.appendChild(_canvas); // show() adds it to the page

    window.addEventListener('resize', _resizeCanvas);
  }

  function _resizeCanvas() {
    if (!_canvas) return;
    _dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    _canvas.width = w * _dpr;
    _canvas.height = h * _dpr;
    _canvas.style.width = w + 'px';
    _canvas.style.height = h + 'px';
    if (_ctx) {
      _ctx.setTransform(_dpr, 0, 0, _dpr, 0, 0);
    }
  }

  /**
   * Show the canvas above everything open at this moment. Call it for every burst: a dialog
   * may have opened, or the page may have removed the canvas, since the last one.
   */
  function show() {
    if (!_canvas) return;
    const root = _host || _canvas;
    if (!root.isConnected) document.documentElement.appendChild(root);
    _canvas.style.display = 'block';
    // Undo a zoom on <html>: positions are in screen pixels
    _canvas.style.zoom = 1 / (parseFloat(getComputedStyle(document.documentElement).zoom) || 1);
    if (_canvas.showPopover) {
      // The popover shown last is on top
      if (_canvas.matches(':popover-open')) _canvas.hidePopover();
      _canvas.showPopover();
    }
    _visible = true;
  }

  function hide() {
    if (_canvas && _visible) {
      _canvas.style.display = 'none';
      _visible = false;
    }
  }

  function clear() {
    if (_ctx) {
      _ctx.save();
      _ctx.setTransform(1, 0, 0, 1, 0, 0);
      _ctx.clearRect(0, 0, _canvas.width, _canvas.height);
      _ctx.restore();
    }
  }

  function getCtx() {
    return _ctx;
  }

  function isVisible() {
    return _visible;
  }

  function destroy() {
    window.removeEventListener('resize', _resizeCanvas);
    if (_host && _host.parentNode) {
      _host.parentNode.removeChild(_host);
    } else if (_canvas && _canvas.parentNode) {
      _canvas.parentNode.removeChild(_canvas);
    }
    _canvas = null;
    _ctx = null;
    _host = null;
    _shadow = null;
    _visible = false;
  }

  return { init, show, hide, clear, getCtx, isVisible, destroy };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CanvasManager;
}
