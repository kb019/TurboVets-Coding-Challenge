import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  AuthenticatedUser,
  Permission,
  Role,
} from '../../../../../libs/data/src';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Permissions } from '../rbac/permissions.decorator';
import { Roles } from '../rbac/roles.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
@UseGuards(JwtAuthGuard, RbacGuard)
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get('hierarchy')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  getHierarchy(@CurrentUser() user: AuthenticatedUser) {
    return this.organizationsService.getHierarchy(user);
  }
}
