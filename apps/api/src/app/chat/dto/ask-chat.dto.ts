import { IsString, MaxLength } from 'class-validator';

export class AskChatDto {
  @IsString()
  @MaxLength(4000)
  message!: string;
}
