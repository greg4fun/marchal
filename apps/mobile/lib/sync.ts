import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';

const QUEUE_KEY = 'marshal_sync_queue';
const SYNC_ERRORS_KEY = 'marshal_sync_errors';
const MAX_RETRY_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface SyncItem {
  id: string;
  type: 'task' | 'note' | 'attachment' | 'inbox';
  projectId?: string;
  data: any;
  createdAt: number;
  retries: number;
}

export async function enqueue(item: Omit<SyncItem, 'id' | 'createdAt' | 'retries'>): Promise<void> {
  const queue = await getQueue();
  queue.push({
    ...item,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    createdAt: Date.now(),
    retries: 0,
  });
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  // Try to sync immediately
  processQueue();
}

export async function getQueue(): Promise<SyncItem[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  return raw ? JSON.parse(raw) : [];
}

export async function getSyncErrors(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(SYNC_ERRORS_KEY);
  return raw ? JSON.parse(raw) : [];
}

export async function clearSyncErrors(): Promise<void> {
  await AsyncStorage.removeItem(SYNC_ERRORS_KEY);
}

async function addSyncError(msg: string): Promise<void> {
  const errors = await getSyncErrors();
  errors.push(`${new Date().toISOString()}: ${msg}`);
  // Keep last 20 errors
  await AsyncStorage.setItem(SYNC_ERRORS_KEY, JSON.stringify(errors.slice(-20)));
}

export async function processQueue(): Promise<{ processed: number; failed: number; expired: number }> {
  // Simple connectivity check — try to reach the API instead of using NetInfo
  try {
    await api.getVersion();
  } catch {
    return { processed: 0, failed: 0, expired: 0 };
  }

  const queue = await getQueue();
  if (queue.length === 0) return { processed: 0, failed: 0, expired: 0 };

  const remaining: SyncItem[] = [];
  let processed = 0;
  let failed = 0;
  let expired = 0;

  for (const item of queue) {
    // Expire old items
    if (Date.now() - item.createdAt > MAX_RETRY_AGE_MS) {
      expired++;
      await addSyncError(`Expired: ${item.type} (${item.id}) after 7 days`);
      continue;
    }

    try {
      switch (item.type) {
        case 'task':
          await api.createTask(item.projectId!, item.data);
          break;
        case 'note':
          await api.createNote(item.projectId!, item.data);
          break;
        case 'attachment':
          await api.uploadAttachment(item.projectId!, item.data);
          break;
        case 'inbox':
          await api.captureInbox(item.data.content, item.data.content_type, item.data.due_date);
          break;
      }
      processed++;
    } catch (err: any) {
      if (err.message === 'UNAUTHORIZED') {
        await addSyncError('Authentication failed — check your API token');
        remaining.push(item);
        failed++;
        break; // Stop processing if unauthorized
      }
      item.retries++;
      if (item.retries < 5) {
        remaining.push(item);
      } else {
        await addSyncError(`Failed after 5 retries: ${item.type} (${item.id})`);
        expired++;
      }
      failed++;
    }
  }

  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { processed, failed, expired };
}

// Start background sync listener
let syncInterval: ReturnType<typeof setInterval> | null = null;

export function startSyncListener(): void {
  if (syncInterval) return;
  // Process queue every 30 seconds
  syncInterval = setInterval(() => processQueue(), 30000);
}

export function getQueueCount(): Promise<number> {
  return getQueue().then(q => q.length);
}
