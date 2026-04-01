import { Controller, Post } from '@nestjs/common'
import { IngestService } from './ingest.service'

@Controller('ingest')
export class IngestController {
  constructor(private ingest: IngestService) {}

  @Post()
  run() {
    return this.ingest.ingestAll()
  }
}
