import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission, Role } from '../../../../../libs/data/src';
import { PERMISSIONS_KEY } from './permissions.decorator';
import { ROLES_KEY } from './roles.decorator';
import { RbacGuard } from './rbac.guard';

const makeCtx = (user: unknown): ExecutionContext =>
  ({
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

const makeReflector = (roles: Role[] = [], permissions: Permission[] = []) => {
  const ref = { getAllAndOverride: jest.fn() } as unknown as jest.Mocked<Reflector>;
  ref.getAllAndOverride.mockImplementation((key) => {
    if (key === ROLES_KEY) return roles;
    if (key === PERMISSIONS_KEY) return permissions;
    return [];
  });
  return ref;
};

describe('RbacGuard', () => {
  it('allows any authenticated user when no roles or permissions are required', () => {
    const guard = new RbacGuard(makeReflector());
    expect(guard.canActivate(makeCtx({ role: Role.Viewer }))).toBe(true);
  });

  it('throws ForbiddenException when request has no user', () => {
    const guard = new RbacGuard(makeReflector());
    expect(() => guard.canActivate(makeCtx(undefined))).toThrow(ForbiddenException);
  });

  describe('role requirements', () => {
    it('allows Owner on Admin-required route', () => {
      const guard = new RbacGuard(makeReflector([Role.Admin]));
      expect(guard.canActivate(makeCtx({ role: Role.Owner }))).toBe(true);
    });

    it('allows Admin on Admin-required route', () => {
      const guard = new RbacGuard(makeReflector([Role.Admin]));
      expect(guard.canActivate(makeCtx({ role: Role.Admin }))).toBe(true);
    });

    it('denies Viewer on Admin-required route', () => {
      const guard = new RbacGuard(makeReflector([Role.Admin]));
      expect(() => guard.canActivate(makeCtx({ role: Role.Viewer }))).toThrow(ForbiddenException);
    });

    it('denies Admin on Owner-required route', () => {
      const guard = new RbacGuard(makeReflector([Role.Owner]));
      expect(() => guard.canActivate(makeCtx({ role: Role.Admin }))).toThrow(ForbiddenException);
    });
  });

  describe('permission requirements', () => {
    it('allows Admin for TaskCreate permission', () => {
      const guard = new RbacGuard(makeReflector([], [Permission.TaskCreate]));
      expect(guard.canActivate(makeCtx({ role: Role.Admin }))).toBe(true);
    });

    it('denies Viewer for TaskCreate permission', () => {
      const guard = new RbacGuard(makeReflector([], [Permission.TaskCreate]));
      expect(() => guard.canActivate(makeCtx({ role: Role.Viewer }))).toThrow(ForbiddenException);
    });

    it('denies Viewer for AuditRead permission', () => {
      const guard = new RbacGuard(makeReflector([], [Permission.AuditRead]));
      expect(() => guard.canActivate(makeCtx({ role: Role.Viewer }))).toThrow(ForbiddenException);
    });

    it('allows Owner for AuditRead permission', () => {
      const guard = new RbacGuard(makeReflector([], [Permission.AuditRead]));
      expect(guard.canActivate(makeCtx({ role: Role.Owner }))).toBe(true);
    });
  });
});
