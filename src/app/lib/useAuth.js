"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { onIdTokenChanged } from "firebase/auth";
import { auth } from "./firebase";
import { PLATFORM_ROLES as PLATFORM_ROLE_VALUES } from "./admin/platformRoles.js";

const PLATFORM_ROLES = new Set(Object.values(PLATFORM_ROLE_VALUES));

export default function useAuth() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [platformRole, setPlatformRole] = useState(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [roleError, setRoleError] = useState("");
  const roleRequestId = useRef(0);

  const loadRole = useCallback(async (currentUser, forceRefresh = false) => {
    const requestId = ++roleRequestId.current;
    if (!currentUser) {
      setPlatformRole(null);
      setRoleError("");
      setRoleLoading(false);
      return;
    }

    setRoleLoading(true);
    try {
      if (forceRefresh) await currentUser.getIdToken(true);
      const tokenResult = await currentUser.getIdTokenResult();
      if (requestId !== roleRequestId.current) return;
      const claim = tokenResult.claims?.platformRole;
      setPlatformRole(PLATFORM_ROLES.has(claim) ? claim : PLATFORM_ROLE_VALUES.CUSTOMER);
      setRoleError("");
    } catch (error) {
      if (requestId !== roleRequestId.current) return;
      console.error("Could not load trusted platform role claims", error?.code || "token-claims-unavailable");
      setPlatformRole(null);
      setRoleError("Your access details could not be refreshed. Try again.");
    } finally {
      if (requestId === roleRequestId.current) setRoleLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
      void loadRole(currentUser);
    });

    return () => {
      unsubscribe();
      roleRequestId.current += 1;
    };
  }, [loadRole]);

  const refreshRole = useCallback(async () => {
    await loadRole(user, true);
  }, [loadRole, user]);

  return { user, loading, platformRole, roleLoading, roleError, refreshRole };
}