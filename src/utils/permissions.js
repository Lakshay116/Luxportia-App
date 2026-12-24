/**
 * Role & Rights Permission Helper for Mobile
 * Provides unified access checks for UI elements (screens, buttons, forms, actions)
 */

export function getFormPermissions(user, formKey) {
  // ADMIN role has full permissions across all modules
  const isAdmin = user?.role === 'ADMIN' || user?.role?.toUpperCase?.() === 'ADMIN';
  if (isAdmin) {
    return {
      hasAccess: true,
      canCreate: true,
      canRead: true,
      canUpdate: true,
      canDelete: true,
      canExport: true,
    };
  }

  const moduleRights = user?.rights?.[formKey];
  const canRead = Boolean(moduleRights?.ReadAccess);
  const hasAccess = Boolean(moduleRights?.HasAccess && canRead);

  if (!hasAccess || !canRead) {
    return {
      hasAccess: false,
      canCreate: false,
      canRead: false,
      canUpdate: false,
      canDelete: false,
      canExport: false,
    };
  }

  return {
    hasAccess: true,
    canCreate: Boolean(moduleRights.CreateAccess),
    canRead: true,
    canUpdate: Boolean(moduleRights.UpdateAccess),
    canDelete: Boolean(moduleRights.DeleteAccess),
    canExport: Boolean(moduleRights.ExportAccess),
  };
}
