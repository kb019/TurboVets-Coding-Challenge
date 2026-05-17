import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthenticatedUser, OrgMemberDto, Role } from '../../../../../libs/data/src';
import { In, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { roleInherits } from '../../../../../libs/auth/src';
import { Organization } from '../organizations/organization.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { User } from './user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Organization)
    private readonly organizationsRepository: Repository<Organization>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  async getAuthenticatedUser(userId: string): Promise<AuthenticatedUser> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.toAuthenticatedUser(user);
  }

  async listInScope(currentUser: AuthenticatedUser): Promise<OrgMemberDto[]> {
    const orgIds = [currentUser.organizationId];
    if (roleInherits(currentUser.role, Role.Admin)) {
      const children = await this.organizationsRepository.find({
        where: { parentOrganizationId: currentUser.organizationId },
      });
      orgIds.push(...children.map((o) => o.id));
    } else {
      const ownOrg = await this.organizationsRepository.findOne({
        where: { id: currentUser.organizationId },
      });
      if (ownOrg?.parentOrganizationId) {
        orgIds.push(ownOrg.parentOrganizationId);
      }
    }

    const users = await this.usersRepository.find({
      where: { organizationId: In(orgIds) },
    });

    return users.map((u) => this.toMemberDto(u));
  }

  async create(currentUser: AuthenticatedUser, dto: CreateUserDto): Promise<OrgMemberDto> {
    if (dto.role === Role.Owner && !roleInherits(currentUser.role, Role.Owner)) {
      throw new ForbiddenException('Only owners can create other owners');
    }

    const existing = await this.usersRepository.findOne({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = this.usersRepository.create({
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email,
      passwordHash,
      role: dto.role,
      organizationId: dto.organizationId,
    });

    const saved = await this.usersRepository.save(user);
    return this.toMemberDto(saved);
  }

  toAuthenticatedUser(user: User): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      organizationId: user.organizationId,
      role: user.role,
    };
  }

  private toMemberDto(user: User): OrgMemberDto {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
    };
  }
}
