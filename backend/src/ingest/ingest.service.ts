import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { ClaimCategory, AssetType, Prisma } from '@prisma/client'
import { ChromaClient, OpenAIEmbeddingFunction } from 'chromadb'
import OpenAI from 'openai'
import * as fs from 'fs'
import * as path from 'path'
import { execSync } from 'child_process'
import pdfParse = require('pdf-parse')

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name)
  private openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  private chroma = new ChromaClient({ path: process.env.CHROMA_URL })

  constructor(private prisma: PrismaService) {}

  async ingestAll(): Promise<{ ingested: string[]; skipped: string[] }> {
    const dataDir = path.resolve(__dirname, '..', '..', '..', 'data')
    const files = fs.readdirSync(dataDir).filter(f => f.endsWith('.pdf'))
    const ingested: string[] = []
    const skipped: string[] = []
    for (const file of files) {
      const wasIngested = await this.ingestFile(path.join(dataDir, file))
      wasIngested ? ingested.push(file) : skipped.push(file)
    }
    return { ingested, skipped }
  }

  private async ingestFile(filePath: string): Promise<boolean> {
    const filename = path.basename(filePath)
    const existing = await this.prisma.document.findUnique({ where: { filename } })
    if (existing) {
      this.logger.log(`Skipping ${filename} — already ingested`)
      return false
    }

    this.logger.log(`Ingesting ${filename}...`)
    const buffer = fs.readFileSync(filePath)
    const pages = await extractPages(buffer)
    this.logger.log(`${filename} — ${pages.length} pages`)

    const VALID_CATEGORIES = new Set(Object.values(ClaimCategory))

    const [rawClaims, assets] = await Promise.all([
      this.extractClaims(pages, filePath, filename),
      this.extractImages(filePath, filename),
    ])

    const claims = rawClaims
      .filter(c => c.header && c.text)
      .map(c => ({
        ...c,
        category: VALID_CATEGORIES.has(c.category?.toUpperCase() as ClaimCategory)
          ? c.category.toUpperCase() as ClaimCategory
          : ClaimCategory.GENERAL,
      }))

    const document = await this.prisma.document.create({
      data: {
        filename,
        docType: inferDocType(filename),
        claims: { create: claims.map(c => ({ ...c, subtext: c.subtext ?? Prisma.JsonNull })) },
        assets: { create: assets },
      },
      include: { claims: true },
    })

    await this.embedClaims(document.claims)
    this.logger.log(`Done: ${claims.length} claims, ${assets.length} assets from ${filename}`)
    return true
  }

  private async extractClaims(pages: string[], filePath: string, filename: string) {
    const all: Array<{ header: string; text: string; subtext: Record<string, string> | null; category: ClaimCategory }> = []

    for (let i = 0; i < pages.length; i++) {
      this.logger.log(`Extracting page ${i + 1}/${pages.length} of ${filename}`)
      const claims = pages[i].trim()
        ? await this.extractPageClaims(pages[i])
        : await this.extractPageVision(filePath, i + 1)
      all.push(...claims)
    }

    return all
  }

  private async extractPageClaims(text: string, retries = 5): Promise<Array<{ header: string; text: string; subtext: Record<string, string> | null; category: ClaimCategory }>> {
    try {
      return await this._extractPageClaims(text)
    } catch (err: any) {
      if (retries > 0 && err?.status === 429) {
        const msMatch = err.message.match(/try again in (\d+)ms/)
        const sMatch = err.message.match(/try again in ([\d.]+)s/)
        const wait = msMatch ? parseInt(msMatch[1]) + 500
          : sMatch ? Math.ceil(parseFloat(sMatch[1]) * 1000) + 500
          : 5000
        this.logger.warn(`Rate limited — retrying in ${wait}ms (${retries} retries left)`)
        await new Promise(r => setTimeout(r, wait))
        return this.extractPageClaims(text, retries - 1)
      }
      this.logger.error(`Failed to extract page claims: ${err.message}`)
      return []
    }
  }

  private async _extractPageClaims(text: string) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4o',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `Extract approved pharmaceutical claims from this page. Return JSON:
{ "claims": [{ "header": "short title", "text": "full claim", "subtext": { citation/footnote fields } or null, "category": "EFFICACY|SAFETY|DOSING|INDICATION|GENERAL" }] }
Return an empty claims array if the page has no substantive claims.`,
        },
        { role: 'user', content: text },
      ],
    })
    const result = JSON.parse(response.choices[0].message.content!)
    return (result.claims ?? []) as Array<{
      header: string
      text: string
      subtext: Record<string, string> | null
      category: ClaimCategory
    }>
  }

  private async extractPageVision(filePath: string, pageNum: number) {
    try {
      const prefix = `/tmp/solstice-${Date.now()}`
      execSync(`pdftoppm -png -f ${pageNum} -l ${pageNum} -r 150 "${filePath}" "${prefix}"`, { stdio: 'ignore' })
      const baseName = path.basename(prefix)
      const pngFile = fs.readdirSync('/tmp').find(f => f.startsWith(baseName) && f.endsWith('.png'))
      if (!pngFile) return []
      const fullPath = `/tmp/${pngFile}`
      const base64 = fs.readFileSync(fullPath).toString('base64')
      fs.unlinkSync(fullPath)

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o',
        response_format: { type: 'json_object' },
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'Extract pharmaceutical claims from this page. Return JSON: { "claims": [{ "header": "...", "text": "...", "subtext": null, "category": "EFFICACY|SAFETY|DOSING|INDICATION|GENERAL" }] }. Return empty claims array if no substantive claims.' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
          ],
        }],
      })
      return JSON.parse(response.choices[0].message.content!).claims ?? []
    } catch (err: any) {
      this.logger.warn(`Vision extraction failed for page ${pageNum}: ${err.message}`)
      return []
    }
  }

  private async extractImages(filePath: string, filename: string): Promise<Array<{ filename: string; description: string; assetType: AssetType }>> {
    const assetsDir = path.join(process.cwd(), 'static', 'assets')
    fs.mkdirSync(assetsDir, { recursive: true })

    const prefix = path.join(assetsDir, filename.replace(/\.[^.]+$/, '').replace(/[^a-z0-9]/gi, '-').toLowerCase())

    try {
      execSync(`pdfimages -png "${filePath}" "${prefix}"`, { stdio: 'ignore' })
    } catch {
      this.logger.warn(`pdfimages not available — skipping image extraction for ${filename}`)
      return []
    }

    const baseName = path.basename(prefix)
    const imageFiles = fs.readdirSync(assetsDir).filter(f => f.startsWith(baseName) && f.endsWith('.png'))

    return Promise.all(
      imageFiles.map(async f => ({
        filename: `/assets/${f}`,
        description: await this.describeImage(path.join(assetsDir, f)),
        assetType: AssetType.IMAGE,
      }))
    )
  }

  private async describeImage(imagePath: string): Promise<string> {
    try {
      const base64 = fs.readFileSync(imagePath).toString('base64')
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o',
        max_tokens: 120,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this pharmaceutical marketing image in one sentence. What data, chart, or visual content does it show?' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
          ],
        }],
      })
      return response.choices[0].message.content ?? path.basename(imagePath)
    } catch {
      return path.basename(imagePath)
    }
  }

  private async embedClaims(claims: Array<{ id: string; header: string; text: string; documentId: string }>) {
    if (claims.length === 0) return

    const embedFn = new OpenAIEmbeddingFunction({
      openai_api_key: process.env.OPENAI_API_KEY!,
      openai_model: 'text-embedding-3-large',
    })
    const collection = await this.chroma.getOrCreateCollection({ name: 'claims', embeddingFunction: embedFn })

    await collection.add({
      ids: claims.map(c => c.id),
      documents: claims.map(c => `${c.header}: ${c.text}`),
      metadatas: claims.map(c => ({ documentId: c.documentId })),
    })

    await Promise.all(
      claims.map(c => this.prisma.claim.update({ where: { id: c.id }, data: { chromaId: c.id } }))
    )
  }
}

async function extractPages(buffer: Buffer): Promise<string[]> {
  const pages: string[] = []
  await pdfParse(buffer, {
    pagerender: (pageData: any) => pageData.getTextContent().then((content: any) => {
      const text = content.items.map((item: any) => item.str).join(' ')
      pages.push(text)
      return text
    }),
  })
  return pages
}

function inferDocType(filename: string): string {
  const lower = filename.toLowerCase()
  if (lower.includes('visual') || lower.includes('aid')) return 'approved_content'
  if (lower.includes('style')) return 'style_guide'
  return 'clinical_literature'
}
