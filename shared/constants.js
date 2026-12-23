// shared/constants.js — Default settings, used by the content scripts and the popup

const DEFAULT_SETTINGS = {
  enabled: true,
  effect: 'burst',
  intensity: 0.5          // 0.1 – 1.0
};

// Try to export for both module and script contexts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DEFAULT_SETTINGS };
}
