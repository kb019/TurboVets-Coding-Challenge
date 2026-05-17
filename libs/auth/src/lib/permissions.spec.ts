import { Permission, Role } from '../../../data/src';
import { hasPermission, roleInherits } from './permissions';

describe('roleInherits', () => {
  it('Owner inherits Owner', () => expect(roleInherits(Role.Owner, Role.Owner)).toBe(true));
  it('Owner inherits Admin', () => expect(roleInherits(Role.Owner, Role.Admin)).toBe(true));
  it('Owner inherits Viewer', () => expect(roleInherits(Role.Owner, Role.Viewer)).toBe(true));

  it('Admin inherits Admin', () => expect(roleInherits(Role.Admin, Role.Admin)).toBe(true));
  it('Admin inherits Viewer', () => expect(roleInherits(Role.Admin, Role.Viewer)).toBe(true));
  it('Admin does NOT inherit Owner', () => expect(roleInherits(Role.Admin, Role.Owner)).toBe(false));

  it('Viewer inherits Viewer', () => expect(roleInherits(Role.Viewer, Role.Viewer)).toBe(true));
  it('Viewer does NOT inherit Admin', () => expect(roleInherits(Role.Viewer, Role.Admin)).toBe(false));
  it('Viewer does NOT inherit Owner', () => expect(roleInherits(Role.Viewer, Role.Owner)).toBe(false));
});

describe('hasPermission', () => {
  describe('Viewer', () => {
    it('can read tasks', () => expect(hasPermission(Role.Viewer, Permission.TaskRead)).toBe(true));
    it('cannot create tasks', () => expect(hasPermission(Role.Viewer, Permission.TaskCreate)).toBe(false));
    it('cannot update tasks', () => expect(hasPermission(Role.Viewer, Permission.TaskUpdate)).toBe(false));
    it('cannot delete tasks', () => expect(hasPermission(Role.Viewer, Permission.TaskDelete)).toBe(false));
    it('cannot read audit logs', () => expect(hasPermission(Role.Viewer, Permission.AuditRead)).toBe(false));
  });

  describe('Admin', () => {
    it('can read tasks', () => expect(hasPermission(Role.Admin, Permission.TaskRead)).toBe(true));
    it('can create tasks', () => expect(hasPermission(Role.Admin, Permission.TaskCreate)).toBe(true));
    it('can update tasks', () => expect(hasPermission(Role.Admin, Permission.TaskUpdate)).toBe(true));
    it('can delete tasks', () => expect(hasPermission(Role.Admin, Permission.TaskDelete)).toBe(true));
    it('can read audit logs', () => expect(hasPermission(Role.Admin, Permission.AuditRead)).toBe(true));
  });

  describe('Owner', () => {
    it('can read tasks', () => expect(hasPermission(Role.Owner, Permission.TaskRead)).toBe(true));
    it('can create tasks', () => expect(hasPermission(Role.Owner, Permission.TaskCreate)).toBe(true));
    it('can update tasks', () => expect(hasPermission(Role.Owner, Permission.TaskUpdate)).toBe(true));
    it('can delete tasks', () => expect(hasPermission(Role.Owner, Permission.TaskDelete)).toBe(true));
    it('can read audit logs', () => expect(hasPermission(Role.Owner, Permission.AuditRead)).toBe(true));
  });
});
