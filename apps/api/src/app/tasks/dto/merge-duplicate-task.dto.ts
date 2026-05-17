import { IsOptional, IsString, MaxLength } from 'class-validator';

export class MergeDuplicateTaskDto {
  @IsString()
  targetTaskId!: string;

  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsString()
  @MaxLength(60)
  category!: string;
}
