import './AttachmentComposer.scss';
import { AttachmentsApi } from '@/api/chats/attachments/AttachmentsApi.ts';
import { BYTES_IN_MIB } from '@/constants/Bytes.ts';
import { Button } from '@/components/core/Button.ts';
import type { ChatMessage } from '@/api/chats/chats.types.ts';
import { attachmentIcon } from './AttachmentIcons.ts';
import { escapeHtml } from '@/helpers/EscapeHtml.ts';
import { formatFileSize } from '@/helpers/FileSize.ts';

type SelectedFile = {
  file: File;
  kind: 'image' | 'video' | 'document';
  preview?: string;
  upload?: string;
};

const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm'];
const DOCUMENT_EXTENSIONS = ['pdf', 'docx', 'txt', 'zip'];

/** Выбирает, показывает и отправляет вложения из формы сообщения. */
export class AttachmentComposer {
  private overlay?: HTMLDialogElement;
  private menu?: HTMLElement;
  private transfer?: AbortController;
  chat?: string;

  close(): void {
    this.transfer?.abort();
    this.overlay?.close();
    this.menu?.remove();
    this.menu = undefined;
    this.chat = undefined;
  }

  open(
    anchor: HTMLElement,
    chat: string,
    draft: string,
    reply: string | undefined,
    sent: (message: ChatMessage) => void,
  ): void {
    const wasOpen = Boolean(this.menu);
    this.close();
    if (wasOpen) return;
    this.chat = chat;
    const rect = anchor.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.className = 'attachment-menu';
    menu.style.left = `clamp(8px, ${rect.left - 4}px, calc(100vw - min(256px, 100vw - 16px) - 8px))`;
    menu.style.bottom = `${window.innerHeight - rect.top + 12}px`;
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'Вложения');
    menu.innerHTML = `
      <button type="button" data-kind="media">${attachmentIcon('image')}<span>Фото или видео</span></button>
      <button type="button" data-kind="document">${attachmentIcon('document')}<span>Документ</span></button>`;
    this.menu = menu;
    document.body.append(menu);
    menu.querySelector('button')?.focus();
    menu.addEventListener('focusout', (event) => {
      if (event.relatedTarget instanceof Node && menu.contains(event.relatedTarget)) return;
      window.setTimeout(() => {
        if (this.menu === menu && !menu.contains(document.activeElement)) {
          this.menu = undefined;
          menu.remove();
        }
      }, 0);
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.close();
        anchor.focus();
      }
    });
    menu.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      const kind = event.target.closest<HTMLElement>('[data-kind]')?.dataset.kind;
      if (!kind) return;
      menu.remove();
      this.menu = undefined;
      this.choose(anchor, chat, kind === 'document', draft, reply, sent);
    });
  }

  private choose(
    anchor: HTMLElement,
    chat: string,
    documentOnly: boolean,
    draft: string,
    reply: string | undefined,
    sent: (message: ChatMessage) => void,
  ): void {
    const dialog = document.createElement('dialog');
    dialog.className = 'attachment-dialog';
    dialog.setAttribute('aria-labelledby', 'attachment-dialog-title');
    const extensions = documentOnly
      ? DOCUMENT_EXTENSIONS
      : [...PHOTO_EXTENSIONS, ...VIDEO_EXTENSIONS];
    dialog.innerHTML = `<form class="attachment-panel">
      <header><h2 id="attachment-dialog-title"></h2><button type="button" data-close aria-label="Закрыть">${attachmentIcon('close')}</button></header>
      <label class="attachment-drop">${attachmentIcon(documentOnly ? 'document' : 'image')}<strong data-select-label></strong>
      <small data-formats></small>
      <input type="file" ${documentOnly ? '' : 'multiple'} accept="${extensions.map((ext) => `.${ext}`).join(',')}" aria-label="Выбрать файлы"></label>
      <section class="attachment-selection"><p data-count></p><div data-files></div><p data-album></p></section>
      <textarea maxlength="4096" rows="1" placeholder="Добавьте подпись..." aria-label="Подпись"></textarea>
      <p data-status role="status"></p><footer><button type="button" data-cancel>Отмена</button><button type="submit" disabled>Отправить</button></footer>
    </form>`;
    const form = dialog.querySelector('form')!;
    const input = form.querySelector('input')!;
    const caption = form.querySelector('textarea')!;
    const list = form.querySelector<HTMLElement>('[data-files]')!;
    const count = form.querySelector<HTMLElement>('[data-count]')!;
    const status = form.querySelector<HTMLElement>('[data-status]')!;
    const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const progress = document.createElement('progress');
    progress.className = 'attachment-transfer-line';
    progress.max = 100;
    progress.setAttribute('aria-label', 'Загрузка файла');
    const cancel = form.querySelector<HTMLButtonElement>('[data-cancel]')!;
    const selected: SelectedFile[] = [];
    let failed = false;
    const prepare =
      '<div class="attachment-preparing" data-preview-indicator role="status"><span aria-hidden="true"></span><small>Подготовка предпросмотра…</small></div>';
    let clientId = crypto.randomUUID();
    let pending = false;
    caption.value = draft;
    const redraw = (): void => {
      const photos = selected.filter((item) => item.kind === 'image').length;
      const heading = documentOnly
        ? 'Выбрать документ'
        : photos && photos === selected.length
          ? 'Выбрать фотографии'
          : selected.length && photos === 0
            ? 'Выбрать видео'
            : 'Выбрать фото и видео';
      dialog.querySelector('h2')!.textContent = heading;
      const onlyPhotos = photos > 0 && photos === selected.length;
      const onlyVideos = selected.length > 0 && photos === 0;
      form.querySelector('[data-select-label]')!.textContent =
        `Выбрать ${documentOnly ? 'документ' : onlyPhotos ? 'фото' : onlyVideos ? 'видео' : 'фото или видео'} на устройстве`;
      form.querySelector('[data-formats]')!.textContent = documentOnly
        ? 'PDF, DOCX, TXT, ZIP'
        : onlyPhotos
          ? 'JPG, PNG, WEBP'
          : onlyVideos
            ? 'MP4, MOV, WEBM'
            : 'JPG, PNG, WEBP · MP4, MOV, WEBM';
      count.textContent = selected.length
        ? `Выбрано ${selected.length} ${selected.length === 1 ? 'файл' : selected.length < 5 ? 'файла' : 'файлов'}`
        : '';
      form.querySelector('[data-album]')!.textContent =
        selected.length > 1
          ? `${selected.length} ${onlyPhotos ? (selected.length < 5 ? 'фотографии' : 'фотографий') : selected.length < 5 ? 'файла' : 'файлов'} будут отправлены одним альбомом`
          : '';
      list.dataset.layout = onlyPhotos
        ? 'photos'
        : selected.length === 1 && onlyVideos
          ? 'single-video'
          : 'rows';
      list.innerHTML = selected
        .map(({ file, kind, preview }, index) => {
          const name = escapeHtml(file.name);
          const size = formatFileSize(file.size);
          const extension = escapeHtml(file.name.split('.').pop()?.toUpperCase() ?? '');
          const remove = Button({
            mode: 'unstyled',
            className: 'attachment-selected__remove',
            attrs: { 'data-remove': String(index) },
            ariaLabel: `Убрать ${file.name}`,
            title: 'Убрать файл',
            disabled: pending,
            text: `<span>${attachmentIcon('check')}</span><span>${attachmentIcon('close')}</span>`,
          });
          if (onlyPhotos) {
            return `<div class="attachment-selected attachment-selected_photo" data-selected-file="${index}">
              <div class="attachment-selected__thumb" data-preview-state="loading">${prepare}<img src="${preview}" alt="${name}">${remove}</div>
              ${selected.length === 1 ? `<small title="${name}">${name} · ${size}</small>` : ''}
            </div>`;
          }
          return `<div class="attachment-selected" data-selected-file="${index}">
            ${
              kind === 'video' && selected.length === 1
                ? `<div class="attachment-selected__preview" data-preview-state="loading">
              ${prepare}<video src="${preview}" playsinline muted preload="auto"></video>
              ${Button({
                mode: 'unstyled',
                className: 'attachment-selected__play',
                attrs: { 'data-preview-play': '' },
                ariaLabel: 'Воспроизвести видео',
                text: attachmentIcon('play'),
              })}
              <span class="attachment-selected__duration" data-duration data-size="${size}">${size}</span>
            </div>`
                : ''
            }
            <div class="attachment-selected__row">
              ${
                selected.length > 1 && kind !== 'document'
                  ? `<div class="attachment-selected__mini" data-preview-state="loading">${prepare}${kind === 'image' ? `<img src="${preview}" alt="">` : `<video src="${preview}" playsinline muted preload="auto"></video>`}</div>`
                  : attachmentIcon(
                      kind === 'document' ? 'document' : kind === 'video' ? 'video' : 'image',
                    )
              }
              <div class="attachment-selected__info"><strong title="${name}">${name}</strong><small>${extension} · ${size}</small></div>
              ${remove}
            </div>
          </div>`;
        })
        .join('');
      list
        .querySelectorAll<HTMLImageElement | HTMLVideoElement>(
          '[data-preview-state] img, [data-preview-state] video',
        )
        .forEach((media) => {
          const container = media.closest<HTMLElement>('[data-preview-state]');
          if (!container) return;
          const indicator = container.querySelector<HTMLElement>('[data-preview-indicator]')!;
          const done = (): void => {
            container.dataset.previewState = 'ready';
            indicator.hidden = true;
          };
          const unavailable = (): void => {
            container.dataset.previewState = 'error';
            indicator.innerHTML = `${attachmentIcon('alert')}<small>Предпросмотр недоступен</small>`;
          };
          if (media instanceof HTMLImageElement) {
            if (media.complete) {
              if (media.naturalWidth) done();
              else unavailable();
            } else {
              media.addEventListener('load', done, { once: true });
              media.addEventListener('error', unavailable, { once: true });
            }
            return;
          }
          if (media.error) unavailable();
          else if (media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) done();
          else {
            media.addEventListener('loadeddata', done, { once: true });
            media.addEventListener('error', unavailable, { once: true });
          }
        });
      list.querySelectorAll('video').forEach((video) => {
        video.addEventListener('loadedmetadata', () => {
          const label = video.parentElement?.querySelector<HTMLElement>('[data-duration]');
          if (!label || !Number.isFinite(video.duration)) return;
          const total = Math.floor(video.duration);
          label.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} · ${label.dataset.size}`;
        });
        video.addEventListener('error', () => {
          video.parentElement?.querySelector<HTMLButtonElement>('[data-preview-play]')?.remove();
          video.parentElement?.classList.add('attachment-selected__preview_unavailable');
        });
      });
      syncButtons(onlyPhotos, onlyVideos);
    };
    const syncButtons = (
      onlyPhotos = selected.every((item) => item.kind === 'image'),
      onlyVideos = selected.every((item) => item.kind === 'video'),
    ): void => {
      submit.disabled = pending || selected.length === 0;
      cancel.setAttribute('aria-label', pending ? 'Прервать загрузку' : 'Отмена');
      input.disabled = pending;
      caption.readOnly = pending;
      list.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((button) => {
        button.disabled = pending;
      });
      submit.setAttribute('aria-busy', String(pending));
      if (!pending) {
        submit.textContent = failed
          ? 'Повторить отправку'
          : selected.length > 1
            ? `Отправить ${selected.length}${onlyPhotos ? ' фото' : onlyVideos ? ' видео' : selected.length < 5 ? ' файла' : ' файлов'}`
            : 'Отправить';
      }
    };
    const addFiles = (files: File[]): void => {
      if (pending || !files.length) return;
      const incoming: SelectedFile[] = [];
      for (const file of files) {
        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        const kind =
          documentOnly && DOCUMENT_EXTENSIONS.includes(ext)
            ? 'document'
            : !documentOnly && PHOTO_EXTENSIONS.includes(ext)
              ? 'image'
              : !documentOnly && VIDEO_EXTENSIONS.includes(ext)
                ? 'video'
                : undefined;
        if (
          !kind ||
          !file.size ||
          file.size > (kind === 'image' ? 10 : kind === 'video' ? 100 : 25) * BYTES_IN_MIB
        ) {
          status.textContent =
            'Проверьте формат и размер файла. Фото до 10 МБ, видео до 100 МБ, документы до 25 МБ.';
          return;
        }
        incoming.push({ file, kind });
      }
      const all = documentOnly ? incoming : [...selected, ...incoming];
      if (
        all.length > (documentOnly ? 1 : 10) ||
        all.reduce((sum, item) => sum + item.file.size, 0) > 150 * BYTES_IN_MIB
      ) {
        status.textContent =
          'Можно отправить до 10 фото или видео общим размером до 150 МБ либо один документ.';
        return;
      }
      if (documentOnly) selected.length = 0;
      for (const item of incoming) {
        if (item.kind !== 'document') item.preview = URL.createObjectURL(item.file);
        selected.push(item);
      }
      clientId = crypto.randomUUID();
      status.textContent = '';
      failed = false;
      redraw();
    };
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      input.value = '';
      addFiles(files);
    });
    const drop = form.querySelector<HTMLElement>('.attachment-drop')!;
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (!pending) drop.classList.add('attachment-drop_active');
    });
    drop.addEventListener('dragleave', (event) => {
      if (!(event.relatedTarget instanceof Node) || !drop.contains(event.relatedTarget)) {
        drop.classList.remove('attachment-drop_active');
      }
    });
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('attachment-drop_active');
      addFiles(Array.from(event.dataTransfer?.files ?? []));
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    form.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('[data-close]')) {
        dialog.close();
        return;
      }
      if (event.target.closest('[data-cancel]')) {
        if (pending) this.transfer?.abort();
        else dialog.close();
        return;
      }
      const play = event.target.closest<HTMLButtonElement>('[data-preview-play]');
      const video = play?.parentElement?.querySelector('video');
      if (play && video) {
        video.muted = false;
        void video
          .play()
          .then(() => {
            video.controls = true;
            play.hidden = true;
          })
          .catch(() => {
            status.textContent = 'Предпросмотр видео недоступен. Файл всё ещё можно отправить.';
          });
      }
      const index = event.target.closest<HTMLElement>('[data-remove]')?.dataset.remove;
      if (index !== undefined && !pending) {
        const [item] = selected.splice(Number(index), 1);
        if (item?.preview) URL.revokeObjectURL(item.preview);
        clientId = crypto.randomUUID();
        status.textContent = '';
        failed = false;
        redraw();
        list.querySelector<HTMLButtonElement>('[data-remove]')?.focus();
        if (!selected.length) input.focus();
      }
    });
    caption.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229)
        return;

      event.preventDefault();
      if (!event.repeat && !submit.disabled) form.requestSubmit(submit);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (pending || selected.length === 0) return;
      const fromCaption = document.activeElement === caption;
      pending = true;
      failed = false;
      status.textContent = '';
      syncButtons();
      if (!fromCaption) cancel.focus();
      const controller = new AbortController();
      this.transfer = controller;
      const reportError = (message: string): void => {
        if (controller.signal.aborted) return;
        failed = true;
        status.textContent = message;
      };
      void (async () => {
        const ids: string[] = [];
        for (const [index, item] of selected.entries()) {
          if (controller.signal.aborted) return;
          if (!item.upload) {
            const itemElement = list.querySelector(`[data-selected-file="${index}"]`);
            const row = itemElement?.querySelector(
              '.attachment-selected__row, .attachment-selected__thumb',
            );
            progress.removeAttribute('value');
            progress.setAttribute(
              'aria-label',
              `Загрузка файла ${index + 1} из ${selected.length}: ${item.file.name}`,
            );
            row?.append(progress);
            const result = await AttachmentsApi.upload(
              chat,
              item.file,
              controller.signal,
              (loaded, total) => {
                if (controller.signal.aborted) return;
                if (total <= 0) progress.removeAttribute('value');
                else progress.value = Math.max(0, Math.min(100, (loaded / total) * 100));
              },
            );
            if (result.success === false) {
              reportError(result.message);
              return;
            }
            item.upload = result.data.upload_id;
          }
          ids.push(item.upload);
        }
        if (controller.signal.aborted) return;
        if (progress.isConnected) progress.value = 100;
        const result = await AttachmentsApi.send(
          chat,
          ids,
          clientId,
          caption.value,
          reply,
          controller.signal,
        );
        if (result.success === false) {
          reportError(result.message);
          return;
        }
        if (!controller.signal.aborted) {
          sent(result.data);
          dialog.close();
        }
      })()
        .catch(() => reportError('Не удалось отправить вложение. Попробуйте ещё раз.'))
        .finally(() => {
          if (this.transfer === controller) this.transfer = undefined;
          pending = false;
          progress.remove();
          if (!dialog.open) return;
          if (controller.signal.aborted)
            status.textContent = 'Загрузка прервана. Можно отправить снова.';
          syncButtons();
          if (!fromCaption && (failed || controller.signal.aborted)) submit.focus();
        });
    });
    dialog.addEventListener(
      'close',
      () => {
        const shouldRestoreFocus = this.overlay === dialog;
        if (shouldRestoreFocus) {
          this.transfer?.abort();
          this.overlay = undefined;
          this.chat = undefined;
        }
        for (const item of selected) if (item.preview) URL.revokeObjectURL(item.preview);
        dialog.remove();
        if (shouldRestoreFocus)
          (anchor.isConnected
            ? anchor
            : document.querySelector<HTMLElement>('[data-message-attach]')
          )?.focus({ preventScroll: true });
      },
      { once: true },
    );
    this.overlay = dialog;
    document.body.append(dialog);
    redraw();
    dialog.showModal();
  }
}
