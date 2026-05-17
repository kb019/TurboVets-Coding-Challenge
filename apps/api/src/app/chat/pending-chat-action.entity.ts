import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('pending_chat_actions')
export class PendingChatAction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  userId!: string;

  @Column({ type: 'text' })
  action!: 'delete_task';

  @Column()
  taskId!: string;

  @Column()
  taskTitle!: string;

  @Column({ type: 'text' })
  prompt!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
