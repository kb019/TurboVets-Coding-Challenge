import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Permission, Role } from '../../../../../libs/data/src';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Permissions } from '../rbac/permissions.decorator';
import { Roles } from '../rbac/roles.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { CreateTaskDto } from './dto/create-task.dto';
import { MergeDuplicateTaskDto } from './dto/merge-duplicate-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TasksService } from './tasks.service';

@Controller('tasks')
@UseGuards(JwtAuthGuard, RbacGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @Roles(Role.Admin)
  @Permissions(Permission.TaskCreate)
  create(
    @CurrentUser() user: any,
    @Body() dto: CreateTaskDto,
    @Query('skipDuplicateCheck') skipDuplicateCheck?: string,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ) {
    return this.tasksService.create(user, dto, {
      skipDuplicateCheck: skipDuplicateCheck === 'true',
    }, openAiApiKey);
  }

  @Post('duplicate-check')
  @Roles(Role.Admin)
  @Permissions(Permission.TaskCreate)
  previewDuplicates(
    @CurrentUser() user: any,
    @Body() dto: CreateTaskDto,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ) {
    return this.tasksService.previewDuplicateCandidates(user, dto, openAiApiKey);
  }

  @Post('merge-duplicate')
  @Roles(Role.Admin)
  @Permissions(Permission.TaskCreate)
  mergeDuplicate(
    @CurrentUser() user: any,
    @Body() dto: MergeDuplicateTaskDto,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ) {
    return this.tasksService.mergeDuplicate(user, dto, openAiApiKey);
  }

  @Get()
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  list(@CurrentUser() user: any) {
    return this.tasksService.listAccessible(user);
  }

  @Put(':id')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ) {
    return this.tasksService.update(user, id, dto, openAiApiKey);
  }

  @Delete(':id')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.tasksService.remove(user, id);
  }
}
