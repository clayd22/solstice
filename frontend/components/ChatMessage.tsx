'use client'

import { useState } from 'react'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

function isHTML(content: string) {
  return /<html|<!DOCTYPE/i.test(content)
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text)
}

export default function ChatMessage({ message, conversationId }: { message: Message; conversationId?: string }) {
  const html = isHTML(message.content)
  // Keep the check result attached to this draft revision.
  const [checking, setChecking] = useState(false)
  const [factCheck, setFactCheck] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Ask the backend to verify the rendered claims.
  async function runFactCheck() {
    if (checking || !conversationId) return
    setChecking(true)
    setError(null)

    try {
      const res = await fetch(`/api/conversations/${conversationId}/fact-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html: message.content }),
      })
      if (!res.ok) throw new Error('Fact check failed')
      const data = await res.json()
      setFactCheck(data.content ?? 'No issues found.')
    } catch {
      setError('Fact check failed.')
    } finally {
      setChecking(false)
    }
  }

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[70%] bg-gray-100 rounded-lg px-4 py-2 text-sm">
          {message.content}
        </div>
      </div>
    )
  }

  if (html) {
    return (
      <div className="w-full space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-400">Email draft</span>
          <div className="flex items-center gap-2">
            <button
              onClick={runFactCheck}
              disabled={checking || !conversationId}
              className="text-xs border border-gray-200 rounded px-3 py-1 hover:bg-gray-50 disabled:opacity-40 transition-colors"
            >
              {checking ? 'Checking...' : 'Fact check'}
            </button>
            <button
              onClick={() => copyToClipboard(message.content)}
              className="text-xs border border-gray-200 rounded px-3 py-1 hover:bg-gray-50 transition-colors"
            >
              Copy HTML
            </button>
          </div>
        </div>
        <iframe
          srcDoc={message.content}
          className="w-full h-[600px] border border-gray-200 rounded"
          sandbox="allow-same-origin"
        />
        {(factCheck || error) && (
          <div className="border border-gray-200 rounded-lg px-4 py-3 text-sm bg-gray-50">
            <p className="text-xs uppercase tracking-widest text-gray-400 mb-2">Fact check</p>
            <p className="whitespace-pre-wrap">{error ?? factCheck}</p>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex justify-start">
      <div className="max-w-[80%] border border-gray-200 rounded-lg px-4 py-3 text-sm">
        <p className="whitespace-pre-wrap">{message.content}</p>
      </div>
    </div>
  )
}
