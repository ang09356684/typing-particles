// popup.js — Settings page logic

(function () {
  'use strict';

  // --- i18n ---
  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const msg = chrome.i18n.getMessage(el.dataset.i18n);
    if (msg) el.textContent = msg;
  });

  const toggleEnabled = document.getElementById('toggle-enabled');
  const effectList = document.getElementById('effect-list');
  const intensitySlider = document.getElementById('intensity-slider');
  const intensityValue = document.getElementById('intensity-value');

  // Load saved settings
  chrome.storage.sync.get(DEFAULT_SETTINGS, (s) => {
    toggleEnabled.checked = s.enabled;
    intensitySlider.value = s.intensity;
    intensityValue.textContent = Number(s.intensity).toFixed(2);
    _selectCard(s.effect);
  });

  // --- Toggle ---
  toggleEnabled.addEventListener('change', () => {
    chrome.storage.sync.set({ enabled: toggleEnabled.checked });
  });

  // --- Effect cards ---
  effectList.addEventListener('click', (e) => {
    const card = e.target.closest('.effect-card');
    if (!card) return;
    const effect = card.dataset.effect;
    _selectCard(effect);
    chrome.storage.sync.set({ effect });
  });

  function _selectCard(name) {
    effectList.querySelectorAll('.effect-card').forEach(c => {
      c.classList.toggle('active', c.dataset.effect === name);
    });
  }

  // --- Intensity ---
  // chrome.storage.sync takes 120 writes a minute and rejects the rest, so save at most
  // every 600 ms while the slider moves
  let saveTimer = null;

  function _saveIntensity() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    chrome.storage.sync.set({ intensity: parseFloat(intensitySlider.value) });
  }

  intensitySlider.addEventListener('input', () => {
    intensityValue.textContent = Number(intensitySlider.value).toFixed(2);
    if (saveTimer === null) saveTimer = setTimeout(_saveIntensity, 600);
  });

  // The popup may close before the timer ends. A write in pagehide is too late: it is lost.
  window.addEventListener('blur', _saveIntensity);
  document.addEventListener('visibilitychange', _saveIntensity);
})();
