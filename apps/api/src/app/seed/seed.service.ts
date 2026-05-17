import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Role } from '../../../../../libs/data/src';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { Organization } from '../organizations/organization.entity';
import { User } from '../users/user.entity';

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(
    @InjectRepository(Organization)
    private readonly organizationsRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async onModuleInit(): Promise<void> {
    const userCount = await this.usersRepository.count();
    if (userCount > 0) {
      return;
    }

    const rootOrganization = await this.organizationsRepository.save(
      this.organizationsRepository.create({
        name: 'TurboVets HQ',
      }),
    );

    const satelliteOrganization = await this.organizationsRepository.save(
      this.organizationsRepository.create({
        name: 'TurboVets West',
        parentOrganizationId: rootOrganization.id,
      }),
    );

    const passwordHash = await bcrypt.hash('Password123!', 10);

    await this.usersRepository.save([
      this.usersRepository.create({
        firstName: 'Olivia',
        lastName: 'Owner',
        email: 'owner@turbovets.test',
        passwordHash,
        role: Role.Owner,
        organizationId: rootOrganization.id,
      }),
      this.usersRepository.create({
        firstName: 'Adam',
        lastName: 'Admin',
        email: 'admin@turbovets.test',
        passwordHash,
        role: Role.Admin,
        organizationId: rootOrganization.id,
      }),
      this.usersRepository.create({
        firstName: 'Vera',
        lastName: 'Viewer',
        email: 'viewer@turbovets.test',
        passwordHash,
        role: Role.Viewer,
        organizationId: satelliteOrganization.id,
      }),
    ]);
  }
}
