// settings-bridge.js — Listen for chrome.storage changes and apply settings

const SettingsBridge = (() => {
  let _callback = null;

  function init(callback) {
    _callback = callback;

    // Load initial settings
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (result) => {
        if (_callback) _callback(result);
      });

      // Listen for changes
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        const updated = {};
        for (const key in changes) {
          updated[key] = changes[key].newValue ?? DEFAULT_SETTINGS[key]; // undefined when cleared
        }
        if (_callback) _callback(updated);
      });
    } else {
      // Not in extension context (e.g., prototype) — use defaults
      if (_callback) _callback(DEFAULT_SETTINGS);
    }
  }

  return { init };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SettingsBridge;
}
