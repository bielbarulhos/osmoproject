/*
 * OSMO PROJECT — build configuration.
 * debug: true  → development (header button opens the LAST APPLY diagnostics).
 * tools/build-release.ps1 sets it to false in the clean release copy.
 */
(function (root) {
  "use strict";
  (root.OSMO = root.OSMO || {}).config = { debug: true };
})(typeof globalThis !== "undefined" ? globalThis : this);
