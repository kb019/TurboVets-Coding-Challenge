import { Body, Controller, Get, Headers, MessageEvent, Param, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { Permission, Role } from '../../../../../libs/data/src';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Permissions } from '../rbac/permissions.decorator';
import { Roles } from '../rbac/roles.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { Observable, map } from 'rxjs';
import { AskChatDto } from './dto/ask-chat.dto';
import { ChatService } from './chat.service';

@Controller('chat')
@UseGuards(JwtAuthGuard, RbacGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('ask')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  ask(
    @CurrentUser() user: any,
    @Body() dto: AskChatDto,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ) {
    return this.chatService.ask(user, dto.message, openAiApiKey);
  }

  @Post('confirm/:id')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  confirm(@CurrentUser() user: any, @Param('id') id: string) {
    return this.chatService.confirmAction(user, id);
  }

  @Get('history')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  history(
    @CurrentUser() user: any,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    return this.chatService.history(user, limit ? Number(limit) : 20, before);
  }

  @Sse('stream')
  @Roles(Role.Viewer)
  @Permissions(Permission.TaskRead)
  stream(
    @CurrentUser() user: any,
    @Query('message') message: string,
    @Headers('x-openai-api-key') openAiApiKey?: string,
  ): Observable<MessageEvent> {
    return this.chatService.streamAsk(user, message ?? '', openAiApiKey).pipe(
      map((event) => ({ data: event } as MessageEvent)),
    );
  }
}
