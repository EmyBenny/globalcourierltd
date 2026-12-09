import React, { useState } from 'react';
import { MessageCircle, Phone, Send, X } from 'lucide-react';

export const WHATSAPP_NUMBER_RAW = '13465254839';
export const WHATSAPP_DISPLAY_PHONE = '+1 346-525-4839';
export const WHATSAPP_E164 = '+13465254839';

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER_RAW}?text=${encodeURIComponent(message)}`;
}

interface WhatsAppChatWidgetProps {
  activeWaybill?: string;
}

const QUICK_TOPICS = [
  'Track my parcel status',
  'Request air express quote',
  'Customs clearance assistance',
  'Schedule doorstep pickup',
];

export default function WhatsAppChatWidget({ activeWaybill }: WhatsAppChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [topic, setTopic] = useState(QUICK_TOPICS[0]);
  const [waybill, setWaybill] = useState(activeWaybill ?? '');
  const [customMessage, setCustomMessage] = useState('');

  const effectiveWaybill = (waybill || activeWaybill || '').trim().toUpperCase();
  const composedText = [
    'Hello Global Courier Ltd Dispatch,',
    `Topic: ${topic}`,
    effectiveWaybill ? `Waybill: ${effectiveWaybill}` : null,
    customMessage.trim() ? `Details: ${customMessage.trim()}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const whatsappHref = buildWhatsAppUrl(composedText);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3">
      {isOpen && (
        <div
          role="dialog"
          aria-label="WhatsApp Live Chat with Global Courier Ltd"
          className="w-[320px] sm:w-[356px] rounded-xl bg-[#092A28] border border-[#F5DABF]/35 shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#6C151E] border-b border-[#F5DABF]/25 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F5DABF] truncate">
                Global Courier Ltd · WhatsApp Live Chat
              </div>
              <div className="text-[11px] font-mono text-[#F5DABF]/85 tabular-nums">
                {WHATSAPP_DISPLAY_PHONE} · 24/7 Dispatch Desk
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close WhatsApp live chat"
              className="p-1.5 rounded-md text-[#F5DABF] hover:bg-[#092A28]/50 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 text-xs">
            <div>
              <label
                htmlFor="wa-topic-select"
                className="block text-[11px] font-medium text-[#F5DABF]/80 mb-1"
              >
                Dispatch Topic
              </label>
              <select
                id="wa-topic-select"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
              >
                {QUICK_TOPICS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="wa-waybill-input"
                className="block text-[11px] font-medium text-[#F5DABF]/80 mb-1"
              >
                Waybill Code (Optional)
              </label>
              <input
                id="wa-waybill-input"
                type="text"
                value={waybill || activeWaybill || ''}
                onChange={(e) => setWaybill(e.target.value)}
                placeholder="e.g. GLC-729041"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
              />
            </div>

            <div>
              <label
                htmlFor="wa-message-input"
                className="block text-[11px] font-medium text-[#F5DABF]/80 mb-1"
              >
                Message to Live Dispatcher
              </label>
              <textarea
                id="wa-message-input"
                rows={2}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Write your question or urgent routing request..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
              />
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Start WhatsApp Live Chat</span>
              </a>
              <a
                href={`tel:${WHATSAPP_E164}`}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#F5DABF]/30 text-[#F5DABF] hover:bg-[#0F3D3A] transition-colors font-mono tabular-nums"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call {WHATSAPP_DISPLAY_PHONE}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-label="Open WhatsApp live chat with Global Courier Ltd"
        className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-full bg-[#6C151E] text-[#F5DABF] border border-[#F5DABF]/45 shadow-xl hover:bg-[#F5DABF] hover:text-[#6C151E] transition-colors text-xs font-bold whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span>WhatsApp Live Chat</span>
      </button>
    </div>
  );
}
