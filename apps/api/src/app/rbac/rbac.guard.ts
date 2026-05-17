import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, roleInherits } from '../../../../../libs/auth/src';
import {
  AuthenticatedUser,
  Permission,
  Role,
} from '../../../../../libs/data/src';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles =
      this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const requiredPermissions =
      this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;

    if (!user) {
      throw new ForbiddenException('Missing authenticated user');
    }

    const meetsRoleRequirement =
      requiredRoles.length === 0 ||
      requiredRoles.some((role) => roleInherits(user.role, role));

    const meetsPermissionRequirement =
      requiredPermissions.length === 0 ||
      requiredPermissions.every((permission) =>
        hasPermission(user.role, permission),
      );

    if (!meetsRoleRequirement || !meetsPermissionRequirement) {
      throw new ForbiddenException('Insufficient permissions');
    }

    return true;
  }
}
