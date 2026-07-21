import { useState } from 'react';
import { useCoachMessages, useLatestCheckin, useSubmitCheckin } from '../../hooks/useCoach';

export function DashboardCoachCard({ onOpenCoach }: { onOpenCoach: () => void }) {
  const { data: messages } = useCoachMessages();
  const { data: checkin } = useLatestCheckin();
  const submitCheckin = useSubmitCheckin();
  const [showEnergy, setShowEnergy] = useState(false);

  const lastAssistantMsg = messages
    ?.filter((m: any) => m.role === 'assistant')
    .slice(-1)[0];

  const isRecent = checkin?.checkin_date &&
    (Date.now() - new Date(checkin.checkin_date).getTime()) < 24 * 60 * 60 * 1000;

  async function handleEnergy(level: number) {
    await submitCheckin.mutateAsync({ energy_level: level });
    setShowEnergy(false);
  }

  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 px-4 py-3 flex items-center gap-4 max-h-[100px]">
      <span className="text-2xl flex-shrink-0">&#9889;</span>

      <div className="flex-1 min-w-0">
        {showEnergy ? (
          <div>
            <div className="text-xs text-gray-400 mb-1.5">How's your energy?</div>
            <div className="flex gap-1">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((level) => (
                <button
                  key={level}
                  onClick={() => handleEnergy(level)}
                  disabled={submitCheckin.isPending}
                  className={`w-6 h-6 rounded text-[10px] font-bold transition-colors ${
                    level <= 3 ? 'bg-red-500/20 text-red-400 hover:bg-red-500/40'
                    : level <= 6 ? 'bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/40'
                    : 'bg-green-500/20 text-green-400 hover:bg-green-500/40'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
        ) : !isRecent ? (
          <button
            onClick={() => setShowEnergy(true)}
            className="text-sm text-indigo-400 hover:text-indigo-300 transition-colors"
          >
            How's your energy today? Tap to check in
          </button>
        ) : lastAssistantMsg ? (
          <p className="text-xs text-gray-400 truncate">
            <span className="text-gray-500">Coach:</span> {lastAssistantMsg.content.substring(0, 100)}
            {lastAssistantMsg.content.length > 100 ? '...' : ''}
          </p>
        ) : (
          <p className="text-xs text-gray-500">Your AI coach is ready. Start a conversation.</p>
        )}
      </div>

      <button
        onClick={onOpenCoach}
        className="text-xs text-indigo-400 hover:text-indigo-300 whitespace-nowrap flex-shrink-0 transition-colors"
      >
        Open Coach &rarr;
      </button>
    </div>
  );
}
