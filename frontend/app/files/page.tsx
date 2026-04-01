'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

interface PdfFile { name: string; ingested: boolean }
interface AssetFile { name: string; url: string }

export default function FilesPage() {
  const [pdfs, setPdfs] = useState<PdfFile[]>([])
  const [assets, setAssets] = useState<AssetFile[]>([])
  const [ingesting, setIngesting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [resetting, setResetting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function load() {
    const res = await fetch('/api/files')
    const data = await res.json()
    setPdfs(data.pdfs)
    setAssets(data.assets)
  }

  useEffect(() => { load() }, [])

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    await fetch('/api/files/upload', { method: 'POST', body: form })
    await load()
    setUploading(false)
  }

  async function ingest() {
    setIngesting(true)
    await fetch('/api/ingest', { method: 'POST' })
    await load()
    setIngesting(false)
  }

  async function reset() {
    if (!confirm('Reset all ingested data? This cannot be undone.')) return
    setResetting(true)
    await fetch('/api/files/reset', { method: 'DELETE' })
    await load()
    setResetting(false)
  }

  return (
    <div className="min-h-screen px-8 py-8 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <Link href="/chat" className="text-xs text-gray-400 hover:text-black">← Back to chat</Link>
          <h1 className="text-lg font-medium mt-1">Files</h1>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="text-sm border border-gray-200 rounded px-3 py-1.5 hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            {uploading ? 'Uploading...' : 'Upload PDF'}
          </button>
          <button
            onClick={ingest}
            disabled={ingesting}
            className="text-sm bg-black text-white rounded px-3 py-1.5 hover:bg-gray-800 disabled:opacity-40 transition-colors"
          >
            {ingesting ? 'Ingesting...' : 'Run Ingestion'}
          </button>
          <button
            onClick={reset}
            disabled={resetting}
            className="text-sm border border-red-200 text-red-600 rounded px-3 py-1.5 hover:bg-red-50 disabled:opacity-40 transition-colors"
          >
            {resetting ? 'Resetting...' : 'Reset'}
          </button>
          <input ref={fileRef} type="file" accept=".pdf" className="hidden" onChange={upload} />
        </div>
      </div>

      {/* Documents */}
      <section className="mb-8">
        <p className="text-xs font-medium uppercase tracking-widest text-gray-400 mb-3">Documents</p>
        {pdfs.length === 0 && <p className="text-sm text-gray-400">No PDFs in data/</p>}
        <div className="space-y-2">
          {pdfs.map(f => (
            <div key={f.name} className="flex items-center justify-between border border-gray-200 rounded px-4 py-2">
              <span className="text-sm truncate">{f.name}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${f.ingested ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
                {f.ingested ? 'Ingested' : 'Pending'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Assets */}
      <section>
        <p className="text-xs font-medium uppercase tracking-widest text-gray-400 mb-3">Assets ({assets.length})</p>
        {assets.length === 0 && <p className="text-sm text-gray-400">No extracted images yet</p>}
        <div className="grid grid-cols-4 gap-3">
          {assets.map(a => (
            <div key={a.name} className="border border-gray-200 rounded overflow-hidden">
              <img src={`http://localhost:3001${a.url}`} alt={a.name} className="w-full h-20 object-cover" />
              <p className="text-xs text-gray-400 px-2 py-1 truncate">{a.name}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
