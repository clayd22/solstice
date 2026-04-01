import { Module } from '@nestjs/common'
import { ServeStaticModule } from '@nestjs/serve-static'
import { join } from 'path'
import { PrismaService } from './prisma.service'
import { IngestService } from './ingest/ingest.service'
import { IngestController } from './ingest/ingest.controller'
import { ChatService } from './chat/chat.service'
import { ChatController } from './chat/chat.controller'
import { ConversationService } from './conversation/conversation.service'
import { ConversationController } from './conversation/conversation.controller'
import { FilesController } from './files/files.controller'

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'static', 'assets'),
      serveRoot: '/assets',
    }),
  ],
  controllers: [IngestController, ChatController, ConversationController, FilesController],
  providers: [PrismaService, IngestService, ChatService, ConversationService],
})
export class AppModule {}
