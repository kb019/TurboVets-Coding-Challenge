import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiSearchModule } from './ai-search/ai-search.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { ChatMessage } from './chat/chat-message.entity';
import { PendingChatAction } from './chat/pending-chat-action.entity';
import { Organization } from './organizations/organization.entity';
import { OrganizationsModule } from './organizations/organizations.module';
import { SeedModule } from './seed/seed.module';
import { TaskEmbedding } from './ai-search/task-embedding.entity';
import { Task } from './tasks/task.entity';
import { TasksModule } from './tasks/tasks.module';
import { User } from './users/user.entity';
import { AuditLogEntry } from './audit-log/audit-log.entity';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'sqlite',
        database: configService.get<string>('DATABASE_URL', 'data.sqlite'),
        entities: [
          User,
          Organization,
          Task,
          AuditLogEntry,
          TaskEmbedding,
          ChatMessage,
          PendingChatAction,
        ],
        synchronize: true,
      }),
    }),
    AuthModule,
    AiSearchModule,
    TasksModule,
    AuditLogModule,
    ChatModule,
    OrganizationsModule,
    SeedModule,
  ],
})
export class AppModule {}
