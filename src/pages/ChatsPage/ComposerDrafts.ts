interface Submission {
  text: string;
  edited: boolean;
}

export class ComposerDrafts {
  private readonly drafts = new Map<string, string>();
  private readonly submissions = new Map<string, Submission>();
  private readonly failures = new Map<string, string>();

  get(key?: string): string {
    return (key && this.drafts.get(key)) || '';
  }

  set(key: string | undefined, text: string): void {
    if (!key) return;
    const pending = this.submissions.get(key);
    if (pending) pending.edited = true;
    if (text) this.drafts.set(key, text);
    else this.drafts.delete(key);
  }

  pending(key?: string): boolean {
    return Boolean(key && this.submissions.has(key));
  }

  error(key?: string): string {
    return (key && this.failures.get(key)) || '';
  }

  begin(key: string): Submission | null {
    const text = this.get(key);
    if (!text.trim() || this.pending(key)) return null;
    const submission = { text, edited: false };
    this.submissions.set(key, submission);
    this.drafts.delete(key);
    this.failures.delete(key);
    return submission;
  }

  finish(key: string, submission: Submission, error?: string): boolean {
    if (this.submissions.get(key) !== submission) return false;
    this.submissions.delete(key);
    if (error) {
      if (!submission.edited) this.drafts.set(key, submission.text);
      this.failures.set(
        key,
        submission.edited ? `${error} Не отправлено: ${submission.text}` : error,
      );
    }
    return true;
  }

  clear(chatId?: string): void {
    for (const map of [this.drafts, this.submissions, this.failures]) {
      if (!chatId) map.clear();
      else {
        for (const key of map.keys()) {
          if (key === chatId || key.startsWith(`${chatId}:`)) map.delete(key);
        }
      }
    }
  }
}
