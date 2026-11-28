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
var command_feedback_exports = {};
__export(command_feedback_exports, {
  CommandFeedbackSequence: () => CommandFeedbackSequence,
  findInProgressCommandFeedback: () => findInProgressCommandFeedback,
  formatCommandFeedback: () => formatCommandFeedback,
  isCommandSuccessful: () => isCommandSuccessful
});
module.exports = __toCommonJS(command_feedback_exports);
var import_runtime_translations = require("./runtime-translations");
const feedbackTranslationKeys = {
  inProgress: "commandFeedbackInProgress",
  apiConfirmed: "commandFeedbackApiConfirmed",
  failed: "commandFeedbackFailed",
  interrupted: "commandFeedbackInterrupted"
};
const commandSucceeded = {
  inProgress: false,
  apiConfirmed: true,
  failed: false,
  interrupted: false
};
class CommandFeedbackSequence {
  currentAttemptByVehicle = /* @__PURE__ */ new Map();
  pendingWritesByVehicle = /* @__PURE__ */ new Map();
  /**
   * Starts a new feedback generation for a vehicle.
   *
   * @param vin Vehicle identifier.
   */
  beginAttempt(vin) {
    var _a;
    const key = vin.toLowerCase();
    const attempt = ((_a = this.currentAttemptByVehicle.get(key)) != null ? _a : 0) + 1;
    this.currentAttemptByVehicle.set(key, attempt);
    return attempt;
  }
  /**
   * Serializes state writes and skips feedback from superseded attempts.
   *
   * @param vin Vehicle identifier.
   * @param attempt Generation returned by {@link beginAttempt}.
   * @param write Asynchronous state-write operation.
   */
  writeIfCurrent(vin, attempt, write) {
    var _a;
    const key = vin.toLowerCase();
    const previous = (_a = this.pendingWritesByVehicle.get(key)) != null ? _a : Promise.resolve();
    const next = previous.catch(() => void 0).then(async () => {
      if (this.currentAttemptByVehicle.get(key) === attempt) {
        await write();
      }
    });
    this.pendingWritesByVehicle.set(key, next);
    return next;
  }
}
function isCommandSuccessful(status) {
  return commandSucceeded[status];
}
function formatCommandFeedback(commandId, status, language) {
  var _a;
  const selectedLanguage = (_a = import_runtime_translations.supportedLanguages.find((item) => item === language)) != null ? _a : "en";
  const commandName = (0, import_runtime_translations.getRuntimeName)(commandId)[selectedLanguage];
  return (0, import_runtime_translations.getRuntimeName)(feedbackTranslationKeys[status])[selectedLanguage].replace("%s", commandName);
}
function findInProgressCommandFeedback(feedbackValue, commandIds) {
  if (typeof feedbackValue !== "string") {
    return void 0;
  }
  for (const commandId of commandIds) {
    if (import_runtime_translations.supportedLanguages.some(
      (language) => formatCommandFeedback(commandId, "inProgress", language) === feedbackValue
    )) {
      return commandId;
    }
  }
  return void 0;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CommandFeedbackSequence,
  findInProgressCommandFeedback,
  formatCommandFeedback,
  isCommandSuccessful
});
//# sourceMappingURL=command-feedback.js.map
