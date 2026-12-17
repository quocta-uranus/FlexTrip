import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { DISPUTE_QUEUE, DisputeJob, DisputeSlaService } from './dispute-sla.service';

@Processor(DISPUTE_QUEUE)
export class DisputeProcessor extends WorkerHost {
  private readonly logger = new Logger(DisputeProcessor.name);

  constructor(private readonly sla: DisputeSlaService) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name === DisputeJob.SLA_SCAN) return this.sla.scan();
    this.logger.warn(`Unknown dispute job: ${job.name}`);
  }
}
