/*
 * OSMO PROJECT — build configuration.
 * debug: true  → development (shows the LAST APPLY diagnostics in Settings).
 * tools/build-release.ps1 sets it to false in the clean release copy.
 */
(function (root) {
  "use strict";
  (root.OSMO = root.OSMO || {}).config = { debug: true };
})(typeof globalThis !== "undefined" ? globalThis : this);
