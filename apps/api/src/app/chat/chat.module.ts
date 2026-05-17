import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { OpenAiModule } from '../openai/openai.module';
import { RbacGuard } from '../rbac/rbac.guard';
import { TasksModule } from '../tasks/tasks.module';
import { UsersModule } from '../users/users.module';
import { ChatController } from './chat.controller';
import { ChatMessage } from './chat-message.entity';
import { ChatService } from './chat.service';
import { PendingChatAction } from './pending-chat-action.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatMessage, PendingChatAction]),
    TasksModule,
    UsersModule,
    AiSearchModule,
    OpenAiModule,
  ],
  controllers: [ChatController],
  providers: [ChatService, RbacGuard],
})
export class ChatModule {}
