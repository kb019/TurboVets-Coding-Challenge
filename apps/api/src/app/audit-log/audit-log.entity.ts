import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

@Entity('audit_logs')
export class AuditLogEntry {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  actorId!: string;

  @Column()
  organizationId!: string;

  @ManyToOne(() => User, (user) => user.auditEntries)
  @JoinColumn({ name: 'actorId' })
  actor!: User;

  @Column()
  action!: string;

  @Column()
  resourceType!: string;

  @Column()
  resourceId!: string;

  @Column()
  message!: string;

  @Column({ type: 'text', nullable: true })
  resourceSummary!: string | null;

  @Column({ type: 'text', nullable: true })
  resourceDescription!: string | null;

  @Column({ type: 'text', nullable: true })
  resourceCategory!: string | null;

  @Column({ type: 'text', nullable: true })
  resourceStatus!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
