import { FocusBoard } from './FocusBoard';
import { RightNowBar } from './RightNowBar';
import { DoneTodayStrip } from './DoneTodayStrip';
import { ProgressRing } from './ProgressRing';
import { CelebrationLayer } from './CelebrationBurst';
import { useCompletedToday, useFocusToday, useFocusBoard } from '../../hooks/useProjects';

export function FocusPage() {
  const { data: completedData } = useCompletedToday();
  const { data: focusToday } = useFocusToday();
  const { data: board } = useFocusBoard();

  const done = completedData?.tasks?.length || 0;
  const pickedToday = focusToday?.tasks?.length || 0;
  // Total = picked-3 if set, else open tasks with due_date today. If nothing is planned
  // and nothing is due, total = 0 → ProgressRing renders a neutral "N done" state
  // instead of a fake 100% ring.
  const todayStr = new Date().toISOString().split('T')[0];
  const dueToday = (board?.tasks || []).filter((t: any) => t.due_date === todayStr && t.status !== 'done').length;
  const total = pickedToday > 0 ? pickedToday : (dueToday > 0 ? done + dueToday : 0);

  return (
    <div className="space-y-4 sm:space-y-6">
      <CelebrationLayer />

      {/* Sticky anchor strip — progress ring + right-now bar */}
      <div className="sticky top-0 z-30 -mx-2 sm:-mx-0 px-2 sm:px-0 py-2 bg-gray-950/85 backdrop-blur-sm">
        <div className="flex items-stretch gap-3">
          <div className="flex-shrink-0 flex items-center justify-center bg-gray-900/40 border border-gray-800 rounded-xl px-3">
            <ProgressRing done={done} total={total} label="today" />
          </div>
          <div className="flex-1 min-w-0">
            <RightNowBar />
          </div>
        </div>
      </div>

      <FocusBoard />

      <DoneTodayStrip />
    </div>
  );
}
