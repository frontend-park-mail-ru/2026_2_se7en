import type { ChatMessage } from '@/api/chats/chats.types.ts';
import { ServerApi } from '@/api/ServerApi.ts';
import { ATTACHMENT_UPLOAD_TIMEOUT_MS, BASE_URL } from '@/api/api.constants.ts';
import { chatAttachmentsUrl, chatMessagesUrl, chatUrl } from '@/api/chats/chats.constants.ts';

interface AttachmentBase {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  url: string;
}

export type Attachment = AttachmentBase &
  (
    | { kind: 'document' }
    | { kind: 'voice'; duration_ms: number }
    | { kind: 'image'; preview_url: string; width: number; height: number }
    | { kind: 'video'; preview_url: string; width: number; height: number; duration_ms: number }
  );

export type GalleryAttachment = Attachment & { message_id?: string; created_at?: string };

export interface AttachmentsPage {
  items: GalleryAttachment[];
  next_cursor: string | null;
}

export interface VoiceTranscriptionResult {
  state: 'idle' | 'pending' | 'ready' | 'failed' | 'busy' | 'rate_limited' | 'unavailable';
  text?: string;
}

export class AttachmentsApi extends ServerApi {
  static transcription(source: string, start: boolean, signal: AbortSignal) {
    return this._request<VoiceTranscriptionResult>(
      `${source.slice(BASE_URL.length)}/transcription`,
      {
        method: start ? 'POST' : 'GET',
        signal,
      },
    );
  }

  static upload(
    chat: string,
    file: File,
    signal: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
  ) {
    const body = new FormData();
    body.append('file', file);
    return this._request<{ upload_id: string; expires_at: string }>(`${chatUrl(chat)}/uploads`, {
      method: 'POST',
      body,
      signal,
      timeoutMs: ATTACHMENT_UPLOAD_TIMEOUT_MS,
      onUploadProgress: onProgress,
    });
  }

  static send(
    chat: string,
    ids: string[],
    clientId: string,
    content: string,
    reply: string | undefined,
    signal: AbortSignal,
  ) {
    return this._request<ChatMessage>(chatMessagesUrl(chat), {
      method: 'POST',
      signal,
      body: {
        type: 'attachment',
        upload_ids: ids,
        client_message_id: clientId,
        content: content.trim(),
        reply_to_message_id: reply,
      },
    });
  }

  static list(chat: string, kind: 'media' | 'file' | 'voice', cursor?: string) {
    const query = new URLSearchParams({ kind });
    if (cursor) query.set('cursor', cursor);
    return this._request<AttachmentsPage>(`${chatAttachmentsUrl(chat)}?${query}`);
  }
}
