import {
  createAdminSettingsGetHandler,
  createAdminSettingsPatchHandler,
} from "../../../lib/admin/adminRouteHandlers.js";

export const runtime = "nodejs";
export const GET = createAdminSettingsGetHandler();
export const PATCH = createAdminSettingsPatchHandler();
