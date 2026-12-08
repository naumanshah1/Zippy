import { useCallback, useEffect, useState } from "react";
import { Flag, MessageSquare, Star } from "lucide-react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";
import { MerchantPageHeader } from "../../components/MerchantLayout";
import { EmptyState, Spinner } from "../../components/ui";
import { cx, dateTime } from "../../lib/format";

function Stars({ value }) {
  return (
    <span className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, index) => (
        <Star key={index} size={11} className={index < value ? "fill-warn text-warn" : "text-line"} />
      ))}
    </span>
  );
}

export default function MerchantReviews() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.merchantReviews());
    } catch (error) {
      notify(error.message, "error");
      setData({ reviews: [], rating: 0, count: 0 });
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const reply = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.merchantReplyReview(replyTo.id, message);
      notify("Reply published.");
      setReplyTo(null);
      setMessage("");
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const report = async (review) => {
    if (!window.confirm("Report this review to Zippy support?")) return;
    try {
      await api.merchantReportReview(review.id, "Inappropriate or fake review");
      notify("Reported to Zippy support.");
    } catch (error) {
      notify(error.message, "error");
    }
  };

  if (!data) {
    return (
      <div className="flex justify-center py-14">
        <Spinner size={18} />
      </div>
    );
  }

  return (
    <div>
      <MerchantPageHeader
        title="Reviews"
        description="A short, human reply goes a long way. Reported reviews are checked by Zippy."
        actions={
          <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[12px] font-semibold text-ink">
            <Star size={13} className="fill-warn text-warn" /> {data.rating || "New"}
            <span className="text-muted">· {data.count} reviews</span>
          </span>
        }
      />

      {data.reviews.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No reviews yet" description="Reviews appear after customers receive their orders." />
      ) : (
        <ul className="space-y-2">
          {data.reviews.map((review) => (
            <li key={review.id} className="rounded-xl border border-line bg-surface p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                    {review.author} <Stars value={review.rating} />
                    {review.reported ? <span className="chip chip-warn">Reported</span> : null}
                  </p>
                  <p className="text-[10px] text-muted">
                    {dateTime(review.created_at)}
                    {review.order_code ? ` · ${review.order_code}` : ""}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setReplyTo(review); setMessage(review.merchant_reply || ""); }}>
                    <MessageSquare size={12} /> {review.merchant_reply ? "Edit reply" : "Reply"}
                  </button>
                  <button type="button" className="icon-btn h-7 w-7 text-danger" onClick={() => report(review)} aria-label="Report review">
                    <Flag size={12} />
                  </button>
                </div>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-ink">{review.comment || "No written comment."}</p>
              {review.merchant_reply ? (
                <div className="mt-2 rounded-lg bg-elevated px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Your reply</p>
                  <p className="mt-0.5 text-[11.5px] text-ink">{review.merchant_reply}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {replyTo ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onMouseDown={(event) => event.target === event.currentTarget && setReplyTo(null)}>
          <form onSubmit={reply} className={cx("w-full max-w-md rounded-2xl border border-line bg-surface p-4 shadow-lift")}>
            <p className="font-display text-[15px] font-bold text-ink">Reply to {replyTo.author}</p>
            <p className="mt-0.5 text-[11px] text-muted">Replies are public on your store page.</p>
            <textarea
              className="field mt-3 min-h-[110px]"
              maxLength={600}
              required
              minLength={2}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Thanks for the feedback — we’ve shared this with our packing team."
            />
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => setReplyTo(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? <Spinner size={14} /> : null} Publish reply
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
