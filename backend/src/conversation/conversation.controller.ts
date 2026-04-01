import { Controller, Get, Post, Param, Body } from '@nestjs/common'
import { ConversationService } from './conversation.service'

@Controller('conversations')
export class ConversationController {
  constructor(private conversations: ConversationService) {}

  @Get()
  list() {
    return this.conversations.list()
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.conversations.get(id)
  }

  @Post()
  create(@Body('message') message: string) {
    return this.conversations.create(message)
  }

  @Post(':id/chat')
  send(@Param('id') id: string, @Body('message') message: string) {
    return this.conversations.send(id, message)
  }

  @Post(':id/fact-check')
  factCheck(@Param('id') id: string, @Body('html') html?: string) {
    return this.conversations.factCheck(id, html)
  }
}
