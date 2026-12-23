// particle-engine.js — Object-pool particle engine with animation loop

const ParticleEngine = (() => {
  // Effects count their speed and lifetime in steps of 1/120 s, whatever the screen's
  // refresh rate. After a stall (hidden tab, long frame) catch up by at most 100 ms.
  const STEP_MS = 1000 / 120;
  const MAX_STEPS = 12;

  const _pool = [];
  let _activeCount = 0;
  let _rafId = null;
  let _lastTime = null;  // time of the previous frame, null while the loop is stopped
  let _pendingMs = 0;    // time not yet turned into steps
  let _currentEffect = null;
  let _canvasManager = null;
  let _poolSize = 300;

  function init(canvasManager, poolSize) {
    _canvasManager = canvasManager;
    _poolSize = poolSize || 300;
    _pool.length = 0;
    _activeCount = 0;
    for (let i = 0; i < _poolSize; i++) {
      _pool.push(_createParticle());
    }
  }

  function _createParticle() {
    return {
      active: false,
      x: 0, y: 0,
      vx: 0, vy: 0,
      size: 0,
      life: 0, maxLife: 0,
      color: '',
      alpha: 1,
      rotation: 0,
      rotationSpeed: 0,
      scale: 1,
      // Effect-specific data
      custom: {}
    };
  }

  function _acquire() {
    for (let i = 0; i < _pool.length; i++) {
      if (!_pool[i].active) {
        _pool[i].active = true;
        _pool[i].custom = {};
        _pool[i].effect = _currentEffect; // finishes with it even if the setting changes
        _activeCount++;
        return _pool[i];
      }
    }
    return null; // Pool exhausted
  }

  function _release(particle) {
    particle.active = false;
    _activeCount--;
  }

  function setEffect(effect) {
    _currentEffect = effect;
  }

  function spawn(x, y, intensity, context) {
    if (!_currentEffect) return;
    _currentEffect.spawn(x, y, intensity, _acquire, context);
    if (_activeCount > 0) {
      if (_canvasManager) _canvasManager.show();
      _startLoop();
    }
  }

  function _startLoop() {
    if (_rafId !== null) return;
    _rafId = requestAnimationFrame(_tick);
  }

  function _stopLoop() {
    if (_rafId !== null) {
      cancelAnimationFrame(_rafId);
      _rafId = null;
    }
    _lastTime = null;
    if (_canvasManager) {
      _canvasManager.clear();
      _canvasManager.hide();
    }
  }

  /**
   * Steps due since the previous frame. Rounds to the nearest step and carries the
   * rest over, so jitter on a 120 Hz screen still gives one step per frame.
   */
  function _stepsDue(now) {
    if (_lastTime === null) {
      _lastTime = now;
      _pendingMs = 0;
      return 1;
    }
    _pendingMs += now - _lastTime;
    _lastTime = now;
    const steps = Math.round(_pendingMs / STEP_MS);
    if (steps > MAX_STEPS) {
      _pendingMs = 0;
      return MAX_STEPS;
    }
    _pendingMs -= steps * STEP_MS;
    return steps;
  }

  function _tick(now) {
    _rafId = null;

    if (_activeCount === 0) {
      _stopLoop();
      return;
    }

    const steps = _stepsDue(now);
    if (steps === 0) {
      // Faster than 120 Hz: nothing has moved, keep the last picture
      _rafId = requestAnimationFrame(_tick);
      return;
    }

    if (_canvasManager) {
      _canvasManager.clear();
      const ctx = _canvasManager.getCtx();

      if (ctx) {
        for (let i = 0; i < _pool.length; i++) {
          const p = _pool[i];
          if (!p.active) continue;

          // Update
          for (let s = 0; s < steps && p.active; s++) {
            p.effect.update(p);
            p.life++;
            if (p.life >= p.maxLife) _release(p);
          }
          if (!p.active) continue;

          // Render
          p.effect.render(ctx, p);
        }
      }
    }

    if (_activeCount > 0) {
      _rafId = requestAnimationFrame(_tick);
    } else {
      _stopLoop();
    }
  }

  function getActiveCount() {
    return _activeCount;
  }

  function clear() {
    for (let i = 0; i < _pool.length; i++) {
      if (_pool[i].active) {
        _pool[i].active = false;
      }
    }
    _activeCount = 0;
    _stopLoop();
  }

  return { init, setEffect, spawn, getActiveCount, clear };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ParticleEngine;
}
