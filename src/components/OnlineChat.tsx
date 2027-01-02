import { useEffect, useRef, useState } from 'react';

export interface ChatMessage {
  id: string;
  from: 'me' | 'them';
  text: string;
  ts: number;
}

interface Props {
  open: boolean;
  unread: number;
  messages: ChatMessage[];
  disabled?: boolean;
  onToggle: () => void;
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

export const QUICK_REACTIONS = ['👏', '🔥', '😱', '🤔', '😂', '🤝'];

export function OnlineChat({
  open,
  unread,
  messages,
  disabled = false,
  onToggle,
  onSendMessage,
  onSendReaction,
}: Props) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, open]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    onSendMessage(trimmed.slice(0, 240));
    setText('');
  };

  return (
    <div className={`card online-chat${open ? ' open' : ' collapsed'}`}>
      <button
        type="button"
        className="online-chat-head"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="online-chat-icon" aria-hidden="true">💬</span>
        <span className="online-chat-title">Мини-чат с другом</span>
        {unread > 0 && (
          <span key={unread} className="online-chat-badge" aria-label={`Непрочитанных сообщений: ${unread}`}>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
        <span className={`online-chat-chevron${open ? ' open' : ''}`} aria-hidden="true">⌄</span>
      </button>
      <div className="online-chat-body" aria-hidden={!open}>
        <div className="online-chat-body-inner">
          <div className="online-chat-messages" ref={listRef}>
            {messages.length === 0 ? (
              <div className="online-chat-empty">Напишите другу или отправьте быструю реакцию…</div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-msg ${msg.from === 'me' ? 'me' : 'them'}`}
                >
                  {msg.text}
                </div>
              ))
            )}
          </div>
          <div className="chat-reactions" aria-label="Быстрые реакции">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="chat-reaction-btn"
                title={`Отправить реакцию ${emoji}`}
                disabled={disabled}
                onClick={() => onSendReaction(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="chat-input-row">
            <input
              className="chat-input"
              type="text"
              value={text}
              maxLength={240}
              placeholder="Сообщение…"
              disabled={disabled}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <button
              type="button"
              className="btn-primary chat-send-btn"
              disabled={disabled || !text.trim()}
              onClick={submit}
              title="Отправить сообщение"
            >
              ➤
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
