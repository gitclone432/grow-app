import { useEffect, useState } from 'react';
import { Alert, Typography } from '@mui/material';
import api from '../lib/api';

const formatWhen = (value) => new Date(value).toLocaleString('en-US', {
  timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});

// Asks the backend whether the buyer of `order` ({ _id } or { orderId }) has an
// unanswered message. Pass null while no remark dialog is open.
// Returns { waiting, messageAt, message } when the buyer is waiting, else null.
export function useAwaitingReply(order) {
  const [waiting, setWaiting] = useState(null);
  const orderKey = order?._id || order?.orderId || '';

  useEffect(() => {
    setWaiting(null);
    if (!orderKey) return undefined;
    let stale = false;
    api.get(`/ebay/orders/${encodeURIComponent(orderKey)}/awaiting-reply`)
      .then(({ data }) => { if (!stale) setWaiting(data?.waiting ? data : null); })
      .catch(() => {}); // no warning rather than a wrong one
    return () => { stale = true; };
  }, [orderKey]);

  return waiting;
}

// Shown in the remark-message dialogs: a template such as "Shipped" sent on top
// of an unanswered buyer message makes the conversation look answered.
export default function AwaitingReplyWarning({ waiting }) {
  if (!waiting) return null;
  return (
    <Alert severity="warning">
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        The buyer is waiting for a reply{waiting.messageAt ? ` (message of ${formatWhen(waiting.messageAt)} IST)` : ''}:
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap', fontStyle: 'italic' }}>
        {waiting.message}
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        Answer that in this message, or reply in the buyer&apos;s chat first. A template on its own makes the conversation look answered.
      </Typography>
    </Alert>
  );
}
