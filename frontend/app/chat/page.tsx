'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function NewChatPage() {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function start() {
    const content = input.trim()
    if (!content || loading) return
    setLoading(true)
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: content }),
    })
    const data = await res.json()
    // Let the sidebar reflect the new conversation immediately.
    window.dispatchEvent(new Event('solstice:conversations-changed'))
    router.push(`/chat/${data.id}`)
  }

  return (
    <div className="flex flex-col h-full items-center justify-center px-6 gap-6">
      <div className="text-center">
        <h2 className="text-xl font-medium">New Email Campaign</h2>
        <p className="text-sm text-gray-400 mt-1">Describe the email you need</p>
      </div>
      <div className="flex gap-3 w-full max-w-xl">
        <input
          className="flex-1 border border-gray-200 rounded px-4 py-2 text-sm outline-none focus:border-black transition-colors"
          placeholder="e.g. Email about FRUZAQLA efficacy for oncologists..."
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && start()}
          disabled={loading}
          autoFocus
        />
        <button
          onClick={start}
          disabled={loading || !input.trim()}
          className="px-4 py-2 bg-black text-white text-sm rounded disabled:opacity-30 hover:bg-gray-800 transition-colors"
        >
          {loading ? '...' : 'Start'}
        </button>
      </div>
    </div>
  )
}
