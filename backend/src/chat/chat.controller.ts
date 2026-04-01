import { Controller, Post, Body } from '@nestjs/common'
import { ChatService } from './chat.service'

@Controller('chat')
export class ChatController {
  constructor(private chat: ChatService) {}

  @Post()
  send(@Body('messages') messages: { role: 'user' | 'assistant'; content: string }[], @Body('contentType') contentType: 'email') {
    return this.chat.send(messages ?? [], contentType ?? 'email')
  }

  @Post('fact-check')
  factCheck(@Body('html') html: string) {
    return this.chat.factCheck(html ?? '')
  }
}
