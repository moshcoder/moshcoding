declare module "@profullstack/comments/core" {
  export const LIMITS: { subject: number; body: number; name: number; depth: number };
  export function esc(s: unknown): string;
  export function validatePost(
    input: { subject?: unknown; body?: unknown },
    opts?: { parent?: { subject: string; depth?: number } | null },
  ): { ok: true; value: { subject: string; body: string } } | { ok: false; error: string };
  export function buildThreads<T extends { id: number; parentId: number | null; createdAt: string }>(posts: T[]): any[];
  export function rssFor(o: { title: string; link: string; description?: string; posts: Array<{ id: number; subject: string; body: string; author: string; createdAt: string }>; limit?: number }): string;
}
