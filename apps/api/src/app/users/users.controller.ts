import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Role } from '../../../../../libs/data/src';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RbacGuard } from '../rbac/rbac.guard';
import { Roles } from '../rbac/roles.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(JwtAuthGuard, RbacGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles(Role.Viewer)
  list(@CurrentUser() user: any) {
    return this.usersService.listInScope(user);
  }

  @Post()
  @Roles(Role.Admin)
  create(@CurrentUser() user: any, @Body() dto: CreateUserDto) {
    return this.usersService.create(user, dto);
  }
}
