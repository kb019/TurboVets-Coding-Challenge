import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('task_embeddings')
export class TaskEmbedding {
  @PrimaryColumn()
  taskId!: string;

  @Column()
  organizationId!: string;

  @Column()
  ownerId!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'simple-json', nullable: true })
  embedding!: number[] | null;

  @Column({ type: 'simple-json', nullable: true })
  tokenWeights!: Record<string, number> | null;

  @UpdateDateColumn()
  updatedAt!: Date;
}
