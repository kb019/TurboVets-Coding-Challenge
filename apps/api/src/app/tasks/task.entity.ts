import { TaskStatus } from '../../../../../libs/data/src';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '../organizations/organization.entity';
import { User } from '../users/user.entity';

@Entity('tasks')
export class Task {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column()
  category!: string;

  @Column({ type: 'text', default: TaskStatus.Todo })
  status!: TaskStatus;

  @Column({ default: 0 })
  sortOrder!: number;

  @Column()
  organizationId!: string;

  @ManyToOne(() => Organization, (organization) => organization.tasks)
  @JoinColumn({ name: 'organizationId' })
  organization!: Organization;

  @Column()
  ownerId!: string;

  @ManyToOne(() => User, (user) => user.ownedTasks)
  @JoinColumn({ name: 'ownerId' })
  owner!: User;

  @Column({ type: 'text', nullable: true })
  assigneeId!: string | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'assigneeId' })
  assignee!: User | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
