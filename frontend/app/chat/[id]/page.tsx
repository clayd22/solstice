'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams } from 'next/navigation'
import ChatMessage from '@/components/ChatMessage'

interface Message {
  role: 'USER' | 'ASSISTANT'
  content: string
}

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch(`/api/conversations/${id}`)
      .then(r => r.json())
      .then(data => setMessages(data.messages ?? []))
  }, [id])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  async function send() {
    const content = input.trim()
    if (!content || loading) return

    setMessages(prev => [...prev, { role: 'USER', content }])
    setInput('')
    setLoading(true)

    try {
      const res = await fetch(`/api/conversations/${id}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content }),
      })
      if (!res.ok) throw new Error('Chat failed')
      const data = await res.json()
      setMessages(prev => [...prev, { role: 'ASSISTANT', content: data.content }])
      // Keep the sidebar ordering in sync after a reply is stored.
      window.dispatchEvent(new Event('solstice:conversations-changed'))
    } catch {
      // Show failures as plain text instead of accidental HTML.
      setMessages(prev => [...prev, { role: 'ASSISTANT', content: 'Request failed. Check the backend and try again.' }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
        {messages.map((m, i) => (
          <ChatMessage
            key={i}
            conversationId={id}
            message={{ role: m.role === 'USER' ? 'user' : 'assistant', content: m.content }}
          />
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="border border-gray-200 rounded-lg px-4 py-3 text-sm text-gray-400">Thinking...</div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-gray-200 px-6 py-4">
        <div className="flex gap-3 max-w-3xl mx-auto">
          <input
            className="flex-1 border border-gray-200 rounded px-4 py-2 text-sm outline-none focus:border-black transition-colors"
            placeholder="Follow up..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && send()}
            disabled={loading}
          />
          <button
            onClick={send}
            disabled={loading || !input.trim()}
            className="px-4 py-2 bg-black text-white text-sm rounded disabled:opacity-30 hover:bg-gray-800 transition-colors"
          >
            Send
          </button>
        </div>
      </div>
    </>
  )
}
