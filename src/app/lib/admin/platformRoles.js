export const PLATFORM_ROLE_CLAIM = "platformRole";

export const PLATFORM_ROLES = Object.freeze({
  CUSTOMER: "CUSTOMER",
  ADMIN: "PLATFORM_ADMIN",
  SUPER_ADMIN: "PLATFORM_SUPER_ADMIN",
});

const KNOWN_ROLES = new Set(Object.values(PLATFORM_ROLES));

export function normalizePlatformRole(value) {
  return KNOWN_ROLES.has(value) ? value : PLATFORM_ROLES.CUSTOMER;
}

export function isPlatformAdminRole(role) {
  return role === PLATFORM_ROLES.ADMIN || role === PLATFORM_ROLES.SUPER_ADMIN;
}
