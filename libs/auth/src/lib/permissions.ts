import { Permission, Role } from '../../../data/src';

const roleWeights: Record<Role, number> = {
  [Role.Viewer]: 1,
  [Role.Admin]: 2,
  [Role.Owner]: 3,
};

const permissionMatrix: Record<Role, Permission[]> = {
  [Role.Viewer]: [Permission.TaskRead],
  [Role.Admin]: [
    Permission.TaskCreate,
    Permission.TaskRead,
    Permission.TaskUpdate,
    Permission.TaskDelete,
    Permission.AuditRead,
  ],
  [Role.Owner]: [
    Permission.TaskCreate,
    Permission.TaskRead,
    Permission.TaskUpdate,
    Permission.TaskDelete,
    Permission.AuditRead,
  ],
};

export function roleInherits(role: Role, minimumRole: Role): boolean {
  return roleWeights[role] >= roleWeights[minimumRole];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return permissionMatrix[role].includes(permission);
}
