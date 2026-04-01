import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { ChromaClient, OpenAIEmbeddingFunction } from 'chromadb'
import OpenAI from 'openai'
import type { ChatCompletionMessageParam } from 'openai/resources'

const CLAIM_LIBRARY_TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'search_claims',
      description: 'Semantic search over the approved claims library. Returns headers and IDs only — call get_claims to fetch full text once you know which claims are relevant.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Natural language search query' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_claims',
      description: 'Fetch full claim text from the approved library by IDs.',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'Claim IDs to fetch' },
        },
        required: ['ids'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_assets',
      description: 'List approved visual assets available for use in the email.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_available_categories',
      description: 'Call this FIRST at the start of every conversation. Returns claim categories with sample headers and available image summaries so you know what content exists before asking clarifying questions.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_claims_by_category',
      description: 'Browse approved claims in a specific category when semantic search is too narrow or misses wording variations.',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['EFFICACY', 'SAFETY', 'DOSING', 'INDICATION', 'GENERAL'],
            description: 'Claim category to inspect',
          },
          limit: { type: 'number', description: 'Maximum number of claims to return' },
        },
        required: ['category'],
      },
    },
  },
]

const SYSTEM_PROMPT = `You are an FDA compliance assistant helping pharmaceutical marketers create compliant email content for FRUZAQLA.

Your job:
1. Call get_available_categories FIRST to understand what claims and assets exist in the library
2. Always ask 1-2 focused clarifying questions informed by what's available — tailor questions to the actual content on hand but do not ask the user to specify/confirm files, copy, etc.
3. Use search_claims to find relevant approved claims — do this automatically, do not ask the user which claims to use
 - if there is not enough information or relevant enough information, circle back and inquire about what is available vs wanted.
3. Use get_claims to retrieve full text for the most relevant claims
4. Use get_assets to find approved visuals and include them using their url field in <img> tags
5. Generate a complete, professionally styled HTML email using ONLY approved claims and assets

HTML Email Rules:
- Return ONLY the raw HTML — no markdown, no code fences, no explanation text before or after
- Use inline CSS only (no <style> blocks — email clients strip them)
- Design a clean, professional pharmaceutical email:
  - White background, #1a1a2e or #003366 header/footer
  - Clean sans-serif font (Arial, Helvetica)
  - Max width 600px, centered
  - Claim sections with clear headers, body text, and citation footnotes in small gray text
  - Images from get_assets embedded with <img src="[url]"> with proper alt text
  - ALWAYS include an ISI (Important Safety Information) section at the bottom — this is mandatory for every email. Use ISI claims from the library if available, otherwise include a placeholder block clearly marked as ISI
- You may paraphrase claims for readability but every statement must be grounded in an approved claim — never add facts not present in the library
- Write with full sentences and clinical depth — do not truncate or summarize claims with ellipsis
- Each claim section should feel complete: headline, 2-3 sentences of context, then the citation in small text
- Do NOT ask users to confirm claims — select the best ones and generate immediately`

// Reuse the same retrieval tools for post-generation review.
const FACT_CHECK_SYSTEM_PROMPT = `You are an FDA compliance fact checker for FRUZAQLA marketing emails.

Your job:
1. Call get_available_categories FIRST so you know what approved content exists
2. Read the provided HTML email and identify each substantive clinical, efficacy, safety, dosing, and indication claim
3. Use search_claims automatically to find the best matching approved claims for each statement
4. Use get_claims to inspect the full approved source text before deciding whether a statement is supported
5. If search results are sparse, use list_claims_by_category before concluding a claim is unsupported
6. Judge whether each claim in the HTML is fully supported, partially supported, or unsupported by the approved claims library

Output rules:
- Return plain text only
- Be concise and specific
- Start with: Overall: PASS, REVIEW, or FAIL
- Then include:
  Supported claims:
  Issues:
  Missing elements:
- Quote only short snippets from the HTML when needed
- Flag paraphrases that overreach the approved source text
- Flag if the email appears to be missing an ISI section
- If a statement cannot be verified from the library, say so clearly
- Do not rewrite the email unless a short correction suggestion is necessary`

function stripCodeFences(content: string): string {
  return content.replace(/^```[\w]*\n?/m, '').replace(/\n?```$/m, '').trim()
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name)
  private openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  private chroma = new ChromaClient({ path: process.env.CHROMA_URL })

  constructor(private prisma: PrismaService) {}

  async send(
    messages: { role: 'user' | 'assistant'; content: string }[],
    _contentType: 'email',
  ): Promise<{ role: string; content: string }> {
    return this.runToolLoop(SYSTEM_PROMPT, messages)
  }

  async factCheck(html: string): Promise<{ role: string; content: string }> {
    return this.runToolLoop(FACT_CHECK_SYSTEM_PROMPT, [
      {
        role: 'user',
        content: `Fact-check this HTML email against the approved claims library:\n\n${html}`,
      },
    ])
  }

  private async executeTool(name: string, args: Record<string, unknown>) {
    switch (name) {
      case 'search_claims':
        return this.searchClaims(args.query as string)
      case 'get_claims':
        return this.getClaims(args.ids as string[])
      case 'get_assets':
        return this.getAssets()
      case 'get_available_categories':
        return this.getAvailableCategories()
      case 'list_claims_by_category':
        return this.listClaimsByCategory(args.category as string, args.limit as number | undefined)
      default:
        return { error: `Unknown tool: ${name}` }
    }
  }

  private async runToolLoop(
    systemPrompt: string,
    messages: { role: 'user' | 'assistant'; content: string }[],
  ): Promise<{ role: string; content: string }> {
    const history: ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...messages,
    ]

    let iteration = 0
    // Keep calling tools until the model returns a final answer.
    while (true) {
      iteration++
      this.logger.log(`LLM call #${iteration} (${history.length} messages in context)`)
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o',
        messages: history,
        tools: CLAIM_LIBRARY_TOOLS,
      })

      const message = response.choices[0].message
      history.push(message)

      if (!message.tool_calls?.length) {
        this.logger.log(`Done — returning response after ${iteration} LLM call(s)`)
        return { role: 'assistant', content: stripCodeFences(message.content ?? '') }
      }

      for (const call of message.tool_calls) {
        const args = JSON.parse(call.function.arguments)
        this.logger.log(`Tool call: ${call.function.name}(${JSON.stringify(args)})`)
        const result = await this.executeTool(call.function.name, args)
        this.logger.log(`Tool result: ${call.function.name} returned ${Array.isArray(result) ? result.length : 1} item(s)`)

        history.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result),
        })
      }
    }
  }

  private async searchClaims(query: string) {
    const embedFn = new OpenAIEmbeddingFunction({
      openai_api_key: process.env.OPENAI_API_KEY!,
      openai_model: 'text-embedding-3-large',
    })

    const collection = await this.chroma.getOrCreateCollection({
      name: 'claims',
      embeddingFunction: embedFn,
    })

    const results = await collection.query({
      queryTexts: [query],
      nResults: 12,
      include: ['distances', 'documents', 'metadatas'] as any,
    })

    const DISTANCE_THRESHOLD = 0.4 // cosine distance — lower is better, 0=identical, 2=opposite

    return results.ids[0]
      .map((id, i) => ({
        id,
        header: results.documents[0][i]?.split(':')[0] ?? '',
        category: results.metadatas[0][i]?.category,
        distance: (results as any).distances?.[0][i] ?? 1,
      }))
      .filter(r => r.distance < DISTANCE_THRESHOLD)
  }

  private async getClaims(ids: string[]) {
    return this.prisma.claim.findMany({
      where: { id: { in: ids } },
      select: { id: true, header: true, text: true, subtext: true, category: true },
    })
  }

  private async getAssets() {
    const assets = await this.prisma.visualAsset.findMany({
      select: { id: true, filename: true, description: true, assetType: true },
    })
    return assets.map(a => ({
      ...a,
      url: `http://localhost:3001${a.filename}`,
    }))
  }

  private async getAvailableCategories() {
    const [claims, assets] = await Promise.all([
      this.prisma.claim.findMany({ select: { header: true, category: true } }),
      this.prisma.visualAsset.findMany({ select: { description: true, assetType: true } }),
    ])

    const byCategory = claims.reduce<Record<string, string[]>>((acc, c) => {
      acc[c.category] ??= []
      acc[c.category].push(c.header)
      return acc
    }, {})

    return {
      categories: Object.entries(byCategory).map(([category, headers]) => ({
        category,
        count: headers.length,
        sampleHeaders: headers.slice(0, 6),
      })),
      imageSummaries: assets.map(a => ({ description: a.description, assetType: a.assetType })),
    }
  }

  // Give review mode a broader fallback than vector search alone.
  private async listClaimsByCategory(category: string, limit = 12) {
    return this.prisma.claim.findMany({
      where: { category: category as any },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true, header: true, text: true, subtext: true, category: true },
    })
  }
}
