'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, usePathname } from 'next/navigation'

interface Conversation {
  id: string
  title: string
  updatedAt: string
}

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const router = useRouter()
  const pathname = usePathname()

  async function loadConversations() {
    const res = await fetch('/api/conversations')
    setConversations(await res.json())
  }

  useEffect(() => { loadConversations() }, [pathname])

  useEffect(() => {
    // Refresh the sidebar when chat actions update conversation state.
    const refresh = () => { loadConversations() }
    window.addEventListener('solstice:conversations-changed', refresh)
    return () => window.removeEventListener('solstice:conversations-changed', refresh)
  }, [])

  async function newChat() {
    router.push('/chat')
  }

  return (
    <div className="flex h-screen">
      {/* Sidebar */}
      <aside className="w-64 border-r border-gray-200 flex flex-col">
        <div className="px-4 py-4 border-b border-gray-200 flex items-center justify-between">
          <span className="text-sm font-medium">Solstice</span>
          <button
            onClick={newChat}
            className="text-xs border border-gray-200 rounded px-2 py-1 hover:bg-gray-50 transition-colors"
          >
            + New
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          <Link href="/files" className="block px-4 py-2 text-xs text-gray-400 hover:text-black transition-colors">
            ↑ Manage files
          </Link>
          {conversations.length === 0 && (
            <p className="text-xs text-gray-400 px-4 py-2">No conversations yet</p>
          )}
          {conversations.map(c => (
            <Link
              key={c.id}
              href={`/chat/${c.id}`}
              className={`block px-4 py-2 text-sm truncate hover:bg-gray-50 transition-colors ${pathname === `/chat/${c.id}` ? 'bg-gray-100' : ''}`}
            >
              {c.title}
            </Link>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">{children}</div>
    </div>
  )
}
