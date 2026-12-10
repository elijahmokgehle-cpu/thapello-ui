import {
  createAdminAccountsGetHandler,
  createAdminAccountsPatchHandler,
} from "../../../lib/admin/adminRouteHandlers.js";

export const runtime = "nodejs";
export const GET = createAdminAccountsGetHandler();
export const PATCH = createAdminAccountsPatchHandler();
