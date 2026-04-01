import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { ChatService } from '../chat/chat.service'

@Injectable()
export class ConversationService {
  constructor(private prisma: PrismaService, private chat: ChatService) {}

  list() {
    return this.prisma.conversation.findMany({
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, updatedAt: true },
    })
  }

  get(id: string) {
    return this.prisma.conversation.findUnique({
      where: { id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
  }

  async create(firstMessage: string) {
    const conversation = await this.prisma.conversation.create({
      data: { title: firstMessage.slice(0, 80) },
    })
    const response = await this.chat.send([{ role: 'user', content: firstMessage }], 'email')
    await this.prisma.message.createMany({
      data: [
        { role: 'USER', content: firstMessage, conversationId: conversation.id },
        { role: 'ASSISTANT', content: response.content, conversationId: conversation.id },
      ],
    })
    return { id: conversation.id, response }
  }

  async send(id: string, content: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
    if (!conversation) throw new NotFoundException()

    const history = conversation.messages.map(m => ({
      role: m.role.toLowerCase() as 'user' | 'assistant',
      content: m.content,
    }))

    const response = await this.chat.send([...history, { role: 'user', content }], 'email')

    await this.prisma.message.createMany({
      data: [
        { role: 'USER', content, conversationId: id },
        { role: 'ASSISTANT', content: response.content, conversationId: id },
      ],
    })
    await this.prisma.conversation.update({ where: { id }, data: { updatedAt: new Date() } })

    return response
  }

  async factCheck(id: string, html?: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
    if (!conversation) throw new NotFoundException()

    // Default to the latest generated draft in this thread.
    const draft = html ?? [...conversation.messages]
      .reverse()
      .find(m => m.role === 'ASSISTANT' && isHtml(m.content))
      ?.content

    if (!draft) {
      return { role: 'assistant', content: 'Overall: REVIEW\n\nIssues:\n- No HTML draft found in this conversation.' }
    }

    return this.chat.factCheck(draft)
  }
}

function isHtml(content: string) {
  return /<html|<!DOCTYPE/i.test(content)
}
