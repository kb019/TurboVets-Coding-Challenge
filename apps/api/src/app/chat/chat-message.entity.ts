import { ChatIntent, ChatMessageRole, DuplicateTaskCandidateDto, DraftTaskDto, PendingChatActionDto, ChatTaskSourceDto } from '../../../../../libs/data/src';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

@Entity('chat_messages')
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'text' })
  role!: ChatMessageRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'text', nullable: true })
  intent!: ChatIntent | null;

  @Column({ type: 'simple-json', nullable: true })
  sources!: ChatTaskSourceDto[] | null;

  @Column({ type: 'simple-json', nullable: true })
  duplicateCandidates!: DuplicateTaskCandidateDto[] | null;

  @Column({ type: 'simple-json', nullable: true })
  draftTask!: DraftTaskDto | null;

  @Column({ type: 'simple-json', nullable: true })
  pendingAction!: PendingChatActionDto | null;

  @Column({ default: false })
  refreshedTasks!: boolean;

  @CreateDateColumn()
  createdAt!: Date;
}
