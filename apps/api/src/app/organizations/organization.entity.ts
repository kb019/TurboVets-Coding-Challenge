import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Task } from '../tasks/task.entity';
import { User } from '../users/user.entity';

@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column({ type: 'text', nullable: true })
  parentOrganizationId!: string | null;

  @ManyToOne(() => Organization, (organization) => organization.children, {
    nullable: true,
  })
  @JoinColumn({ name: 'parentOrganizationId' })
  parentOrganization!: Organization | null;

  @OneToMany(() => Organization, (organization) => organization.parentOrganization)
  children!: Organization[];

  @OneToMany(() => User, (user) => user.organization)
  users!: User[];

  @OneToMany(() => Task, (task) => task.organization)
  tasks!: Task[];
}
