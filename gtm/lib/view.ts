import "server-only";
import { q } from "@/lib/db";
import type { PostRow } from "@/lib/posts";

export type ListPost = Pick<PostRow, "id" | "channel" | "kind" | "title" | "status" | "risk" | "findings" | "reasons" | "scheduled_at" | "published_at" | "external_url" | "author" | "created_at" | "metrics"> & { body: string };

export function listPosts(statuses: string[], order = "coalesce(scheduled_at, updated_at) desc", limit = 100) {
  return q<ListPost>(
    `select id, channel, kind, title, left(body, 600) as body, status, risk, findings, reasons, scheduled_at, published_at, external_url, author, created_at, metrics
     from gtm_posts where status = any($1) order by ${order} limit $2`,
    [statuses, limit],
  );
}
