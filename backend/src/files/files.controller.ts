import { Controller, Get, Post, Delete, UseInterceptors, UploadedFile } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { diskStorage } from 'multer'
import { PrismaService } from '../prisma.service'
import { ChromaClient } from 'chromadb'
import * as fs from 'fs'
import * as path from 'path'

@Controller('files')
export class FilesController {
  private chroma = new ChromaClient({ path: process.env.CHROMA_URL })
  constructor(private prisma: PrismaService) {}

  @Get()
  async list() {
    const dataDir = path.join(process.cwd(), '..', 'data')
    const assetsDir = path.join(process.cwd(), 'static', 'assets')

    const pdfs = fs.existsSync(dataDir)
      ? fs.readdirSync(dataDir).filter(f => f.endsWith('.pdf'))
      : []

    const ingestedDocs = await this.prisma.document.findMany({ select: { filename: true } })
    const ingestedSet = new Set(ingestedDocs.map(d => d.filename))

    const assets = fs.existsSync(assetsDir)
      ? fs.readdirSync(assetsDir).filter(f => f.endsWith('.png'))
      : []

    return {
      pdfs: pdfs.map(name => ({ name, ingested: ingestedSet.has(name) })),
      assets: assets.map(name => ({ name, url: `/assets/${name}` })),
    }
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: path.join(process.cwd(), '..', 'data'),
      filename: (_, file, cb) => cb(null, file.originalname),
    }),
  }))
  upload(@UploadedFile() file: Express.Multer.File) {
    return { name: file.originalname, size: file.size }
  }

  @Delete('reset')
  async reset() {
    // Delete children first, then documents
    await this.prisma.claim.deleteMany()
    await this.prisma.visualAsset.deleteMany()
    await this.prisma.document.deleteMany()

    // Wipe ChromaDB collection
    try {
      await this.chroma.deleteCollection({ name: 'claims' })
    } catch { /* collection may not exist */ }

    // Wipe extracted image files
    const assetsDir = path.join(process.cwd(), 'static', 'assets')
    if (fs.existsSync(assetsDir)) {
      fs.readdirSync(assetsDir).forEach(f => fs.unlinkSync(path.join(assetsDir, f)))
    }

    return { ok: true }
  }
}
