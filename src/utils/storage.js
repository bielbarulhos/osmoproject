/* OSMO PROJECT — local preferences (UXP localStorage, persisted per plugin). No network. */
(function (root) {
  "use strict";
  const PREFIX = "osmo.";
  function get(key, fallback) {
    try {
      const raw = root.localStorage && root.localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function set(key, value) {
    try { root.localStorage && root.localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  const DEFAULT_SETTINGS = Object.freeze({
    theme: "blue",
    autoApplySingle: true,
    hidePresets: false,
  });
  function loadSettings() { return Object.assign({}, DEFAULT_SETTINGS, get("settings", {})); }
  function saveSettings(s) { return set("settings", s); }

  (root.OSMO = root.OSMO || {}).storage = { get, set, DEFAULT_SETTINGS, loadSettings, saveSettings };
})(typeof globalThis !== "undefined" ? globalThis : this);
