import { PreferencesService } from "../preferences.service";
import type { PreferencesProvisioningPort } from "../preferences-provisioning.port";
export class PreferencesProvisioningAdapter implements PreferencesProvisioningPort {
  provision(userId: number, tx: Parameters<PreferencesProvisioningPort["provision"]>[1]) { return PreferencesService.provision(userId, tx); }
}
