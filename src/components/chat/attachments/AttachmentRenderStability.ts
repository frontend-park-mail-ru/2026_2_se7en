const RENDER_KEY = 'data-attachment-render-key';
const BRANCH_KEY = 'data-attachment-branch-key';
const SCROLL_CONTAINER = 'data-attachment-scroll';
const SCROLL_SELECTOR = `:scope > [${SCROLL_CONTAINER}]`;
const REPLY_THUMBNAIL_SELECTOR = 'img.chat-area__reply-thumbnail[data-attachment-source]';
const CHAT_BRANCHES = [
  '.chat-area__history-wrap',
  '[data-message-history]',
  '.chat-area__messages',
  '[data-message-id]',
  '[data-chat-id]',
  '.chat-area__channel-thread',
  '.chat-area__message',
  '.chat-area__message-meta',
  '[data-message-form]',
  '[data-message-edit-form]',
  '.chat-area__input-wrap',
].join(',');

const hasMedia = (element: Element) =>
  Boolean(element.querySelector(`[${RENDER_KEY}],${REPLY_THUMBNAIL_SELECTOR}`));

function attachmentKey(element: Element): string | null {
  const key = element.getAttribute(RENDER_KEY);
  if (key !== null) return `media:${key}`;
  if (element.matches(REPLY_THUMBNAIL_SELECTOR)) {
    return `reply:${element.getAttribute('data-attachment-source')}`;
  }
  return null;
}
type DisposeBranch = (root: Element) => void;

function matchingBranch(current: Element, incoming: Element): boolean {
  if (current.localName !== incoming.localName) return false;
  if (current.matches('.chat-area') && incoming.matches('.chat-area')) {
    const selector = '[data-message-history]';
    const currentChat = current.querySelector<HTMLElement>(selector)?.dataset.scrollKey;
    const incomingChat = incoming.querySelector<HTMLElement>(selector)?.dataset.scrollKey;
    return Boolean(currentChat && currentChat === incomingChat);
  }
  const scope = incoming.getAttribute(BRANCH_KEY);
  return Boolean(scope && scope === current.getAttribute(BRANCH_KEY));
}

function childKey(node: Node): string {
  if (!(node instanceof Element)) return `node:${node.nodeType}:${node.nodeValue}`;
  if (node instanceof HTMLTemplateElement && node.dataset.retainMessage)
    return `row:${node.dataset.retainMessage}`;
  if (node.hasAttribute('data-message-id')) return `row:${node.getAttribute('data-message-id')}`;
  if (node.matches('[data-message-form]')) return 'form:send';
  if (node.matches('[data-message-edit-form]')) return 'form:edit';
  const mediaKey = attachmentKey(node);
  if (mediaKey !== null) return `key:${node.localName}:${mediaKey}`;
  if (node.hasAttribute('data-chat-id')) return `chat:${node.getAttribute('data-chat-id')}`;
  if (node.id) return `key:${node.localName}:id:${node.id}`;
  return `element:${node.localName}:${node.classList.item(0) ?? ''}`;
}

function syncAttributes(current: Element, incoming: Element): void {
  for (const name of current.getAttributeNames()) {
    if (!incoming.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const name of incoming.getAttributeNames()) {
    const value = incoming.getAttribute(name) ?? '';
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  if (current instanceof HTMLElement && current.matches('.chat-area__message_attachments')) {
    const width = current
      .querySelector<HTMLElement>('.message-attachments')
      ?.style.getPropertyValue('--attachment-width');
    if (width) current.style.setProperty('--attachment-width', width);
  }
}

function patchInPlace(current: Element, incoming: Element, dispose: DisposeBranch): void {
  const preceding = new Map<string, ChildNode[]>();
  for (const child of current.childNodes) {
    const key = childKey(child);
    const candidates = preceding.get(key);
    if (candidates) candidates.push(child);
    else preceding.set(key, [child]);
  }
  const desired: ChildNode[] = [];
  for (const incomingChild of [...incoming.childNodes]) {
    const existing = preceding.get(childKey(incomingChild))?.shift();
    if (!existing) {
      desired.push(incomingChild);
    } else if (
      (incomingChild instanceof HTMLTemplateElement &&
        incomingChild.hasAttribute('data-retain-message')) ||
      (incomingChild instanceof Element && attachmentKey(incomingChild) !== null) ||
      (!(existing instanceof Element) && existing.isEqualNode(incomingChild))
    ) {
      desired.push(existing);
    } else if (
      existing instanceof HTMLTextAreaElement &&
      incomingChild instanceof HTMLTextAreaElement &&
      existing.name === incomingChild.name
    ) {
      if (existing.value !== incomingChild.value) existing.value = incomingChild.value;
      syncAttributes(existing, incomingChild);
      desired.push(existing);
    } else if (
      existing instanceof Element &&
      incomingChild instanceof Element &&
      ((existing.matches(CHAT_BRANCHES) && incomingChild.matches(CHAT_BRANCHES)) ||
        (existing.hasAttribute(SCROLL_CONTAINER) && incomingChild.hasAttribute(SCROLL_CONTAINER)) ||
        (hasMedia(existing) && hasMedia(incomingChild)))
    ) {
      patchInPlace(existing, incomingChild, dispose);
      desired.push(existing);
    } else if (existing.isEqualNode(incomingChild)) {
      desired.push(existing);
    } else {
      if (existing instanceof Element) dispose(existing);
      existing.remove();
      desired.push(incomingChild);
    }
  }
  for (const leftovers of preceding.values()) {
    for (const child of leftovers) {
      if (child instanceof Element) dispose(child);
      child.remove();
    }
  }

  let anchor: ChildNode | null = null;
  const move = current as Element & {
    moveBefore?: (node: ChildNode, before: ChildNode | null) => void;
  };
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    const child = desired[index];
    if (child.parentNode !== current || child.nextSibling !== anchor) {
      if (child.parentNode === current && move.moveBefore) move.moveBefore(child, anchor);
      else current.insertBefore(child, anchor);
    }
    anchor = child;
  }
  const replyTarget =
    current.hasAttribute('data-message-id') &&
    current.classList.contains('chat-area__message-row_reply-target');
  syncAttributes(current, incoming);
  if (replyTarget) current.classList.add('chat-area__message-row_reply-target');
}

/** Match a known same-conversation branch before a page update removes its DOM. */
export function preserveAttachmentBranches(
  current: Element,
  next: Element,
  dispose: DisposeBranch,
): Map<Element, Element> {
  const replacements = new Map<Element, Element>();
  const candidates = [...current.children];
  for (const incoming of [...next.children]) {
    const chat = incoming.matches('.chat-area') && incoming.querySelector('[data-message-history]');
    const keepScroll = Boolean(incoming.querySelector(SCROLL_SELECTOR));
    if (!chat && !keepScroll && !hasMedia(incoming)) continue;
    const index = candidates.findIndex((branch) => matchingBranch(branch, incoming));
    if (index < 0) continue;
    const [existing] = candidates.splice(index, 1);
    if (!chat && (keepScroll ? !existing.querySelector(SCROLL_SELECTOR) : !hasMedia(existing)))
      continue;
    patchInPlace(existing, incoming, dispose);
    replacements.set(incoming, existing);
  }
  return replacements;
}

export function updateChatList(current: Element, incoming: Element): void {
  patchInPlace(current, incoming, () => {});
}
