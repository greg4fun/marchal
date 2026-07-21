import { useState, useRef, useCallback } from 'react';
import { useAttachments, useUploadAttachment, useDeleteAttachment, useTranscribeAttachment } from '../../hooks/useProjects';
import { renderMarkdownToHtml } from '../Shared/MarkdownPreview';

interface FilesTabProps {
  projectId: string;
}

const ICON_MAP: Record<string, string> = {
  'application/pdf': '📄',
  'text/markdown': '📝',
  'text/plain': '📝',
  'image/': '🖼️',
  'audio/': '🎤',
  'video/': '🎬',
};

function getIcon(mime: string): string {
  for (const [prefix, icon] of Object.entries(ICON_MAP)) {
    if (mime.startsWith(prefix)) return icon;
  }
  return '📎';
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function FilesTab({ projectId }: FilesTabProps) {
  const { data: attachments, isLoading } = useAttachments(projectId);
  const upload = useUploadAttachment();
  const deleteAttachment = useDeleteAttachment();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [preview, setPreview] = useState<{ url: string; mime: string; name: string; mdContent?: string } | null>(null);

  const handleFiles = useCallback(async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        alert(`${file.name} is too large. Max 10MB.`);
        continue;
      }
      const base64 = await fileToBase64(file);
      await upload.mutateAsync({
        projectId,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        data: base64,
        source: 'upload',
      });
    }
  }, [projectId, upload]);

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
  }

  async function handleDelete(id: string, name: string) {
    if (confirm(`Delete ${name}?`)) {
      await deleteAttachment.mutateAsync(id);
    }
  }

  async function handleView(att: any) {
    const url = `/api/attachments/${att.id}/raw`;
    const isMd = att.mime_type === 'text/markdown' || att.mime_type === 'text/x-markdown' || att.file_name.endsWith('.md');
    if (att.mime_type.startsWith('image/') || att.mime_type.startsWith('audio/') || att.mime_type.startsWith('video/') || att.mime_type === 'application/pdf') {
      setPreview({ url, mime: att.mime_type, name: att.file_name });
    } else if (isMd) {
      try {
        const res = await fetch(url);
        const text = await res.text();
        setPreview({ url, mime: 'text/markdown', name: att.file_name, mdContent: text });
      } catch {
        setPreview({ url, mime: 'text/markdown', name: att.file_name, mdContent: '*Failed to load file*' });
      }
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = att.file_name;
      link.click();
    }
  }

  return (
    <div className="space-y-4">
      {/* Action bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors flex items-center gap-2"
        >
          <span>📎</span> Upload File
        </button>
        <button
          onClick={() => { setShowVoiceRecorder(!showVoiceRecorder); setShowCamera(false); }}
          className={`px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 ${
            showVoiceRecorder ? 'bg-red-600 text-white' : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
          }`}
        >
          <span>🎤</span> Voice Memo
        </button>
        <button
          onClick={() => { setShowCamera(!showCamera); setShowVoiceRecorder(false); }}
          className={`px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 ${
            showCamera ? 'bg-blue-600 text-white' : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
          }`}
        >
          <span>📸</span> Camera
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
      </div>

      {/* Voice recorder */}
      {showVoiceRecorder && (
        <VoiceRecorder
          projectId={projectId}
          onDone={() => setShowVoiceRecorder(false)}
        />
      )}

      {/* Camera */}
      {showCamera && (
        <CameraCapture
          projectId={projectId}
          onDone={() => setShowCamera(false)}
        />
      )}

      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
          dragOver
            ? 'border-indigo-500 bg-indigo-500/10'
            : 'border-gray-800 hover:border-gray-700'
        }`}
      >
        <p className="text-sm text-gray-500">
          {upload.isPending ? 'Uploading...' : 'Drop files here or click Upload'}
        </p>
        <p className="text-xs text-gray-600 mt-1">PDF, images, markdown, audio — max 10MB each</p>
      </div>

      {/* File list */}
      {isLoading ? (
        <div className="text-gray-500 text-sm">Loading files...</div>
      ) : !attachments || attachments.length === 0 ? (
        <p className="text-sm text-gray-600">No files attached yet.</p>
      ) : (
        <div className="space-y-2">
          {attachments.map((att: any) => (
            <AttachmentItem
              key={att.id}
              att={att}
              onView={() => handleView(att)}
              onDelete={() => handleDelete(att.id, att.file_name)}
            />
          ))}
        </div>
      )}

      {/* Preview modal */}
      {preview && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-8"
          onClick={() => setPreview(null)}
        >
          <div
            className="max-w-4xl w-full max-h-[90vh] overflow-auto bg-gray-900 rounded-xl border border-gray-700 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-gray-300 truncate">{preview.name}</h3>
              <button
                onClick={() => setPreview(null)}
                className="text-gray-500 hover:text-white text-lg px-2"
              >
                x
              </button>
            </div>

            {preview.mime.startsWith('image/') && (
              <img src={preview.url} alt={preview.name} className="max-w-full rounded-lg mx-auto" />
            )}

            {(preview.mime.startsWith('audio/') || preview.mime.startsWith('video/')) && (
              <div className="space-y-3">
                <audio controls autoPlay src={preview.url} className="w-full" />
                <p className="text-xs text-gray-500 text-center">Audio playback</p>
              </div>
            )}

            {preview.mime === 'application/pdf' && (
              <iframe src={preview.url} className="w-full h-[75vh] rounded-lg" />
            )}

            {preview.mime === 'text/markdown' && preview.mdContent && (
              <div
                className="markdown-preview"
                dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(preview.mdContent) }}
              />
            )}

            <div className="mt-3 flex justify-center">
              <a
                href={preview.url}
                download={preview.name}
                className="text-xs text-indigo-400 hover:underline"
              >
                Download file
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Attachment Item ─────────────────────────────────────

function AttachmentItem({ att, onView, onDelete }: { att: any; onView: () => void; onDelete: () => void }) {
  const transcribe = useTranscribeAttachment();
  const [showTranscription, setShowTranscription] = useState(false);
  const isAudio = att.mime_type.startsWith('audio/');
  const hasTranscription = !!att.transcription;

  async function handleTranscribe() {
    await transcribe.mutateAsync(att.id);
  }

  return (
    <div className="bg-gray-900/50 border border-gray-800 rounded-lg px-4 py-3 group hover:border-gray-700 transition-colors">
      <div className="flex items-center gap-3">
        <span className="text-xl flex-shrink-0">{getIcon(att.mime_type)}</span>
        <div className="min-w-0 flex-1">
          <button
            onClick={onView}
            className="text-sm font-medium text-gray-200 hover:text-indigo-400 truncate block text-left"
          >
            {att.file_name}
          </button>
          <div className="flex items-center gap-3 text-xs text-gray-500">
            <span>{formatSize(att.size_bytes)}</span>
            <span className={att.source === 'voice' ? 'text-red-400' : att.source === 'camera' ? 'text-blue-400' : ''}>{att.source}</span>
            <span>{formatDate(att.created_at)}</span>
            {hasTranscription && (
              <span className="text-green-500">transcribed</span>
            )}
            {att.ai_processed_at && (
              <span className="text-green-400/70">AI processed</span>
            )}
          </div>
        </div>

        {/* Transcribe button for audio files */}
        {isAudio && !hasTranscription && (
          <button
            onClick={handleTranscribe}
            disabled={transcribe.isPending}
            className="px-2.5 py-1 rounded-md text-xs font-medium bg-violet-600/20 text-violet-400 border border-violet-500/30 hover:bg-violet-600/30 transition-colors disabled:opacity-50 flex items-center gap-1"
          >
            {transcribe.isPending ? (
              <>
                <span className="animate-spin inline-block w-3 h-3 border border-violet-400/30 border-t-violet-400 rounded-full" />
                Transcribing...
              </>
            ) : (
              'Transcribe'
            )}
          </button>
        )}

        {/* Toggle transcription text */}
        {hasTranscription && (
          <button
            onClick={() => setShowTranscription(!showTranscription)}
            className="px-2 py-1 rounded text-xs text-violet-400 hover:text-violet-300 transition-colors"
          >
            {showTranscription ? 'Hide text' : 'Show text'}
          </button>
        )}

        <button
          onClick={onView}
          className="px-2 py-1 rounded text-xs text-gray-500 hover:text-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          {isAudio ? 'Play' : 'View'}
        </button>
        <a
          href={`/api/attachments/${att.id}/raw`}
          download={att.file_name}
          className="px-2 py-1 rounded text-xs text-gray-500 hover:text-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          DL
        </a>
        <button
          onClick={onDelete}
          className="px-2 py-1 rounded text-xs text-gray-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          Delete
        </button>
      </div>

      {/* Inline audio player */}
      {isAudio && (
        <audio
          controls
          preload="none"
          src={`/api/attachments/${att.id}/raw`}
          className="w-full mt-2 h-8"
        />
      )}

      {/* Transcription error */}
      {transcribe.isError && (
        <div className="mt-2 text-xs text-red-400 bg-red-500/10 rounded-lg px-3 py-2">
          Transcription failed: {(transcribe.error as Error).message}
        </div>
      )}

      {/* Expandable transcription text */}
      {hasTranscription && showTranscription && (
        <div className="mt-2 bg-gray-800/50 border border-gray-700/50 rounded-lg px-3 py-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] uppercase tracking-wider text-violet-400 font-medium">Transcription</span>
            <button
              onClick={() => navigator.clipboard.writeText(att.transcription)}
              className="text-[10px] text-gray-500 hover:text-gray-300"
            >
              Copy
            </button>
          </div>
          <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">{att.transcription}</p>
        </div>
      )}
    </div>
  );
}

// ─── Voice Recorder ──────────────────────────────────────

function VoiceRecorder({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [recording, setRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number>(0);
  const upload = useUploadAttachment();

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const base64 = await blobToBase64(blob);
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
        await upload.mutateAsync({
          projectId,
          file_name: `voice-memo-${timestamp}.webm`,
          mime_type: 'audio/webm',
          data: base64,
          source: 'voice',
        });
        onDone();
      };

      mediaRecorder.start(1000);
      setRecording(true);
      setDuration(0);
      timerRef.current = window.setInterval(() => setDuration(d => d + 1), 1000);
    } catch (e: any) {
      setError('Microphone access denied. Please allow microphone access.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      clearInterval(timerRef.current);
    }
  }

  const mins = Math.floor(duration / 60);
  const secs = duration % 60;

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 space-y-3">
      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex items-center gap-4">
        {!recording ? (
          <button
            onClick={startRecording}
            className="w-12 h-12 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center transition-colors"
          >
            <div className="w-4 h-4 rounded-full bg-white" />
          </button>
        ) : (
          <button
            onClick={stopRecording}
            className="w-12 h-12 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center transition-colors animate-pulse"
          >
            <div className="w-4 h-4 rounded-sm bg-white" />
          </button>
        )}
        <div>
          <p className="text-sm text-white font-medium">
            {recording ? 'Recording...' : upload.isPending ? 'Saving...' : 'Ready to record'}
          </p>
          <p className="text-xs text-gray-400 font-mono">
            {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
          </p>
        </div>
        {recording && (
          <div className="flex gap-0.5 items-end h-6">
            {[...Array(8)].map((_, i) => (
              <div
                key={i}
                className="w-1 bg-red-500 rounded-full animate-pulse"
                style={{
                  height: `${8 + Math.random() * 16}px`,
                  animationDelay: `${i * 0.1}s`,
                }}
              />
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-gray-500">
        {recording ? 'Click the square to stop and save' : 'Click the circle to start recording'}
      </p>
    </div>
  );
}

// ─── Camera Capture ──────────────────────────────────────

function CameraCapture({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [streaming, setStreaming] = useState(false);
  const [captured, setCaptured] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const upload = useUploadAttachment();

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setStreaming(true);
    } catch (e: any) {
      setError('Camera access denied. Please allow camera access.');
    }
  }

  function capture() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setCaptured(dataUrl);
    // Stop camera
    streamRef.current?.getTracks().forEach(t => t.stop());
    setStreaming(false);
  }

  async function save() {
    if (!captured) return;
    const base64 = captured.split(',')[1];
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    await upload.mutateAsync({
      projectId,
      file_name: `photo-${timestamp}.jpg`,
      mime_type: 'image/jpeg',
      data: base64,
      source: 'camera',
    });
    onDone();
  }

  function retake() {
    setCaptured(null);
    startCamera();
  }

  function cancel() {
    streamRef.current?.getTracks().forEach(t => t.stop());
    onDone();
  }

  // Auto-start camera
  if (!streaming && !captured && !error) {
    startCamera();
  }

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 space-y-3">
      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="relative rounded-lg overflow-hidden bg-black" style={{ maxHeight: '400px' }}>
        {!captured ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full rounded-lg"
            style={{ maxHeight: '400px', objectFit: 'contain' }}
          />
        ) : (
          <img src={captured} alt="Captured" className="w-full rounded-lg" style={{ maxHeight: '400px', objectFit: 'contain' }} />
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />

      <div className="flex items-center gap-2">
        {streaming && !captured && (
          <button
            onClick={capture}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
          >
            Capture
          </button>
        )}
        {captured && (
          <>
            <button
              onClick={save}
              disabled={upload.isPending}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              {upload.isPending ? 'Saving...' : 'Save Photo'}
            </button>
            <button
              onClick={retake}
              className="px-4 py-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm transition-colors"
            >
              Retake
            </button>
          </>
        )}
        <button
          onClick={cancel}
          className="px-4 py-2 rounded-lg text-gray-500 hover:text-gray-300 text-sm transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]); // strip data:...;base64, prefix
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
