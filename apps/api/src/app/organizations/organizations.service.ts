import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { roleInherits } from '../../../../../libs/auth/src';
import {
  AuthenticatedUser,
  OrgHierarchyNodeDto,
  OrgMemberDto,
  Role,
} from '../../../../../libs/data/src';
import { Organization } from './organization.entity';
import { User } from '../users/user.entity';

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(Organization)
    private readonly orgsRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async getHierarchy(user: AuthenticatedUser): Promise<OrgHierarchyNodeDto[]> {
    const allOrgs = await this.orgsRepository.find({
      relations: { users: true },
    });

    const accessibleIds = new Set([user.organizationId]);
    if (roleInherits(user.role, Role.Admin)) {
      allOrgs
        .filter((o) => o.parentOrganizationId === user.organizationId)
        .forEach((c) => accessibleIds.add(c.id));
    }

    const accessibleOrgs = allOrgs.filter((o) => accessibleIds.has(o.id));
    const orgMap = new Map(accessibleOrgs.map((o) => [o.id, o]));

    const rootOrg = orgMap.get(user.organizationId);
    if (!rootOrg) return [];

    const toMemberDto = (u: User): OrgMemberDto => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      role: u.role as Role,
    });

    const toNode = (org: Organization): OrgHierarchyNodeDto => ({
      id: org.id,
      name: org.name,
      parentOrganizationId: org.parentOrganizationId,
      isCurrentUserOrg: org.id === user.organizationId,
      members: org.users.map(toMemberDto),
      children: accessibleOrgs
        .filter((o) => o.parentOrganizationId === org.id)
        .map(toNode),
    });

    return [toNode(rootOrg)];
  }
}
