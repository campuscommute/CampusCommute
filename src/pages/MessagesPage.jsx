import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, MessageCircle, Send, AlertCircle, Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  getConversation,
  getConversations,
  getConversationCount,
  markAsRead,
  markAllRead,
  sendMessage,
  subscribeToConversation,
} from '../services/messagesService';
import { getProfile } from '../services/usersService';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import Avatar from '../components/ui/Avatar';
import { useToast } from '../components/ui/Toast';

const MAX_MESSAGES = 100;

// ─── Conversation list item ───────────────────────────────────────────────────
function ConvoItem({ convo, active, onClick }) {
  const { other, lastMessage } = convo;
  const isUnread = !lastMessage.read && lastMessage.receiver_id === convo.myId;
  const time = lastMessage.created_at
    ? new Date(lastMessage.created_at).toLocaleTimeString('en-IN', {
        hour: '2-digit', minute: '2-digit',
      })
    : '';

  return (
    <motion.button
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      className={`w-full flex items-center gap-3 px-4 py-3.5 transition-colors text-left
        ${active ? 'bg-brand-50' : 'hover:bg-surface-50'}`}
    >
      <Avatar name={other?.name} src={other?.avatar_url} size="md" verified={other?.is_verified} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className={`text-sm truncate ${
            isUnread ? 'font-bold text-surface-900' : 'font-semibold text-surface-800'
          }`}>
            {other?.name ?? 'User'}
          </p>
          <span className="text-[11px] text-surface-400 flex-shrink-0">{time}</span>
        </div>
        <p className={`text-xs truncate mt-0.5 ${
          isUnread ? 'text-surface-700 font-medium' : 'text-surface-400'
        }`}>
          {lastMessage.content}
        </p>
      </div>
      {isUnread && <div className="w-2 h-2 rounded-full bg-brand-500 flex-shrink-0" />}
    </motion.button>
  );
}

// ─── Chat bubble ─────────────────────────────────────────────────────────────
function ChatBubble({ message, isMine }) {
  const time = message.created_at
    ? new Date(message.created_at).toLocaleTimeString('en-IN', {
        hour: '2-digit', minute: '2-digit',
      })
    : '';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={`flex ${isMine ? 'justify-end' : 'justify-start'} mb-2`}
    >
      <div className={`max-w-[75%] flex flex-col gap-1 ${isMine ? 'items-end' : 'items-start'}`}>
        <div className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
          isMine
            ? 'bg-brand-600 text-white rounded-br-md'
            : 'bg-white text-surface-900 border border-surface-100 rounded-bl-md'
        }`}>
          {message.content}
        </div>
        <div className={`flex items-center gap-1 px-1 ${isMine ? 'flex-row-reverse' : ''}`}>
          <span className="text-[10px] text-surface-400">{time}</span>
          {/* Read receipt — only on my sent messages */}
          {isMine && (
            <span className={`text-[10px] font-bold ${message.read ? 'text-brand-500' : 'text-surface-300'}`}>
              {message.read ? '✓✓' : '✓'}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ─── Chat window ─────────────────────────────────────────────────────────────
function ChatWindow({ myId, otherId, otherProfile, onBack }) {
  const toast = useToast();
  const [messages, setMessages] = useState([]);
  const [text,     setText]     = useState('');
  const [sending,  setSending]  = useState(false);
  const [loading,  setLoading]  = useState(true);
  const [msgCount, setMsgCount] = useState(0);
  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  // Load messages + count
  useEffect(() => {
    if (!myId || !otherId) return;
    setLoading(true);
    setMessages([]);

    Promise.all([
      getConversation(myId, otherId),
      getConversationCount(myId, otherId),
    ])
      .then(([msgs, count]) => {
        setMessages(msgs);
        setMsgCount(count);
      })
      .catch(() => toast('Could not load messages', 'error'))
      .finally(() => setLoading(false));

    markAsRead(myId, otherId).catch(() => {});
  }, [myId, otherId]);

  // Realtime subscription
  useEffect(() => {
    if (!myId || !otherId) return;
    const channel = subscribeToConversation(myId, otherId, (newMsg) => {
      setMessages(prev => {
        const updated = [...prev, newMsg];
        return updated.length > MAX_MESSAGES
          ? updated.slice(updated.length - MAX_MESSAGES)
          : updated;
      });
      setMsgCount(c => c + 1);
      markAsRead(myId, otherId).catch(() => {});
    });

    // Also subscribe to UPDATE events so read receipts update live
    const readChannel = supabase
      .channel(`read_receipts:${myId}:${otherId}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `sender_id=eq.${myId}`,
      }, (payload) => {
        // Other person marked our message as read
        if (payload.new?.read === true) {
          setMessages(prev =>
            prev.map(m => m.id === payload.new.id ? { ...m, read: true } : m)
          );
        }
      })
      .subscribe();

    return () => {
      channel.unsubscribe();
      readChannel.unsubscribe();
    };
  }, [myId, otherId]);

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setText('');
    try {
      const msg = await sendMessage({
        senderId:   myId,
        receiverId: otherId,
        content:    trimmed,
      });
      setMessages(prev => {
        const updated = [...prev, msg];
        return updated.length > MAX_MESSAGES
          ? updated.slice(updated.length - MAX_MESSAGES)
          : updated;
      });
      setMsgCount(c => c + 1);
    } catch (err) {
      toast(err.message || 'Failed to send', 'error');
      setText(trimmed);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const remaining = MAX_MESSAGES - msgCount;
  const nearCap   = remaining <= 20 && remaining >= 0;
  const atCap     = remaining <= 0;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-surface-100 bg-white flex-shrink-0">
        <button
          onClick={onBack}
          className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-100 transition-colors text-surface-600"
        >
          <ArrowLeft size={20} />
        </button>
        <Avatar
          name={otherProfile?.name}
          src={otherProfile?.avatar_url}
          size="md"
          verified={otherProfile?.is_verified}
        />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-surface-900 text-sm">{otherProfile?.name ?? 'Loading…'}</p>
          <p className="text-xs text-surface-400">{otherProfile?.college ?? ''}</p>
        </div>
        {/* Message count badge */}
        <div className={`text-xs font-semibold px-2.5 py-1 rounded-full flex-shrink-0 ${
          atCap   ? 'bg-red-50 text-red-600'     :
          nearCap ? 'bg-amber-50 text-amber-700' :
                    'bg-surface-100 text-surface-500'
        }`}>
          {msgCount}/{MAX_MESSAGES}
        </div>
      </div>

      {/* Cap warning */}
      <AnimatePresence>
        {nearCap && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium flex-shrink-0 overflow-hidden ${
              atCap
                ? 'bg-red-50 text-red-600 border-b border-red-100'
                : 'bg-amber-50 text-amber-700 border-b border-amber-100'
            }`}
          >
            {atCap
              ? <AlertCircle size={13} className="flex-shrink-0" />
              : <Info size={13} className="flex-shrink-0" />
            }
            {atCap
              ? 'Limit reached (100). Oldest messages removed when new ones are sent.'
              : `${remaining} messages remaining before oldest are removed.`
            }
          </motion.div>
        )}
      </AnimatePresence>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 bg-surface-50">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-6 h-6 border-2 border-brand-300 border-t-brand-600 rounded-full animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center">
              <MessageCircle size={24} className="text-brand-400" />
            </div>
            <p className="font-semibold text-surface-700">No messages yet</p>
            <p className="text-sm text-surface-400">Say hi to get the conversation started!</p>
          </div>
        ) : (
          <>
            {messages.map(msg => (
              <ChatBubble
                key={msg.id}
                message={msg}
                isMine={msg.sender_id === myId}
              />
            ))}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {/* Input */}
      <div className="px-4 py-3 bg-white border-t border-surface-100 flex-shrink-0">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message…"
            rows={1}
            maxLength={1000}
            className="flex-1 px-4 py-3 rounded-2xl bg-surface-50 border border-surface-100
                       text-surface-900 text-sm font-medium placeholder:text-surface-300
                       resize-none focus:outline-none focus:ring-2 focus:ring-brand-200
                       focus:border-brand-300 transition-all max-h-32 overflow-y-auto"
            style={{ fieldSizing: 'content' }}
          />
          <motion.button
            onClick={handleSend}
            disabled={!text.trim() || sending}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="w-11 h-11 rounded-2xl bg-brand-600 flex items-center justify-center
                       text-white disabled:opacity-40 disabled:cursor-not-allowed
                       flex-shrink-0 hover:bg-brand-700 transition-colors"
          >
            {sending
              ? <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
              : <Send size={18} />
            }
          </motion.button>
        </div>
        <p className="text-[11px] text-surface-400 mt-1.5 pl-1">
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function MessagesPage() {
  const { user, profile } = useAuth();
  const toast    = useToast();
  const location = useLocation();

  // Stable identity — always profile.id (never anon user.id)
  const myId = profile?.id ?? user?.id ?? null;

  // Initial contact comes from router state (not URL — can't be manipulated)
  // e.g. navigate('/messages', { state: { contactId: driver.id, contactProfile: driver } })
  const initialContactId      = location.state?.contactId      ?? null;
  const initialContactProfile = location.state?.contactProfile ?? null;

  const [convos,        setConvos]        = useState([]);
  const [convosLoading, setConvosLoading] = useState(true);
  const [activeId,      setActiveId]      = useState(initialContactId);
  const [otherProfile,  setOtherProfile]  = useState(initialContactProfile);

  // Load conversation list
  useEffect(() => {
    if (!myId) { setConvosLoading(false); return; }
    setConvosLoading(true);
    // Mark ALL unread messages as read the moment user opens /messages
    // This clears the badge count across all conversations
    markAllRead(myId).catch(() => {});
    getConversations(myId)
      .then(data => setConvos(data.map(c => ({ ...c, myId }))))
      .catch(() => toast('Could not load conversations', 'error'))
      .finally(() => setConvosLoading(false));
  }, [myId]);

  // Realtime: refresh convo list when any message is inserted (updates sidebar dots + previews)
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel(`convo_list:${myId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${myId}`,
      }, () => {
        // Re-fetch convo list to update last message + unread dot
        getConversations(myId)
          .then(data => setConvos(data.map(c => ({ ...c, myId }))))
          .catch(() => {});
      })
      .subscribe();
    return () => { channel.unsubscribe(); };
  }, [myId]);

  // When activeId changes, resolve the other person's profile if not already known
  useEffect(() => {
    if (!activeId) { setOtherProfile(null); return; }

    // Already have it from navigation state or convos list — skip the fetch
    if (otherProfile?.id === activeId) return;

    const fromConvo = convos.find(c => c.other?.id === activeId);
    if (fromConvo?.other) {
      setOtherProfile(fromConvo.other);
      return;
    }

    // Fall back: fetch from DB
    getProfile(activeId)
      .then(setOtherProfile)
      .catch(() => toast('Could not load user profile', 'error'));
  }, [activeId, convos]);

  const openConvo = (otherId, otherProf = null) => {
    setActiveId(otherId);
    if (otherProf) setOtherProfile(otherProf);
    // Immediately clear unread dot in the sidebar list (optimistic update)
    setConvos(prev => prev.map(c =>
      c.other?.id === otherId
        ? { ...c, lastMessage: { ...c.lastMessage, read: true } }
        : c
    ));
  };

  const closeConvo = () => {
    setActiveId(null);
    setOtherProfile(null);
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-surface-50 pt-20 pb-28 flex items-center justify-center">
        <div className="text-center px-6">
          <div className="w-16 h-16 rounded-3xl bg-surface-100 flex items-center justify-center mx-auto mb-4">
            <MessageCircle size={28} className="text-surface-300" />
          </div>
          <p className="font-bold text-surface-700 mb-1">Sign in to view messages</p>
          <p className="text-sm text-surface-400">Messages between riders and drivers appear here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-50 pt-20 pb-28 sm:pb-0">
      <div className="max-w-4xl mx-auto h-[calc(100vh-5rem)]">
        <div className="flex h-full bg-white rounded-3xl overflow-hidden card-shadow border border-surface-100 mx-4 sm:mx-6">

          {/* ── Sidebar ── */}
          <div className={`
            ${activeId ? 'hidden md:flex' : 'flex'}
            flex-col w-full md:w-80 border-r border-surface-100 flex-shrink-0
          `}>
            <div className="px-5 py-4 border-b border-surface-100 flex-shrink-0">
              <h1 className="text-xl font-black text-surface-950">Messages</h1>
              <p className="text-xs text-surface-400 mt-0.5">Your ride conversations</p>
            </div>

            <div className="flex-1 overflow-y-auto">
              {convosLoading ? (
                <div className="space-y-1 p-3">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="flex items-center gap-3 p-3 animate-pulse">
                      <div className="w-10 h-10 rounded-full bg-surface-100 flex-shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 bg-surface-100 rounded w-1/2" />
                        <div className="h-2 bg-surface-100 rounded w-3/4" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : convos.length === 0 && !activeId ? (
                <div className="flex flex-col items-center justify-center h-full gap-3 p-6 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-surface-50 flex items-center justify-center">
                    <MessageCircle size={24} className="text-surface-300" />
                  </div>
                  <p className="font-semibold text-surface-600 text-sm">No conversations yet</p>
                  <p className="text-xs text-surface-400">
                    Book a ride and tap "Chat with Driver" to start a conversation.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-surface-50">
                  {/* Show active chat in list even if not in convos yet (new chat) */}
                  {activeId && !convos.find(c => c.other?.id === activeId) && otherProfile && (
                    <ConvoItem
                      convo={{
                        other: otherProfile,
                        lastMessage: { content: 'New conversation', read: true, receiver_id: null, created_at: null },
                        myId,
                      }}
                      active
                      onClick={() => {}}
                    />
                  )}
                  {convos.map(convo => (
                    <ConvoItem
                      key={convo.other?.id}
                      convo={convo}
                      active={activeId === convo.other?.id}
                      onClick={() => openConvo(convo.other?.id, convo.other)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── Chat window ── */}
          <div className={`flex-1 flex-col ${activeId ? 'flex' : 'hidden md:flex'} min-w-0`}>
            {activeId && myId ? (
              <ChatWindow
                myId={myId}
                otherId={activeId}
                otherProfile={otherProfile}
                onBack={closeConvo}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center p-8">
                <div className="w-20 h-20 rounded-3xl bg-brand-50 flex items-center justify-center">
                  <MessageCircle size={36} className="text-brand-300" />
                </div>
                <div>
                  <p className="font-bold text-surface-700 mb-1">Select a conversation</p>
                  <p className="text-sm text-surface-400">
                    Choose a chat from the list to get started
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
