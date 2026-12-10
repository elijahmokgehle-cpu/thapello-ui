import { createAdminCustomerDataGetHandler } from "../../../lib/admin/adminRouteHandlers.js";

export const runtime = "nodejs";
export const GET = createAdminCustomerDataGetHandler();
