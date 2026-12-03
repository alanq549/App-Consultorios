"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PreferencesProvisioningAdapter = void 0;
const preferences_service_1 = require("../preferences.service");
class PreferencesProvisioningAdapter {
    provision(userId, tx) { return preferences_service_1.PreferencesService.provision(userId, tx); }
}
exports.PreferencesProvisioningAdapter = PreferencesProvisioningAdapter;
