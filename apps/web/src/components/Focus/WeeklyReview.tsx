import { useState } from 'react';
import { useGenerateWeeklyReview, useLatestReview, useUpdateReview } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

export function WeeklyReview() {
  const { data: review, isLoading } = useLatestReview();
  const generateReview = useGenerateWeeklyReview();
  const updateReview = useUpdateReview();

  const [userNotes, setUserNotes] = useState({
    wins: '',
    improvements: '',
    next_week_goals: '',
  });
  const [editing, setEditing] = useState(false);

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  async function handleGenerate() {
    try {
      await generateReview.mutateAsync();
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleSaveNotes() {
    if (!review?.id) return;
    try {
      await updateReview.mutateAsync({ id: review.id, ...userNotes });
      setEditing(false);
    } catch (err: any) {
      alert(err.message);
    }
  }

  return (
    <div className="space-y-8 max-w-3xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Weekly Review</h1>
          {review && (
            <p className="text-gray-400 text-sm">
              {new Date(review.week_start).toLocaleDateString()} - {new Date(review.week_end).toLocaleDateString()}
            </p>
          )}
        </div>
        <button
          onClick={handleGenerate}
          disabled={generateReview.isPending}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
        >
          {generateReview.isPending ? 'Generating...' : review ? 'Regenerate' : 'Generate Review'}
        </button>
      </div>

      {!review ? (
        <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-8 text-center">
          <div className="text-4xl mb-3">&#128218;</div>
          <p className="text-gray-400 mb-2">No weekly review yet</p>
          <p className="text-sm text-gray-500">Generate an AI-powered summary of your week across all projects.</p>
        </div>
      ) : (
        <>
          {/* AI Summary */}
          {review.ai_summary && (
            <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-6">
              <MarkdownPreview content={review.ai_summary} />
            </div>
          )}

          {/* User Notes */}
          <div className="bg-gray-900/50 border border-gray-800 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Your Notes</h3>
              {!editing && (
                <button
                  onClick={() => {
                    setUserNotes({
                      wins: review.wins || '',
                      improvements: review.improvements || '',
                      next_week_goals: review.next_week_goals || '',
                    });
                    setEditing(true);
                  }}
                  className="text-sm text-indigo-400 hover:text-indigo-300"
                >
                  {review.wins || review.improvements || review.next_week_goals ? 'Edit' : 'Add notes'}
                </button>
              )}
            </div>

            {editing ? (
              <>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Wins this week</label>
                  <textarea
                    value={userNotes.wins}
                    onChange={(e) => setUserNotes(n => ({ ...n, wins: e.target.value }))}
                    className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    rows={2}
                    placeholder="What went well..."
                  />
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Areas to improve</label>
                  <textarea
                    value={userNotes.improvements}
                    onChange={(e) => setUserNotes(n => ({ ...n, improvements: e.target.value }))}
                    className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    rows={2}
                    placeholder="What could be better..."
                  />
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">Goals for next week</label>
                  <textarea
                    value={userNotes.next_week_goals}
                    onChange={(e) => setUserNotes(n => ({ ...n, next_week_goals: e.target.value }))}
                    className="w-full bg-gray-800 rounded-lg px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    rows={2}
                    placeholder="Top priorities..."
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleSaveNotes}
                    disabled={updateReview.isPending}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium"
                  >
                    {updateReview.isPending ? 'Saving...' : 'Save'}
                  </button>
                  <button onClick={() => setEditing(false)} className="px-4 py-2 rounded-lg text-gray-400 hover:text-white text-sm">Cancel</button>
                </div>
              </>
            ) : (
              (review.wins || review.improvements || review.next_week_goals) ? (
                <div className="space-y-3 text-sm">
                  {review.wins && <div><span className="text-gray-500">Wins:</span><p className="text-gray-300 mt-1">{review.wins}</p></div>}
                  {review.improvements && <div><span className="text-gray-500">Improvements:</span><p className="text-gray-300 mt-1">{review.improvements}</p></div>}
                  {review.next_week_goals && <div><span className="text-gray-500">Next week:</span><p className="text-gray-300 mt-1">{review.next_week_goals}</p></div>}
                </div>
              ) : (
                <p className="text-sm text-gray-500">No notes added yet. Click "Add notes" to reflect on your week.</p>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}
