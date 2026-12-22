"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var login_health_exports = {};
__export(login_health_exports, {
  LoginHealth: () => LoginHealth,
  SaicLoginRejectedError: () => SaicLoginRejectedError
});
module.exports = __toCommonJS(login_health_exports);
const LOGIN_REJECTION_GRACE_MS = 6e4;
class SaicLoginRejectedError extends Error {
  /**
   * @param code A numeric SAIC response code, or undefined if the response did not contain a usable code.
   */
  constructor(code) {
    super(`SAIC login was rejected with code ${code ?? "unknown"}`);
    this.code = code;
    this.name = "SaicLoginRejectedError";
  }
  code;
}
class LoginHealth {
  attempt = 0;
  latestOutcome = 0;
  rejection;
  /** Order overlapping login attempts so stale replies cannot supersede newer outcomes. */
  begin() {
    return ++this.attempt;
  }
  /**
   * @param attempt Identifier returned by begin.
   * @param now Current time in milliseconds.
   * @param error Optional failure. No failure marks a successful login.
   */
  finish(attempt, now, error) {
    if (attempt <= this.latestOutcome) {
      return;
    }
    this.latestOutcome = attempt;
    const code = error instanceof SaicLoginRejectedError ? error.code : void 0;
    if (code === void 0 || code === 0 || code === 429) {
      this.rejection = void 0;
      return;
    }
    if (this.rejection?.code !== code) {
      this.rejection = { code, since: now, confirmed: false };
    } else if (now - this.rejection.since >= LOGIN_REJECTION_GRACE_MS) {
      this.rejection.confirmed = true;
    }
  }
  /** Return current findings without embedding any provider response or account data. */
  findings() {
    if (!this.rejection?.confirmed) {
      return [];
    }
    return [
      {
        check: "loginRejected",
        severity: "error",
        lens: "running",
        title: { en: "iSmart login rejected", de: "iSmart-Anmeldung abgelehnt" },
        message: {
          en: "SAIC repeatedly rejected the login. Check whether you can sign in to the iSmart app, then verify the region, login method and selected credential in the adapter settings.",
          de: "SAIC hat die Anmeldung wiederholt abgelehnt. Pr\xFCfe den Login in der iSmart-App und danach Region, Anmeldeart und ausgew\xE4hlte Zugangsdaten in den Adaptereinstellungen."
        }
      }
    ];
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LoginHealth,
  SaicLoginRejectedError
});
//# sourceMappingURL=login-health.js.map
