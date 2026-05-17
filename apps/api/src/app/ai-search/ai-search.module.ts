import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OpenAiModule } from '../openai/openai.module';
import { Task } from '../tasks/task.entity';
import { AiSearchService } from './ai-search.service';
import { TaskEmbedding } from './task-embedding.entity';

@Module({
  imports: [TypeOrmModule.forFeature([TaskEmbedding, Task]), OpenAiModule],
  providers: [AiSearchService],
  exports: [AiSearchService],
})
export class AiSearchModule {}
