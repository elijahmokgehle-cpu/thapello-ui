export async function isAccountAccessAllowed(db, uid, authTime) {
  const snapshot = await db.collection("adminAccountAccess").doc(uid).get();
  if (!snapshot.exists) return true;

  const access = snapshot.data();
  return access?.enabled === true &&
    Number.isFinite(authTime) &&
    authTime > access.validAfterSeconds;
}
