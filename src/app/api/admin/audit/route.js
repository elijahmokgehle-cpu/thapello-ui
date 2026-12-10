import { createAdminAuditGetHandler } from "../../../lib/admin/adminRouteHandlers.js";

export const runtime = "nodejs";
export const GET = createAdminAuditGetHandler();
