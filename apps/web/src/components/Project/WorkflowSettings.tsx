import { useState } from 'react';
import { useUpdateProject } from '../../hooks/useProjects';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { WorkflowMap } from './WorkflowMap';

function DeployButton({ project }: { project: any }) {
  const [deploying, setDeploying] = useState(false);
  const [result, setResult] = useState<any>(null);

  async function handleDeploy() {
    if (!window.confirm(`Are you sure you want to deploy "${project.name}" to production?`)) return;
    setDeploying(true);
    setResult(null);
    try {
      const res = await api.deployProject(project.id, true);
      setResult(res);
    } catch (err: any) {
      setResult({ error: err.message });
    } finally {
      setDeploying(false);
    }
  }

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-white">Deploy to Production</h3>
          <p className="text-xs text-gray-500 mt-1">
            Build and deploy this project to Cloudflare. Can also be triggered by voice with keyword: <span className="text-cyan-400">"{project.wf_deploy_keyword || 'deploy to prod'}"</span>
          </p>
        </div>
        <button
          onClick={handleDeploy}
          disabled={deploying}
          className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
        >
          {deploying ? 'Deploying...' : 'Deploy Now'}
        </button>
      </div>
      {result && (
        <div className={`mt-3 p-3 rounded text-xs ${result.error ? 'bg-red-900/30 text-red-400' : 'bg-green-900/30 text-green-400'}`}>
          {result.error || result.message}
        </div>
      )}
    </div>
  );
}

export function WorkflowSettings({ project }: { project: any }) {
  const updateProject = useUpdateProject();
  const qc = useQueryClient();
  const [processing, setProcessing] = useState(false);

  const { data: workflowLog = [] } = useQuery({
    queryKey: ['workflow-log', project.id],
    queryFn: () => api.getWorkflowLog(project.id),
    refetchInterval: 10000,
  });

  const processWorkflow = useMutation({
    mutationFn: () => api.processWorkflow(project.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workflow-log', project.id] });
      qc.invalidateQueries({ queryKey: ['tasks', project.id] });
      qc.invalidateQueries({ queryKey: ['command-prompts', project.id] });
      setProcessing(false);
    },
    onError: () => setProcessing(false),
  });

  const toggles = [
    { key: 'wf_auto_task_to_prompt', label: 'Auto Task-to-Prompt', desc: 'Automatically convert new tasks into implementation prompts using AI' },
    { key: 'wf_auto_merge_similar', label: 'Auto Merge Similar', desc: 'AI detects and merges duplicate or overlapping tasks before prompt creation' },
    { key: 'wf_auto_approve_prompts', label: 'Auto Approve Prompts', desc: 'Skip manual review — generated prompts are auto-approved for execution' },
    { key: 'wf_auto_deploy', label: 'Auto Deploy', desc: 'Trigger deployment automatically on keyword (e.g. "deploy to prod")' },
  ];

  return (
    <div className="space-y-6 mt-4">
      {/* Live workflow flow-map: task → prompt → execute → deploy */}
      <WorkflowMap project={project} />

      {/* Automation Toggles */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
        <h3 className="text-sm font-semibold text-white mb-4">Workflow Automation</h3>
        <div className="space-y-4">
          {toggles.map((t) => (
            <div key={t.key} className="flex items-center justify-between">
              <div>
                <div className="text-sm text-gray-200">{t.label}</div>
                <div className="text-xs text-gray-500 mt-0.5">{t.desc}</div>
              </div>
              <button
                onClick={() => updateProject.mutate({ id: project.id, [t.key]: project[t.key] ? 0 : 1 })}
                className={`relative w-10 h-5 rounded-full transition-colors ${project[t.key] ? 'bg-cyan-600' : 'bg-gray-700'}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${project[t.key] ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </button>
            </div>
          ))}
        </div>

        {/* Deploy keyword */}
        {project.wf_auto_deploy ? (
          <div className="mt-4 pt-4 border-t border-gray-800">
            <label className="text-xs text-gray-500">Deploy Keyword</label>
            <input
              type="text"
              defaultValue={project.wf_deploy_keyword || 'deploy to prod'}
              onBlur={(e) => updateProject.mutate({ id: project.id, wf_deploy_keyword: e.target.value })}
              className="mt-1 w-full bg-gray-800 rounded px-3 py-2 text-sm text-white border border-gray-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            />
          </div>
        ) : null}
      </div>

      {/* Run Now */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Process Tasks Now</h3>
            <p className="text-xs text-gray-500 mt-1">Run the workflow pipeline on all pending tasks — merge similar, generate prompts, auto-approve based on settings above.</p>
          </div>
          <button
            onClick={() => { setProcessing(true); processWorkflow.mutate(); }}
            disabled={processing}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {processing ? 'Processing...' : 'Run Workflow'}
          </button>
        </div>
        {processWorkflow.data && (
          <div className="mt-3 p-3 bg-gray-800 rounded text-xs text-gray-300 space-y-1">
            {processWorkflow.data.merged > 0 && <div>Merged {processWorkflow.data.merged} tasks</div>}
            {processWorkflow.data.prompts_created > 0 && <div>Created {processWorkflow.data.prompts_created} prompt{processWorkflow.data.prompts_created > 1 ? 's' : ''}</div>}
            {processWorkflow.data.prompts_approved > 0 && <div>Auto-approved {processWorkflow.data.prompts_approved} prompt{processWorkflow.data.prompts_approved > 1 ? 's' : ''}</div>}
            {processWorkflow.data.message && <div>{processWorkflow.data.message}</div>}
          </div>
        )}
      </div>

      {/* Deploy */}
      {project.wf_auto_deploy ? <DeployButton project={project} /> : null}

      {/* Demo Mode */}
      {!project.wf_auto_task_to_prompt || !project.wf_auto_merge_similar || !project.wf_auto_approve_prompts || !project.wf_auto_deploy ? (
        <div className="bg-gray-900 border border-amber-800/50 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-amber-400">Demo Mode</h3>
              <p className="text-xs text-gray-500 mt-1">Enable all automation, auto-run, skip-permissions, and deploy keyword. For demonstration projects only.</p>
            </div>
            <button
              onClick={async () => {
                if (!window.confirm('This enables ALL automation including skip-permissions and auto-deploy. Continue?')) return;
                await fetch(`/api/projects/${project.id}/enable-demo-mode`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
                qc.invalidateQueries({ queryKey: ['project'] });
              }}
              className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium transition-colors"
            >
              Enable Demo Mode
            </button>
          </div>
        </div>
      ) : null}

      {/* Audit Log */}
      {workflowLog.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Workflow Log</h3>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {workflowLog.map((entry: any) => (
              <div key={entry.id} className="flex items-start gap-3 text-xs py-2 border-b border-gray-800 last:border-0">
                <span className={`px-1.5 py-0.5 rounded font-medium ${
                  entry.action === 'merge_tasks' ? 'bg-purple-500/20 text-purple-400' :
                  entry.action === 'task_to_prompt' ? 'bg-blue-500/20 text-blue-400' :
                  'bg-gray-500/20 text-gray-400'
                }`}>
                  {entry.action.replace(/_/g, ' ')}
                </span>
                <span className="text-gray-400 flex-1">{entry.detail}</span>
                <span className="text-gray-600 whitespace-nowrap">{new Date(entry.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
