import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  XCircle,
} from 'lucide-react';
import { POSTING_STATUS_META, type PostingStatus } from '../shared/types';

interface StatusBadgeProps {
  status: PostingStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = POSTING_STATUS_META[status];

  const toneClasses: Record<typeof meta.tone, string> = {
    neutral: 'text-slate-700',
    info: 'text-[#3B5BDB]',
    warning: 'text-amber-700',
    success: 'text-emerald-700',
    danger: 'text-red-700',
  };

  const renderIcon = () => {
    switch (status) {
      case 'published':
      case 'ready_for_review':
        return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'waiting_for_login':
        return <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'requires_manual_action':
        return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'failed':
        return <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
      case 'connecting':
      case 'opening_board':
      case 'filling_details':
        return <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />;
      case 'not_started':
      default:
        return <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />;
    }
  };

  return (
    <span
      title={meta.description}
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${toneClasses[meta.tone]}`}
    >
      {renderIcon()}
      <span>{meta.label}</span>
    </span>
  );
}
