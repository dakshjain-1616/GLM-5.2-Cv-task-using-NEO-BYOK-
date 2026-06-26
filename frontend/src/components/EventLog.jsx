/**
 * EventLog.jsx — Scrollable timestamped event timeline.
 */
import { useEffect, useRef } from 'react';
import { classColor } from '../lib/colors.js';

const EVENT_STYLES = {
  enter: { icon: '→', color: 'text-accent-400', bg: 'bg-accent-500/10', label: 'Entered' },
  leave: { icon: '←', color: 'text-neutral-500', bg: 'bg-neutral-700/30', label: 'Left' },
  cross: { icon: '⇄', color: 'text-sky-400', bg: 'bg-sky-500/10', label: 'Crossed' },
};

export default function EventLog({ events }) {
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [events]);

  return (
    <div className="panel flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-neutral-800 flex-shrink-0">
        <h3 className="text-sm font-semibold text-neutral-200">Event Log</h3>
        <span className="text-xs font-mono text-neutral-500">{events.length} events</span>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
        {events.length === 0 ? (
          <div className="flex items-center justify-center h-full text-neutral-600 text-sm py-8">
            No events yet — play a video to start tracking
          </div>
        ) : (
          events.map((ev, i) => {
            const style = EVENT_STYLES[ev.type] || EVENT_STYLES.enter;
            return (
              <div
                key={i}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg ${style.bg} animate-fade-in`}
              >
                <span className={`text-lg ${style.color} w-5 text-center`}>{style.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-neutral-400">{ev.time}</span>
                    <span className={`text-xs font-medium ${style.color}`}>{style.label}</span>
                    {ev.type === 'cross' && (
                      <span className="text-xs font-mono text-neutral-300">
                        {ev.direction === 'up' ? '↑' : '↓'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {ev.class && (
                      <span className="flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: classColor(ev.class) }}
                        />
                        <span className="text-xs text-neutral-300">{ev.class}</span>
                      </span>
                    )}
                    <span className="text-xs font-mono text-neutral-500">#{ev.trackId}</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
